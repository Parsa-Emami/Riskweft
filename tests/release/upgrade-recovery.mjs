import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync} from 'node:crypto';
import {readFile,writeFile,mkdir,mkdtemp,rm,cp} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {spawn,spawnSync} from 'node:child_process';
import {once} from 'node:events';
import {setTimeout as sleep} from 'node:timers/promises';
import {chromium,expect} from '@playwright/test';
import {keyId,signRelease,verifySignedRelease,verifyReleaseFiles} from '../../scripts/verify-release.mjs';
import {sha,readCurrent,verifyChecksums,writeChecksums,inventory,json} from '../../scripts/release-integrity.mjs';
const dir='tests/fixtures/riskweft/C35/',f=JSON.parse(await readFile(dir+'positive.json','utf8')),n=JSON.parse(await readFile(dir+'negative.json','utf8'));
const origin='http://127.0.0.1:4385';
const btn=(p,name)=>p.getByRole('button',{name,exact:true}),draft=p=>p.getByLabel('Bootstrap architecture revision JSON'),rules=p=>p.getByRole('region',{name:'Declarative rule packs'}),archive=p=>p.getByRole('region',{name:'Portable project archive',exact:true});
const run=(cmd,args,opts={})=>{const r=spawnSync(cmd,args,{stdio:'inherit',timeout:240000,...opts});assert.equal(r.status,0,cmd+' failed: '+(r.error?.message??r.signal));};
const capture=(cmd,args)=>{const r=spawnSync(cmd,args,{encoding:'utf8',timeout:20000});assert.equal(r.status,0,r.stderr);return r.stdout.trim();};
const policy=(release,seq,key,floor=seq)=>({schema_version:1,product:'RiskWeft',channel:f.channel,key_id:keyId(key),public_key_pem:key.export({format:'pem',type:'spki'}).toString(),expected_sequence:seq,minimum_sequence:floor,expected_source_commit:release.manifest.source_commit,expected_source_tree:release.manifest.source_tree});
const times=(now,seq)=>({channel:f.channel,sequence:seq,issued_at:new Date(now-1000).toISOString(),expires_at:new Date(now+3600000).toISOString()});
const snapshot=p=>p.evaluate(()=>new Promise((resolve,reject)=>{
 let db,done=false;const finish=(error,value)=>{if(done)return;done=true;clearTimeout(timer);db?.close();if(error)reject(error);else resolve(value);};
 const timer=setTimeout(()=>finish(Error('Native snapshot deadline exceeded')),10000),req=indexedDB.open('riskweft-local-c05',1);
 req.onupgradeneeded=()=>{req.transaction.abort();finish(Error('Missing native workspace'));};req.onerror=()=>finish(req.error);req.onblocked=()=>finish(Error('Native snapshot blocked'));
 req.onsuccess=()=>{db=req.result;if(done){db.close();return;}try{const tx=db.transaction('workspace'),s=tx.objectStore('workspace'),k=s.getAllKeys(),v=s.getAll();tx.oncomplete=()=>finish(null,{keys:k.result,values:v.result});tx.onabort=()=>finish(tx.error??Error('Native snapshot aborted'));tx.onerror=()=>finish(tx.error??Error('Native snapshot failed'));}catch(error){finish(error);}};
}));
async function enable(p){await btn(p,'Enable local demo storage').click();await expect(btn(p,'Commit revision locally')).toBeEnabled();}
async function save(p,g){await btn(p,'Commit revision locally').click();await expect(p.getByTestId('storage-generation')).toHaveText(String(g));}
async function evaluate(p){await btn(p,'Evaluate architecture').click();await expect(p.getByTestId('evaluation-status')).toContainText('Evaluation complete');}
async function compile(p,attach){await rules(p).getByLabel('Rule pack JSON').fill(JSON.stringify(f.pack));await btn(p,'Compile rule pack').click();await expect(p.getByTestId('rule-status')).toContainText('Compiled 1 rules');if(attach){await btn(p,'Attach compiled digest').click();await expect(p.getByTestId('rule-status')).toContainText('Digest attached');}}
async function download(p,name){
 const trigger=btn(p,name),status=p.getByTestId('project-archive-status');await expect(trigger).toBeEnabled();
 const wait=p.waitForEvent('download',{timeout:20000});const result=wait.then(value=>({value}),error=>({error}));
 await trigger.click();await expect(status).toContainText('Unsigned project archive exported. SHA-256:',{timeout:15000});
 const event=await result;if(event.error)throw Error('Archive export signalled completion without download: '+await status.innerText(),{cause:event.error});
 const bytes=await readFile(await event.value.path());const payload=JSON.parse(bytes.toString());assert.ok(payload.integrity?.digest);return bytes;
}
async function pageAt(ctx){const p=await ctx.newPage();p.setDefaultTimeout(12000);await p.goto(origin);await expect(p.getByTestId('diagnostic-engine')).toHaveText('ENGINE_READY');await enable(p);return p;}
async function inspect(p,bytes){await archive(p).getByLabel('Project archive file').setInputFiles({name:'c35-archive.json',mimeType:'application/json',buffer:bytes});await btn(p,'Inspect project archive').click();await expect(p.getByTestId('project-archive-result')).toBeVisible();}
async function start(runtime){
 const child=spawn(process.execPath,['scripts/serve-web.mjs','--root','web','--port','4385','--config','ops/web/runtime-config.json'],{cwd:runtime,stdio:['ignore','inherit','inherit']});
 try{for(let i=0;i<100;i++){assert.equal(child.exitCode,null,'Runtime exited before readiness');try{const r=await fetch(origin+'/readyz');if(r.ok)return child;}catch{}await sleep(100);}throw Error('Runtime readiness deadline');}catch(e){await stop(child);throw e;}
}
async function stop(child){if(!child||child.exitCode!==null||child.signalCode!==null)return;const exit=once(child,'exit');child.kill('SIGTERM');const timer=setTimeout(()=>child.kill('SIGKILL'),5000);try{await exit;}finally{clearTimeout(timer);}}
async function extract(release,path,signature,trust){const result=await verifySignedRelease(release.path,signature,trust);assert.equal(result.trusted,true);await mkdir(path);run('tar',['-xzf',join(release.path,'riskweft-runtime.tar.gz'),'-C',path]);const runtime=join(path,'riskweft-runtime');await verifyChecksums(runtime);const meta=JSON.parse(await readFile(join(runtime,'release.json'),'utf8'));assert.equal(meta.sourceCommit,release.manifest.source_commit);return runtime;}
test('C35 actual signed releases, real persistent upgrade and reader rollback retain newer accepted authority',{timeout:900000},async()=>{
 await mkdir('dist',{recursive:true});const temp=await mkdtemp(resolve('dist/.c35-')),prior=join(temp,'prior-source'),profile=join(temp,'profile');let server,ctx,worktree=false;
 try{
  assert.equal(f.provenance.license,'Apache-2.0');assert.equal(n.provenance.license,'Apache-2.0');
  run('git',['merge-base','--is-ancestor',f.previous_commit,'HEAD']);run('git',['worktree','add','--detach',prior,f.previous_commit]);worktree=true;
  run(process.execPath,['scripts/package-release.mjs'],{cwd:prior});
  run(process.execPath,['scripts/package-release.mjs','--output',join(temp,'current')]);
  const old=await readCurrent(join(prior,'dist/releases')),next=await readCurrent(join(temp,'current'));
  assert.equal(old.manifest.source_commit,f.previous_commit);assert.notEqual(old.manifest.source_commit,next.manifest.source_commit);assert.equal(next.manifest.source_commit,capture('git',['rev-parse','HEAD']));
  const {privateKey,publicKey}=generateKeyPairSync('ed25519'),other=generateKeyPairSync('ed25519'),now=Date.now(),oldTrust=policy(old,f.old_sequence,publicKey),newTrust=policy(next,f.new_sequence,publicKey);
  const oldSig=await signRelease(old.path,privateKey,times(now,f.old_sequence)),newSig=await signRelease(next.path,privateKey,times(now,f.new_sequence));
  const sigPath=join(temp,'signature.json'),trustPath=join(temp,'trusted-policy.json');await writeFile(sigPath,JSON.stringify(newSig)+'\n');await writeFile(trustPath,JSON.stringify(newTrust)+'\n');
  assert.equal((await verifyReleaseFiles(next.path,sigPath,trustPath)).trusted,true);
  run(process.execPath,['scripts/verify-release.mjs',next.path,sigPath,trustPath]);
  const reject=async(fn,code)=>assert.rejects(fn,new RegExp(code));
  await reject(()=>verifySignedRelease(next.path,{},newTrust),n.cases.missing_evidence);
  await reject(()=>verifySignedRelease(next.path,newSig,{...newTrust,public_key_pem:other.publicKey.export({format:'pem',type:'spki'}).toString()}),'UNTRUSTED_KEY');
  const untrusted=await signRelease(next.path,other.privateKey,times(now,f.new_sequence));
  await reject(()=>verifySignedRelease(next.path,untrusted,newTrust),n.cases.wrong_signer);
  const forged={...newSig,signature:untrusted.signature};await reject(()=>verifySignedRelease(next.path,forged,newTrust),n.cases.forged_signature);
  await reject(()=>verifySignedRelease(next.path,newSig,newTrust,{now:now+3600000}),n.cases.expired_signature);
  await reject(()=>verifySignedRelease(old.path,oldSig,newTrust),n.cases.stale_release);
  const tamper=join(temp,'tamper');await cp(next.path,tamper,{recursive:true});const file=join(tamper,'riskweft-runtime.tar.gz'),bytes=await readFile(file);bytes[bytes.length-1]^=1;await writeFile(file,bytes);
  await reject(()=>verifySignedRelease(tamper,newSig,newTrust),n.cases.modified_byte);
  // A malicious rehash of the complete inventory still cannot reproduce the signed digest.
  const manifest=JSON.parse(await readFile(join(tamper,'manifest.json'),'utf8'));manifest.files=(await inventory(tamper)).filter(x=>!['manifest.json','SHA256SUMS.txt'].includes(x.path));await writeFile(join(tamper,'manifest.json'),json(manifest));await writeChecksums(tamper);
  await reject(()=>verifySignedRelease(tamper,newSig,newTrust),'SIGNED_INVENTORY_MISMATCH');
  await rm(join(tamper,'provenance.json'));await reject(()=>verifySignedRelease(tamper,newSig,newTrust),'Checksum');
  const oldRuntime=await extract(old,join(temp,'old-runtime'),oldSig,oldTrust),newRuntime=await extract(next,join(temp,'new-runtime'),newSig,newTrust);
  // Distinct actual binaries at identical loopback origin; close browser and server between launches, never clear IndexedDB.
  server=await start(oldRuntime);ctx=await chromium.launchPersistentContext(profile,{headless:true,acceptDownloads:true,viewport:{width:360,height:800}});
  let p=await pageAt(ctx);await draft(p).fill(JSON.stringify({...f.model,trust_boundaries:[f.boundary],components:f.model.components.map(c=>({...c,boundary_id:c.id==='client'?null:f.boundary.id}))}));await compile(p,true);await save(p,1);await evaluate(p);
  const finding=p.getByTestId('evaluation-finding');await expect(finding).toHaveCount(1);
  await btn(p,'Enable local demo reviews').click();await expect(p.getByTestId('triage-status')).toContainText('Review history loaded');await p.getByTestId('triage-row').first().getByRole('button').click();await p.getByLabel('Reviewer rationale').fill(f.review_rationale);await btn(p,'Record review decision').click();await expect(p.getByTestId('review-sequence')).toHaveText('1');
  const initial=await snapshot(p),initialHash=await p.getByTestId('accepted-semantic-hash').innerText(),oldArchive=await download(p,'Export project archive');
  await ctx.close();ctx=undefined;await stop(server);server=undefined;
  server=await start(newRuntime);ctx=await chromium.launchPersistentContext(profile,{headless:true,acceptDownloads:true,viewport:{width:360,height:800}});
  p=await pageAt(ctx);await expect(p.getByTestId('storage-generation')).toHaveText('1');await expect(p.getByTestId('accepted-semantic-hash')).toHaveText(initialHash);assert.deepEqual(await snapshot(p),initial);
  await btn(p,'Enable local demo reviews').click();await expect(p.getByTestId('triage-status')).toContainText('Review history loaded');await expect(p.getByTestId('review-sequence')).toHaveText('1');
  // A restarted tab has no selected threat; select the retained historical row before asserting its timeline.
  await p.getByTestId('triage-row').first().getByRole('button').click();await expect(p.getByTestId('review-timeline')).toContainText(f.review_rationale);assert.deepEqual(await snapshot(p),initial);
  await compile(p,false);await evaluate(p);const evalHash=await p.getByTestId('evaluation-digest').innerText();await p.getByRole('button',{name:'Edit component api'}).click();await btn(p,'Move component right').click();await expect(p.getByTestId('editor-status')).toContainText('Layout updated');await evaluate(p);await expect(p.getByTestId('evaluation-digest')).toHaveText(evalHash);assert.deepEqual(await snapshot(p),initial);
  const stale=await pageAt(ctx);
  const model=JSON.parse(await draft(p).inputValue());await draft(p).fill(JSON.stringify({...model,revision_id:f.upgrade_revision,flows:model.flows.map(x=>x.id==='request'?{...x,authentication:f.authentication}:x)}));await save(p,2);await evaluate(p);await expect(p.getByTestId('evaluation-summary')).toContainText('0 findings');await expect(p.getByTestId('review-sequence')).toHaveText('1');await expect(p.getByTestId('review-timeline')).toContainText(f.review_rationale);const latest=await snapshot(p),latestHash=await p.getByTestId('accepted-semantic-hash').innerText(),newArchive=await download(p,'Export project archive');
  assert.notEqual(latestHash,initialHash);console.log('C35 checkpoint: upgraded revision and archive exported with retained review');
  await draft(stale).fill(JSON.stringify({...JSON.parse(await draft(stale).inputValue()),revision_id:f.stale_revision}));await btn(stale,'Commit revision locally').click();await expect(stale.getByTestId('storage-status')).toContainText(n.cases.stale_revision);assert.deepEqual(await snapshot(stale),latest);await stale.close();
  await enable(p);await btn(p,'Commit revision locally').click();await expect(p.getByTestId('storage-status')).toContainText(n.cases.replay_revision);assert.deepEqual(await snapshot(p),latest);
  await inspect(p,oldArchive);await archive(p).getByLabel('Restore confirmation').fill('RESTORE project-c03');await btn(p,'Restore archive into empty local history').click();await expect(p.getByTestId('project-archive-status')).toContainText(n.cases.archive_replay);assert.deepEqual(await snapshot(p),latest);
  const exp=await ctx.newPage();await exp.addInitScript(()=>{const actual=Date.now.bind(Date);let delta=0;Object.defineProperty(window,'expireC35',{value:()=>{delta=901000;}});Date.now=()=>actual()+delta;});await exp.goto(origin);await enable(exp);await draft(exp).fill(JSON.stringify({...JSON.parse(await draft(exp).inputValue()),revision_id:'c35-expired'}));await exp.evaluate(()=>Reflect.get(window,'expireC35')());await btn(exp,'Commit revision locally').click();await expect(exp.getByTestId('storage-status')).toContainText(n.cases.expired_revision);assert.deepEqual(await snapshot(exp),latest);await exp.close();
  await ctx.close();ctx=undefined;await stop(server);server=undefined;
  // Reader rollback uses a separately pinned, known-compatible earlier reader; never lower the forward trust policy or restore old data.
  await reject(()=>verifySignedRelease(old.path,oldSig,newTrust),n.cases.stale_release);assert.equal((await verifySignedRelease(old.path,oldSig,oldTrust)).trusted,true);
  server=await start(oldRuntime);ctx=await chromium.launchPersistentContext(profile,{headless:true,acceptDownloads:true});p=await pageAt(ctx);await expect(p.getByTestId('storage-generation')).toHaveText('2');await expect(p.getByTestId('accepted-semantic-hash')).toHaveText(latestHash);assert.deepEqual(await snapshot(p),latest);await inspect(p,newArchive);await expect(p.getByTestId('project-archive-counts')).toHaveText('2 retained revisions · 1 semantic comparisons · 1 retained review decisions');await expect(p.getByTestId('project-archive-head')).toHaveText(latestHash);await expect(archive(p)).toContainText(f.review_rationale);
  await ctx.close();ctx=undefined;await stop(server);server=undefined;
  server=await start(newRuntime);ctx=await chromium.launchPersistentContext(profile,{headless:true,acceptDownloads:true});p=await pageAt(ctx);assert.deepEqual(await snapshot(p),latest);await expect(p.getByTestId('accepted-semantic-hash')).toHaveText(latestHash);
  console.log(JSON.stringify({scope:'C35 actual signed distribution and data-safe upgrade',passed:true,previous_commit:old.manifest.source_commit,previous_tree:old.manifest.source_tree,current_commit:next.manifest.source_commit,current_tree:next.manifest.source_tree,manifest_sha256:next.digest,checksums_sha256:next.checksums,old_manifest_sha256:old.digest,synthetic_signer:keyId(publicKey),fixture_sha256:Object.fromEntries(await Promise.all(['positive.json','negative.json','README.md'].map(async name=>[dir+name,sha(await readFile(dir+name))]))),negative_cases:n.cases,layout_invariant:true,upgrade_generation:2,reader_rollback_preserved:true,forward_recovery_preserved:true,old_archive_rejected:true,accepted_semantic_hash:latestHash,archive_sha256:sha(newArchive)}));
 }finally{if(ctx)await ctx.close();await stop(server);if(worktree)run('git',['worktree','remove','--force',prior]);await rm(temp,{recursive:true,force:true});}
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile,writeFile,readdir,cp,mkdir} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {spawnSync,fork} from 'node:child_process';
import {once} from 'node:events';
import {publishRelease,readCurrent,verifyRelease,verifyChecksums,writeChecksums,inventory,json,sha} from '../../scripts/release-integrity.mjs';
const fixtures='tests/fixtures/riskweft/C31/';
const positive=JSON.parse(await readFile(fixtures+'positive.json','utf8')),negative=JSON.parse(await readFile(fixtures+'negative.json','utf8'));
const run=(cmd,args,options={})=>{const r=spawnSync(cmd,args,{stdio:'inherit',timeout:240000,...options});assert.equal(r.status,0,cmd+' failed: '+(r.error?.message??r.signal));};
const pack=(dir)=>run(process.execPath,['scripts/package-release.mjs','--output',dir]);
const childAt=async(root,source,commit,where)=>{
 const child=fork('tests/release/c31-writer.mjs',[root,source,commit,where],{stdio:['ignore','inherit','inherit','ipc']});
 let timer;try{
  await Promise.race([once(child,'message').then(([m])=>assert.equal(m.where,where)),once(child,'exit').then(()=>{throw Error('Writer exited before checkpoint '+where);}),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Writer checkpoint timeout')),15000);})]);
  const exit=once(child,'exit');child.kill('SIGKILL');const [,signal]=await exit;assert.equal(signal,'SIGKILL');
 }finally{clearTimeout(timer);if(child.exitCode===null&&child.signalCode===null)child.kill('SIGKILL');}
};
test('C31 reproducible complete release, extracted actual engine and native publication recovery',{timeout:650000},async()=>{
 assert.equal(positive.provenance.license,'Apache-2.0');assert.equal(negative.provenance.license,'Apache-2.0');
 await mkdir('dist',{recursive:true});const temp=await mkdtemp(resolve('dist/.c31-test-'));
 try{
  const a=join(temp,'a'),b=join(temp,'b');pack(a);pack(b);
  const first=await readCurrent(a),second=await readCurrent(b);
  assert.deepEqual(first.pointer,second.pointer);assert.deepEqual(await inventory(first.path),await inventory(second.path));
  assert.deepEqual(first.manifest.files.map(x=>x.path).sort(),positive.artifacts.slice().sort());
  const extract=join(temp,'extracted');await mkdir(extract);
  run('tar',['-xzf',join(first.path,'riskweft-runtime.tar.gz'),'-C',extract]);
  run('tar',['-xzf',join(first.path,'riskweft-source.tar.gz'),'-C',extract]);
  const runtime=join(extract,'riskweft-runtime'),source=join(extract,'riskweft-source');
  await verifyChecksums(runtime);
  // C38 policy must ship byte-identically in both runtime and source archives.
  for(const name of ['SERVICE_POLICY.md','MAINTENANCE.md']){
   const path='docs/release/'+name,expected=await readFile(path);
   assert.deepEqual(await readFile(join(runtime,path)),expected);
   assert.deepEqual(await readFile(join(source,path)),expected);
  }
  const sbom=JSON.parse(await readFile(join(runtime,'SBOM.cdx.json'),'utf8'));
  assert.equal(sbom.bomFormat,'CycloneDX');assert.ok(sbom.components.some(x=>x.name==='react'));
  const notices=JSON.parse(await readFile(join(runtime,'licenses/inventory.json'),'utf8'));
  for(const component of sbom.components)assert.ok(notices.some(x=>x.package===component.name&&x.version===component.version));
  for(const notice of notices)assert.equal(sha(await readFile(join(runtime,notice.path))),notice.sha256);
  assert.equal(sha(await readFile(join(source,'package-lock.json'))),sha(await readFile('package-lock.json')));
  for(const path of ['packages/domain/src/index.ts','packages/domain/src/rules/stride-pack.json','apps/web/src/main.tsx','scripts/package-release.mjs','package-lock.json','LICENSE'])assert.deepEqual(await readFile(join(source,path)),await readFile(path));
  run(process.execPath,['node_modules/@playwright/test/cli.js','test','--config=playwright.release.config.ts','--workers=1','--retries=0'],{env:{...process.env,RISKWEFT_RELEASE_RUNTIME:runtime}});
  // The extracted source is buildable without Git or a sibling checkout.
  run('npm',['run','setup'],{cwd:source});
  const rebuilt=await inventory(join(source,'dist/web'));assert.deepEqual(rebuilt,await inventory(join(runtime,'web')));
  // Real writer process termination at both publication boundaries; use the genuine package bytes.
  const fault=join(temp,'fault'),previous=await publishRelease(fault,first.manifest.source_commit,stage=>cp(first.path,stage,{recursive:true}));
  const candidate=join(temp,'candidate');await cp(first.path,candidate,{recursive:true});
  // Synthetic alternate commit identity used only for isolated fault-injection of the publisher, never build provenance.
  const alternate='f'.repeat(40);assert.notEqual(alternate,first.manifest.source_commit);
  const manifest=JSON.parse(await readFile(join(candidate,'manifest.json'),'utf8'));manifest.source_commit=alternate;
  await writeFile(join(candidate,'manifest.json'),json(manifest));await writeChecksums(candidate);
  await childAt(fault,candidate,alternate,'staged');
  assert.deepEqual((await readCurrent(fault)).pointer,previous.pointer);
  const quota=spawnSync('bash',['-c','ulimit -f 1; exec "$@"','c31',process.execPath,'tests/release/c31-writer.mjs',fault,candidate,alternate,'never'],{stdio:'inherit',timeout:15000});
  assert.notEqual(quota.status,0);assert.deepEqual((await readCurrent(fault)).pointer,previous.pointer);
  await childAt(fault,candidate,alternate,'published');
  const published=await readCurrent(fault);assert.equal(published.pointer.source_commit,alternate);
  const replay=await publishRelease(fault,alternate,stage=>cp(candidate,stage,{recursive:true}));
  assert.deepEqual(replay.pointer,published.pointer);assert.equal((await readdir(fault)).filter(n=>n===alternate).length,1);
  const changed=join(temp,'changed');await cp(candidate,changed,{recursive:true});await writeFile(join(changed,'THIRD_PARTY_NOTICES.md'),'modified');await assert.rejects(verifyRelease(changed,alternate),/Checksum/);
  await writeFile(join(changed,'unexpected.txt'),'extra');await assert.rejects(verifyRelease(changed,alternate));
  await rm(join(changed,'unexpected.txt'));const modified=JSON.parse(await readFile(join(changed,'manifest.json'),'utf8'));modified.files=(await inventory(changed)).filter(x=>!['manifest.json','SHA256SUMS.txt'].includes(x.path));await writeFile(join(changed,'manifest.json'),json(modified));await writeChecksums(changed);
  await assert.rejects(publishRelease(fault,alternate,stage=>cp(changed,stage,{recursive:true})),/Immutable release differs/);
  assert.deepEqual((await readCurrent(fault)).pointer,published.pointer);
  console.log(JSON.stringify({scope:'C31 reproducible local packaging',passed:true,source_commit:first.manifest.source_commit,source_tree:first.manifest.source_tree,manifest_sha256:first.digest,checksums_sha256:first.checksums,artifacts:first.manifest.files,fixture_sha256:Object.fromEntries(await Promise.all(['positive.json','negative.json','README.md'].map(async n=>[fixtures+n,sha(await readFile(fixtures+n))]))),runtime_components:sbom.components.length,source_rebuild_equal:true,extracted_runtime_c30:true,negative_cases:negative.cases,prior_pointer_preserved:true,replay_idempotent:true}));
 }finally{await rm(temp,{recursive:true,force:true});}
});

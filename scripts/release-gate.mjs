import {spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync,mkdirSync,rmSync,lstatSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {verifyEvidence,sha256} from './runtime-evidence.mjs';
import {readCurrent} from './release-integrity.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
const phases=Array.from({length:38},(_,i)=>'C'+String(i+1).padStart(2,'0'));
const demand=(ok,code,message)=>{if(!ok)throw Object.assign(Error(message),{code});};
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
export function assertPrerequisites(progress,gates,history){
 demand(same(gates.release_prerequisites,phases)&&gates.core_ready===true&&progress.current_core_ready===true,'GATE_PREREQUISITES','Missing core readiness or exact C01-C38 requirements');
 demand(phases.every((id,i)=>progress.commits[i]?.id===id&&progress.commits[i].status==='verified'),'GATE_PREREQUISITES','C01-C38 must be verified');
 demand(history?.passed===true&&Array.isArray(history.phases)&&Array.isArray(history.reviews)&&same(history.phases.slice(0,38).map(x=>x.id),phases)&&history.phases.slice(0,38).every((x,i)=>x.source_identity===progress.commits[i].source_identity&&/^[a-f0-9]{40}$/.test(x.commit)&&/^[a-f0-9]{40}$/.test(x.tree)&&x.fixtures>0)&&same(history.reviews.slice(0,7),Array.from({length:7},(_,i)=>'CR-0'+(i+1))),'GATE_HISTORY','Missing source-bound prerequisites or review evidence');
}
export function assertFreshProof(p,expected){
 const bound=(r,commitKey='commit',treeKey='git_tree')=>r?.passed===true&&r[commitKey]===expected.commit&&r[treeKey]===expected.git_tree;
 const r=p?.runtime,o=p?.onboarding,k=p?.packaging,s=p?.distribution;
 demand(bound(r)&&r.source_identity===expected.source_identity,'GATE_SOURCE','Runtime proof is missing or wrong-source');
 demand(r.clone?.passed&&r.clone.stagedTree===expected.git_tree&&r.clone.browserEngine&&r.clone.browserStorage&&r.clone.referenceCandidate&&r.performance?.passed&&r.performance.target_qualified&&r.performance.source?.commit===expected.commit&&r.performance.source.git_tree===expected.git_tree&&r.performance.measurement?.oom_events===0&&r.performance.measurement?.oom_kills===0,'GATE_RUNTIME','Actual clean workflow or constrained performance absent');
 const browser=r.counts?.browser;
 const needed=['revisions','storage','history','canvas','offline','full-workflow-accessibility','blocker-recovery','privacy-policy','onboarding','user-guide','security'];
 demand(browser?.tests>=169&&browser.tests===browser.passed&&needed.every(x=>browser.files?.['tests/browser/'+x+'.spec.ts']>0)&&['domain','contracts','storage'].every(g=>Object.values(r.counts?.[g]??{}).length>0&&Object.values(r.counts[g]).every(x=>x.tests>0&&x.passed===x.tests&&x.failed===0&&x.skipped===0&&x.cancelled===0&&x.todo===0)),'GATE_RUNTIME','Incomplete runtime collection');
 demand(p.resources?.status==='locked'&&p.resources.upstream?.node_binary_matches_official_archive===true&&p.resources.upstream.npm_archive_checksum_verified===true&&p.resources.upstream.official_registry_entries===p.resources.npm_packages&&p.resources.lockfile_sha256===expected.lockfile_sha256,'GATE_LICENSE','Pinned upstream inventory not verified');
 demand(bound(o)&&o.clean_transport_clone&&o.isolated_npm_cache&&o.isolated_browser_install&&o.public_guide_workflow&&o.unexpected_failures?.length===0&&o.observations?.length===3&&o.observations.some(x=>x.messages?.some(m=>m.scope==='C36 native restart and failure recovery'&&m.passed&&m.process_restart&&m.layout_invariant&&m.accepted_bytes_preserved)),'GATE_ONBOARDING','Missing independent clean workflow/restart');
 demand(bound(k,'source_commit','source_tree')&&k.source_rebuild_equal&&k.extracted_runtime_c30&&k.prior_pointer_preserved&&k.replay_idempotent&&['staged_writer_killed','published_ack_lost','native_file_size_limit','tampered_payload','extra_file','immutable_version_conflict'].every(x=>k.negative_cases?.includes(x)),'GATE_PACKAGING','Missing actual reproducible package or fault recovery');
 demand(bound(s,'current_commit','current_tree')&&s.reader_rollback_preserved&&s.forward_recovery_preserved&&s.old_archive_rejected&&s.layout_invariant&&s.upgrade_generation===2&&['modified_byte','wrong_signer','forged_signature','expired_signature','stale_release','replay_revision','stale_revision','archive_replay'].every(x=>typeof s.negative_cases?.[x]==='string'),'GATE_DISTRIBUTION','Missing signed upgrade/rollback proof');
 demand(p.network?.passed===true&&p.privacy?.passed===true&&p.privacy.reset_fence_retained&&p.privacy.other_scope_preserved&&p.privacy.stale_writer_rejected&&p.blockers?.passed===true&&p.blockers.accepted_bytes_preserved&&p.blockers.layout_invariant,'GATE_RECOVERY','Missing network, privacy or native recovery proof');
 demand(p.artifact?.manifest?.source_commit===expected.commit&&p.artifact.manifest.source_tree===expected.git_tree&&p.artifact.digest===k.manifest_sha256&&p.artifact.checksums===k.checksums_sha256&&p.artifact.digest===s.manifest_sha256&&p.artifact.checksums===s.checksums_sha256,'GATE_ARTIFACT','Actual package bytes not bound to both test results');
}
const json=(path)=>JSON.parse(readFileSync(join(root,path),'utf8'));
const out=join(root,'dist/release-gate');
function record(output,scope){
 const values=output.split('\n').map(x=>x.replace(/^#\s*/, '').trim()).filter(x=>x.startsWith('{')).map(x=>{try{return JSON.parse(x)}catch{return null}}).filter(x=>x?.scope===scope);
 demand(values.length===1,'GATE_MISSING','Missing or ambiguous observed result: '+scope);return values[0];
}
export async function runReleaseGate(progress,gates){
 const commands=[];let expected=null,stage='prerequisites';
 // Only this ignored, dedicated output directory is reset; no user/browser data is touched.
 rmSync(out,{recursive:true,force:true});mkdirSync(out,{recursive:true});
 const env={...process.env};for(const name of ['WEB_TEST_CHROMIUM','PLAYWRIGHT_JSON_OUTPUT_FILE','PLAYWRIGHT_JSON_OUTPUT_NAME','PLAYWRIGHT_JSON_OUTPUT_DIR'])delete env[name];
 function run(command,args,label,timeout=180000){
  const r=spawnSync(command,args,{cwd:root,env,encoding:'utf8',timeout,maxBuffer:64*1024*1024});const stdout=r.stdout??'',stderr=r.stderr??'';
  const log=label+'.log';writeFileSync(join(out,log),stdout+'\n'+stderr);
  commands.push({command:[command,...args].join(' '),exit_code:r.status,artifact:log});
  demand(!r.error&&r.status===0,'GATE_COMMAND',label+' failed: '+(r.error?.message??r.status));return stdout;
 }
 try{
  demand(phases.every((id,i)=>progress.commits[i]?.id===id&&progress.commits[i].status==='verified')&&gates.core_ready===true,'GATE_PREREQUISITES','C01-C38 and core readiness required; missing: '+phases.filter((id,i)=>progress.commits[i]?.id!==id||progress.commits[i]?.status!=='verified').join(', '));
  const start=record(run('python3',['scripts/verify_ci_source.py','--output','dist/release-gate/source-before.json'],'source-before'), 'Source integrity only; runtime results belong to this commit\'s CI jobs');
  expected={commit:start.commit,git_tree:start.git_tree,source_identity:start.current_source_identity,lockfile_sha256:sha256(readFileSync(join(root,'package-lock.json')))};
  demand(start.passed&&(!env.GITHUB_SHA||env.GITHUB_SHA===expected.commit),'GATE_SOURCE','Checkout identity mismatch');
  const history=record(run('python3',['scripts/verify_runtime_prerequisites.py'],'history'),'Historical prerequisite source binding');assertPrerequisites(progress,gates,history);
  stage='fresh resources and build';
  const resources=record(run('node',['scripts/verify-resources.mjs','--online'],'resources',240000),'resource_lock_only');
  run('npm',['run','build'],'build');run('npm',['test'],'web-unit',240000);
  stage='fresh engine and native storage';
  const runtime=record(run('npm',['run','test:runtime'],'runtime',1200000),'C06 runtime CI');
  const dir=join(root,'dist/runtime-ci'),envelope=json('dist/runtime-ci/evidence.json'),key=readFileSync(join(dir,'run-public-key.txt'));
  const artifacts=new Map(readdirSync(dir).filter(n=>!['evidence.json','run-public-key.txt'].includes(n)).map(n=>{const path=join(dir,n);demand(lstatSync(path).isFile()&&!lstatSync(path).isSymbolicLink(),'GATE_ARTIFACT','Unsafe runtime evidence');return [n,readFileSync(path)];}));
  const sealed=verifyEvidence(envelope,key,{...expected,requiredArtifacts:['source-before.json','source-after.json','prerequisites.json','resources.json','browser.json','clone.log','performance.json']},artifacts);
  demand(sealed.passed&&envelope.manifest.commit===runtime.commit&&same(envelope.manifest.counts,runtime.counts),'GATE_RUNTIME','Runtime report differs from sealed inventory');
  stage='native security and recovery';
  const network=record(run('node',['--test','tests/web/network-boundaries.test.mjs'],'network'),'C32 real network boundaries');
  const blockers=record(run('npm',['run','test:blockers'],'blockers',240000),'C37 actual startup and native recovery');
  const privacy=record(run('npm',['run','test:policy'],'privacy',240000),'C38 local privacy scoped native deletion and recovery');
  stage='packaging and signed upgrades';
  const packaging=record(run('npm',['run','test:release'],'packaging',600000),'C31 reproducible local packaging');
  const distribution=record(run('npm',['run','test:distribution'],'distribution',600000),'C35 actual signed distribution and data-safe upgrade');
  run('npm',['run','package:release'],'package',600000);
  const artifact=await readCurrent(join(root,'dist/releases'));
  stage='separate clean transport clone';
  const onboarding=record(run('npm',['run','test:onboarding'],'onboarding',900000),'C36 separate clean-environment public guide onboarding');
  const proof={resources,runtime,network,blockers,privacy,packaging,distribution,onboarding,artifact:{manifest:artifact.manifest,digest:artifact.digest,checksums:artifact.checksums}};
  assertFreshProof(proof,expected);
  const end=record(run('python3',['scripts/verify_ci_source.py','--output','dist/release-gate/source-after.json'],'source-after'),'Source integrity only; runtime results belong to this commit\'s CI jobs');
  demand(end.passed&&end.commit===expected.commit&&end.git_tree===expected.git_tree&&end.current_source_identity===expected.source_identity,'GATE_SOURCE','Source changed during gate');
  const fixture_sha256=Object.fromEntries(['positive.json','negative.json','README.md'].map(n=>{const p='tests/fixtures/riskweft/C39/'+n;return [p,sha256(readFileSync(join(root,p)))];}));
  const report={schema_version:1,scope:'C39 exact-source OSS release readiness',passed:true,...expected,fixture_license:'Apache-2.0',fixture_sha256,history,commands,proof,run_integrity:sealed,publication_authorized:false,public_release_published:false,limitations:['Ephemeral runtime signer is not publisher identity.','Supported automated local Linux profile; not an independent audit, human adoption or production certification.','C40 requires maintainer-authorized publication and actual installed published artifact proof.']};
  writeFileSync(join(out,'report.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));return report;
 }catch(error){const report={schema_version:1,scope:'C39 exact-source OSS release readiness',passed:false,source:expected,stage,code:error.code??'GATE_FAILURE',error:error.message,commands,publication_authorized:false,public_release_published:false};writeFileSync(join(out,'report.json'),JSON.stringify(report,null,2)+'\n');console.error(JSON.stringify(report));throw error;}
}

import {spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync,mkdirSync,rmSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {generateKeyPairSync} from 'node:crypto';
import {arch,platform,release,availableParallelism,totalmem} from 'node:os';
import {chromium} from 'playwright';
import {groups,discover,tapCounts,browserCounts} from './runtime-discovery.mjs';
import {sealEvidence,verifyEvidence,sha256} from './runtime-evidence.mjs';
const root=fileURLToPath(new URL('../',import.meta.url)),out=join(root,'dist/runtime-ci');
const demand=(ok,message)=>{if(!ok)throw Error(message);};
const commands=[];
const env={...process.env};
delete env.WEB_TEST_CHROMIUM;
delete env.PLAYWRIGHT_JSON_OUTPUT_FILE;
delete env.PLAYWRIGHT_JSON_OUTPUT_NAME;
delete env.PLAYWRIGHT_JSON_OUTPUT_DIR;
function run(command,args,artifact,timeout=180000){
  const result=spawnSync(command,args,{cwd:root,env,encoding:'utf8',maxBuffer:32*1024*1024,timeout});
  const stdout=result.stdout??'',stderr=result.stderr??'';
  if(artifact)writeFileSync(join(out,artifact),stdout);
  if(stderr)process.stderr.write(stderr);
  if(result.error||result.status!==0){process.stderr.write(stdout);throw Error(command+' '+args.join(' ')+' failed: '+(result.error?.message??result.status)+'; timeout_ms='+timeout);}
  commands.push({command:[command,...args].join(' '),exit_code:result.status,artifact:artifact??null});
  return stdout;
}
function lastJSON(output){const line=output.trim().split('\n').at(-1);return JSON.parse(line);}
try{
  rmSync(out,{recursive:true,force:true});mkdirSync(out,{recursive:true});
  const head=run('git',['rev-parse','HEAD']).trim(),tree=run('git',['rev-parse','HEAD^{tree}']).trim();
  demand(!process.env.GITHUB_SHA||process.env.GITHUB_SHA===head,'Checked out source differs from workflow source.');
  const beforeStatus=run('git',['status','--porcelain','--untracked-files=normal']).trim();
  demand(beforeStatus==='','Runtime verification requires a clean checkout: '+beforeStatus);
  const source=lastJSON(run('python3',['scripts/verify_ci_source.py','--output','dist/runtime-ci/source-before.json'],'source-before.log'));
  demand(source.passed&&source.commit===head&&source.git_tree===tree,'Source verifier mismatch.');
  const prereqs=lastJSON(run('python3',['scripts/verify_runtime_prerequisites.py'],'prerequisites.json'));
  const verified=JSON.parse(readFileSync(join(root,'plans/progress.json'))).commits.filter(row=>row.status==='verified').map(row=>row.id);
  demand(prereqs.passed&&verified.length>=9&&JSON.stringify(prereqs.phases.map(row=>row.id))===JSON.stringify(verified)&&prereqs.review==='CR-'+String(Math.floor(verified.length/5)).padStart(2,'0'),'Prerequisite proof missing.');
  run('node',['scripts/roadmap.mjs','validate'],'plan.log');
  const resources=lastJSON(run('node',['scripts/verify-resources.mjs'],'resources.json'));
  const fixtureDir='tests/fixtures/riskweft/C06/';
  const fixtureHashes=Object.fromEntries(['positive.json','negative.json','README.md'].map(name=>[fixtureDir+name,sha256(readFileSync(join(root,fixtureDir,name)))]));
  for(const name of ['positive.json','negative.json']){
    const value=JSON.parse(readFileSync(join(root,fixtureDir,name)));
    demand(value.schema_version===1&&value.provenance.license==='Apache-2.0'&&value.provenance.contains_real_data===false,'Invalid fixture provenance.');
  }
  const collected={},counts={};
  const tracked=new Set(run('git',['ls-files','-z']).split('\0'));
  for(const group of groups){
    const files=discover(root,group);demand(files.every(file=>tracked.has(file)),'Untracked runtime test.');
    collected[group.name]=files;
    if(group.name==='browser'){
      const report=run(process.execPath,['node_modules/@playwright/test/cli.js','test','--reporter=json','--retries=0',...files],'browser.json',480000);
      counts.browser=browserCounts(JSON.parse(report),files,group.minimum);
    }else{
      counts[group.name]={};
      for(const file of files){
        const name=group.name+'-'+file.replaceAll('/','_')+'.tap';
        counts[group.name][file]=tapCounts(run(process.execPath,['--test','--test-reporter=tap',file],name),group.minimum[file]??1);
      }
    }
  }
  const browser=await chromium.launch({headless:true});
  let browserVersion;try{browserVersion=browser.version();}finally{await browser.close();}
  const browserRegistry=JSON.parse(readFileSync(join(root,'node_modules/playwright-core/browsers.json')));
  const pinnedChromium=browserRegistry.browsers.find(x=>x.name==='chromium');
  demand(pinnedChromium?.browserVersion===browserVersion,'Installed Chromium differs from locked Playwright browser version.');
  const clone=lastJSON(run('npm',['run','test:clone','--','--engine','--c30'],'clone.log',420000));
  demand(clone.passed&&clone.stagedTree===tree&&clone.browserEngine&&clone.browserStorage&&clone.referenceCandidate&&!clone.coreReady,'Actual clean clone engine/storage proof missing.');
  const performance=lastJSON(run('bash',['scripts/benchmark-target.sh'],'performance.json',180000));
  demand(performance.scope==='C28 measured local workload'&&performance.passed===true&&performance.target_qualified===true&&performance.source.commit===head&&performance.source.git_tree===tree&&performance.measurement.oom_events===0&&performance.measurement.oom_kills===0,'C28 constrained performance proof missing or mismatched.');
  const final=lastJSON(run('python3',['scripts/verify_ci_source.py','--output','dist/runtime-ci/source-after.json'],'source-after.log'));
  demand(final.passed&&final.commit===head&&final.git_tree===tree&&final.current_source_identity===source.current_source_identity,'Source changed during verification.');
  const afterStatus=run('git',['status','--porcelain','--untracked-files=normal']).trim();
  demand(afterStatus==='','Source became dirty: '+afterStatus);
  const artifacts=new Map(readdirSync(out).sort().map(name=>[name,readFileSync(join(out,name))]));
  const manifest={scope:'C06 runtime CI',passed:true,commit:head,git_tree:tree,source_identity:source.current_source_identity,core_ready:false,
    toolchain:{...resources.versions,chromium:browserVersion,chromium_revision:pinnedChromium.revision,python:run('python3',['--version']).trim(),git:run('git',['--version']).trim()},
    hardware:{platform:platform(),arch:arch(),kernel:release(),available_parallelism:availableParallelism(),ram_bytes:totalmem()},
    fixtures:fixtureHashes,fixture_license:'Apache-2.0',prerequisites:prereqs.phases,review:prereqs.review,collection:collected,counts,clone,performance,commands,
    artifacts:[...artifacts].map(([name,bytes])=>({name,bytes:bytes.length,sha256:sha256(bytes)})),
    signature_scope:'ephemeral CI-run integrity only; no release signer identity or independent attestation'};
  const {privateKey,publicKey}=generateKeyPairSync('ed25519');
  const trustedKey=publicKey.export({type:'spki',format:'pem'});
  const envelope=sealEvidence(manifest,privateKey);
  const expected={commit:head,git_tree:tree,source_identity:source.current_source_identity,requiredArtifacts:['source-before.json','source-after.json','prerequisites.json','resources.json','browser.json','clone.log','performance.json']};
  const checked=verifyEvidence(envelope,trustedKey,expected,artifacts);
  writeFileSync(join(out,'evidence.json'),JSON.stringify(envelope,null,2)+'\n');
  writeFileSync(join(out,'run-public-key.txt'),trustedKey);
  console.log(JSON.stringify({scope:manifest.scope,passed:checked.passed,commit:head,git_tree:tree,source_identity:manifest.source_identity,toolchain:manifest.toolchain,hardware:manifest.hardware,fixtures:fixtureHashes,prerequisites:prereqs.phases,review:prereqs.review,collection:collected,counts,clone,performance,commands,artifact_inventory:manifest.artifacts,signer:checked.signer,signature_scope:manifest.signature_scope,core_ready:false}));
}catch(error){console.error('RUNTIME CI FAILED: '+error.message);process.exitCode=1;}

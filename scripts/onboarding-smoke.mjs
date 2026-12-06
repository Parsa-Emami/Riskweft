import {spawnSync} from 'node:child_process';
import {readFile,mkdtemp,mkdir,rm,writeFile} from 'node:fs/promises';
import {existsSync,writeFileSync} from 'node:fs';
import {tmpdir,platform,arch,release,totalmem,availableParallelism} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
const root=fileURLToPath(new URL('../',import.meta.url));
const temp=await mkdtemp(join(tmpdir(),'riskweft-c36-')),checkout=join(temp,'Riskweft'),reportDir=join(root,'dist','onboarding-c36');
const env={...process.env,npm_config_cache:join(temp,'npm-cache'),PLAYWRIGHT_BROWSERS_PATH:join(temp,'browsers')};
for(const name of ['WEB_TEST_CHROMIUM','PLAYWRIGHT_JSON_OUTPUT_FILE','PLAYWRIGHT_JSON_OUTPUT_NAME','PLAYWRIGHT_JSON_OUTPUT_DIR'])delete env[name];
const commands=[],failures=[];
let source=null,tree=null,stage='initialization';const start=performance.now();
await rm(reportDir,{recursive:true,force:true});await mkdir(reportDir,{recursive:true});
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
function demand(condition,message){if(!condition)throw Error(message);}
function run(command,args,cwd,{timeout=180000,expectedFailure=false,contains}={}){
 const t=performance.now(),r=spawnSync(command,args,{cwd,env,encoding:'utf8',maxBuffer:32*1024*1024,timeout}),output=(r.stdout??'')+(r.stderr??'');
 commands.push({command:[command,...args].join(' ').replaceAll(temp,'<isolated>'),exit_code:r.status,elapsed_ms:Math.round(performance.now()-t),expected_failure:expectedFailure});
 const ok=!r.error&&(expectedFailure?r.status===1&&output.includes(contains):r.status===0);
 if(!ok){if(args.includes('--reporter=json')&&r.stdout){try{JSON.parse(r.stdout);writeFileSync(join(reportDir,'browser-failure.json'),r.stdout);}catch{}}failures.push({stage:commands.at(-1).command,exit_code:r.status,error:r.error?.message??'unexpected outcome'});console.error(output.slice(-12000));throw Error('C36 command failed: '+commands.at(-1).command);}
 return r.stdout.trim();
}
function observations(report){
 const found=[];const walk=suite=>{for(const spec of suite.specs??[])for(const test of spec.tests??[]){
  demand(test.results?.length===1&&test.results[0].status==='passed'&&test.status==='expected','Unexpected/ retried browser result: '+spec.title);
  const result=test.results[0],messages=(result.stdout??[]).flatMap(x=>(x.text??'').split('\n')).filter(x=>x.startsWith('{"scope":')).map(x=>JSON.parse(x));
  found.push({title:spec.title,elapsed_ms:result.duration,messages});
 }for(const child of suite.suites??[])walk(child);};for(const s of report.suites??[])walk(s);return found;
}
let record;
try{
 stage='source and clean clone';
 source=run('git',['rev-parse','HEAD'],root);tree=run('git',['rev-parse','HEAD^{tree}'],root);
 demand(!process.env.GITHUB_SHA||process.env.GITHUB_SHA===source,'Checked-out source mismatch');
 demand(run('git',['status','--porcelain','--untracked-files=normal'],root)==='','C36 needs committed clean source');
 const spec=JSON.parse(await readFile(join(root,'tests/scenarios/onboarding-c36.json'),'utf8'));
 demand(spec.reference_spec==='tests/scenarios/clone-to-value.json'&&spec.provenance?.license==='Apache-2.0'&&spec.provenance?.contains_real_data===false,'Invalid C36 fixture provenance');
 demand(spec?.schema_version===1&&spec.guide==='docs/release/USER_GUIDE.md','Missing onboarding contract');
 // Transport clone of the exact CI candidate, rather than a remote default branch that could move.
 // --no-local prevents hard-link copying; retain full history and independently check the tree.
 run('git',['clone','--quiet','--no-local',root,checkout],temp);
 run('git',['checkout','--quiet','--detach',source],checkout);
 demand(run('git',['rev-parse','HEAD^{tree}'],checkout)===tree,'Clone tree mismatch');
 demand(!existsSync(join(checkout,'node_modules'))&&!existsSync(join(checkout,'dist'))&&!existsSync(env.npm_config_cache)&&!existsSync(env.PLAYWRIGHT_BROWSERS_PATH),'Clone or cache not clean');
 const guide=await readFile(join(checkout,spec.guide),'utf8'),text=guide.toString();
 demand(text.includes('git clone https://github.com/Parsa-Emami/Riskweft.git\ncd Riskweft\nnpm run setup\nnpm start'),'Public guide install commands changed');
 const node=run('node',['--version'],checkout),npm=run('npm',['--version'],checkout);
 stage='public setup and resource verification';
 // The public guide's exact setup command; no parent build/node_modules/cache.
 run('npm',['run','setup'],checkout,{timeout:240000});
 run('node',['scripts/verify-resources.mjs','--online'],checkout,{timeout:240000});
 // Browser installation is infrastructure for the automated observer, not an app prerequisite or user-guide action.
 stage='isolated browser installation';
 run('npx',['--no-install','playwright','install','--with-deps','chromium'],checkout,{timeout:240000});
 stage='missing prerequisite rejection';
 const negative=JSON.parse(await readFile(join(checkout,'tests/fixtures/riskweft/C36/negative.json'),'utf8'));
 run('npm',['start','--','--root',negative.missing_root],checkout,{expectedFailure:true,contains:negative.expected.missing_root,timeout:15000});
 // The repository's Playwright config launches exactly npm start from the clone. No dev server or synthetic readiness.
 demand(JSON.stringify(spec.browser_tests)===JSON.stringify(['tests/browser/user-guide.spec.ts','tests/browser/onboarding.spec.ts']),'Unexpected onboarding test collection');
 stage='actual public guide and recovery';
 const report=JSON.parse(run('npm',['run','--silent','test:browser','--',...spec.browser_tests,'--workers=1','--retries=0','--reporter=json'],checkout,{timeout:300000}));
 await writeFile(join(reportDir,'browser.json'),JSON.stringify(report,null,2)+'\n');
 const tests=observations(report),messages=tests.flatMap(x=>x.messages);
 demand(tests.length===3&&report.stats.expected===3&&report.stats.unexpected===0&&report.stats.flaky===0&&report.stats.skipped===0,'Incomplete onboarding scenarios');
 const guideRun=messages.find(x=>x.scope==='C34 automated public guide walkthrough'&&x.passed===true),negativeRun=messages.find(x=>x.scope==='C34 guide negative states'&&x.passed===true),restart=messages.find(x=>x.scope==='C36 native restart and failure recovery'&&x.passed===true);
 demand(guideRun?.guide_sha256===sha(guide)&&guideRun.generations===4&&guideRun.portable_restore&&negativeRun?.accepted_preserved&&negativeRun.provider_unavailable&&restart?.process_restart&&restart.layout_invariant&&restart.accepted_bytes_preserved&&restart.malformed_rejected&&restart.provider_unavailable_rejected,'Incomplete real workflow or recovery proof');
 demand(run('git',['status','--porcelain','--untracked-files=normal'],checkout)===''&&run('git',['rev-parse','HEAD^{tree}'],checkout)===tree,'Clone source changed');
 const registry=JSON.parse(await readFile(join(checkout,'node_modules/playwright-core/browsers.json'),'utf8'));
 const browser=registry.browsers.find(x=>x.name==='chromium');
 demand(restart.chromium===browser.browserVersion,'Observed browser version differs from the locked registry');
 record={scope:'C36 separate clean-environment public guide onboarding',passed:true,commit:source,git_tree:tree,guide_sha256:sha(guide),fixture_license:'Apache-2.0',fixture_sha256:restart.fixture_sha256,guide_fixture_sha256:guideRun.fixture_sha256,commands,unexpected_failures:failures,observations:tests,elapsed_ms:Math.round(performance.now()-start),environment:{node,npm,chromium:browser.browserVersion,chromium_revision:browser.revision,platform:platform(),arch:arch(),kernel:release(),parallelism:availableParallelism(),ram_bytes:totalmem()},clean_transport_clone:true,isolated_npm_cache:true,isolated_browser_install:true,public_guide_workflow:true,independent_human:false,market_validation:'UNVALIDATED',limitations:['Local transport clone of exact CI candidate, not a live default-branch clone or external contributor.','Separate clean hosted runner; browser actions automated, timing includes infrastructure and test overhead, not human effort.','Locked Chromium/Linux, synthetic fixtures; no public artifact publication or customer demand claim.']};
 await mkdir(reportDir,{recursive:true});await writeFile(join(reportDir,'onboarding.json'),JSON.stringify(record,null,2)+'\n');await writeFile(join(reportDir,'browser.json'),JSON.stringify(report,null,2)+'\n');
 console.log(JSON.stringify(record));
}catch(error){record={scope:'C36 separate clean-environment public guide onboarding',passed:false,commit:source,git_tree:tree,stage,elapsed_ms:Math.round(performance.now()-start),commands,unexpected_failures:failures,error:error.message};await mkdir(reportDir,{recursive:true});await writeFile(join(reportDir,'onboarding.json'),JSON.stringify(record,null,2)+'\n');console.error(JSON.stringify(record));process.exitCode=1;}
finally{await rm(temp,{recursive:true,force:true});}

import {spawnSync} from 'node:child_process';
import {readFile,writeFile,mkdtemp,mkdir,rm,access} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {tmpdir} from 'node:os';
import {createHash} from 'node:crypto';
import {performance} from 'node:perf_hooks';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url)),out=join(root,'dist/onboarding-ci');
const temp=await mkdtemp(join(tmpdir(),'riskweft-c36-')),checkout=join(temp,'RiskWeft'),commands=[];
const env={...process.env,NPM_CONFIG_CACHE:join(temp,'npm-cache')};
delete env.WEB_TEST_CHROMIUM;delete env.NODE_PATH;
if(process.argv.includes('--install-browser'))env.PLAYWRIGHT_BROWSERS_PATH=join(temp,'browsers');
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
function command(cmd,args,cwd,{timeout=180000,expected=0,label=args.join(' ')}={}){
 const start=performance.now(),result=spawnSync(cmd,args,{cwd,env,encoding:'utf8',timeout,maxBuffer:32*1024*1024});
 const output=(result.stdout??'')+(result.stderr??'');
 commands.push({command:label,exit_code:result.status,wall_ms:Math.round(performance.now()-start),expected_exit:expected,output_sha256:sha(output)});
 if(result.error||result.status!==expected)throw Error(label+' failed: '+(result.error?.message??output.slice(-3000)));
 return {stdout:result.stdout??'',stderr:result.stderr??'',output};
}
const git=(args,cwd=root)=>command('git',args,cwd).stdout.trim();
let source,tree,stage='source';
try{
 await rm(out,{recursive:true,force:true});await mkdir(out,{recursive:true});
 source=git(['rev-parse','HEAD']);tree=git(['rev-parse','HEAD^{tree}']);
 if(git(['status','--porcelain','--untracked-files=normal']))throw Error('C36 requires a clean committed source');
 if(!process.env.npm_execpath)throw Error('Run through npm run test:onboarding');
 if(process.env.GITHUB_SHA&&source!==process.env.GITHUB_SHA)throw Error('CI source differs from checkout');
 stage='transport clone';
 const bare=join(temp,'source.git');git(['init','--bare','--quiet',bare]);
 const objects=resolve(root,git(['rev-parse','--git-path','objects']));
 await mkdir(join(bare,'objects','info'),{recursive:true});await writeFile(join(bare,'objects','info','alternates'),objects+'\n');
 git(['--git-dir='+bare,'update-ref','refs/heads/candidate',source]);
 command('git',['clone','--quiet','--no-local','--branch','candidate',bare,checkout],temp,{label:'git clone --no-local <exact committed candidate> RiskWeft'});
 if(git(['rev-parse','HEAD'],checkout)!==source||git(['rev-parse','HEAD^{tree}'],checkout)!==tree)throw Error('Cloned source identity mismatch');
 for(const path of ['node_modules','dist/web']){let absent=false;try{await access(join(checkout,path));}catch(e){if(e.code!=='ENOENT')throw e;absent=true;}if(!absent)throw Error('Clone unexpectedly contains prebuilt '+path);}
 const guide=await readFile(join(checkout,'docs/release/USER_GUIDE.md'),'utf8'),negative=JSON.parse(await readFile(join(checkout,'tests/fixtures/riskweft/C36/negative.json'),'utf8'));
 for(const text of ['git clone https://github.com/Parsa-Emami/Riskweft.git','cd RiskWeft','npm run setup','npm start','http://127.0.0.1:4173'])if(!guide.includes(text))throw Error('Public guide no longer documents '+text);
 stage='missing build negative';
 const missing=command(process.execPath,[process.env.npm_execpath,'start'],checkout,{expected:1,timeout:15000,label:'npm start (before setup; missing built assets)'});
 if(!missing.output.includes(negative.expected.missing_build))throw Error('Missing build did not produce documented failure');
 stage='public setup';
 const setup=command(process.execPath,[process.env.npm_execpath,'run','setup'],checkout,{timeout:240000,label:'npm run setup'});
 await writeFile(join(out,'setup.log'),setup.output);
 if(process.argv.includes('--install-browser')){
  stage='test browser prerequisite';
  const installed=command(process.execPath,[process.env.npm_execpath,'exec','--no','--','playwright','install','--with-deps','chromium'],checkout,{timeout:240000,label:'CI only: install locked Chromium and OS dependencies'});
  await writeFile(join(out,'browser-install.log'),installed.output);
 }
 stage='guide browser';
 const browser=command(process.execPath,['scripts/onboarding-guide.mjs'],checkout,{timeout:240000,label:'Automated public guide in cloned browser'});
 await writeFile(join(out,'guide.log'),browser.output);
 const observed=JSON.parse(browser.stdout.trim().split('\n').at(-1));
 if(observed.scope!=='C36 public guide repeat'||observed.passed!==true||observed.source_commit!==source||observed.git_tree!==tree||observed.steps.length!==9||observed.steps.some(x=>x.passed!==true)||observed.negative.malformed!==true||observed.negative.provider!==true||observed.negative.corrupt_archive!==true||observed.negative.missing_fixture!==true||observed.restart_process!==true||observed.layout_invariant!==true)throw Error('Incomplete onboarding observations');
 if(git(['status','--porcelain','--untracked-files=normal'],checkout)||git(['status','--porcelain','--untracked-files=normal']))throw Error('Source changed during onboarding');
 const evidence={scope:'C36 separate clean-environment onboarding',passed:true,source_commit:source,git_tree:tree,guide_sha256:sha(guide),clone_transport:'Git transport from exact committed candidate, not independent public URL availability',clean_checkout:true,clean_npm_cache:true,ci_browser_install:process.argv.includes('--install-browser'),missing_build_rejected:true,commands,observed,human_participant:false,market_validation:'UNVALIDATED',limitations:['Automated separate clean CI runner and browser profile; not a human usability study.','CI installs browser dependencies as a harness prerequisite; user guide assumes browser installed.','Wall times include automation and runner overhead; no human-effort or universal latency claim.']};
 await writeFile(join(out,'evidence.json'),JSON.stringify(evidence,null,2)+'\n');console.log(JSON.stringify(evidence));
}catch(error){const failure={scope:'C36 separate clean-environment onboarding',passed:false,source_commit:source,git_tree:tree,stage,error:error.message.slice(0,3000),commands};await writeFile(join(out,'failure.json'),JSON.stringify(failure,null,2)+'\n');console.error(JSON.stringify(failure));process.exitCode=1;}
finally{await rm(temp,{recursive:true,force:true});}

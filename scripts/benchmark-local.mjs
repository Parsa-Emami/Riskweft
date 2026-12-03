import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync,readdirSync,lstatSync,statfsSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir,platform,release,arch,availableParallelism,totalmem} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {createHash} from 'node:crypto';
import {chromium} from 'playwright';
import {createWebServer} from './serve-web.mjs';
import {scenario,positive,negative,makeWorkload,fixtureHashes,summarize} from './benchmark-workload.mjs';
const required=process.argv.includes('--target');
const fail=(message)=>{throw Error(message);};
const read=(p)=>readFileSync(p,'utf8').trim();
const json=p=>JSON.parse(read(p));
const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim();
const round=n=>Math.round(n*1000)/1000;
const hash=s=>createHash('sha256').update(s).digest('hex');
const statMap=text=>Object.fromEntries(text.split('\n').map(s=>s.trim().split(/\s+/)).map(([k,v])=>[k,Number(v)]));
function cgroup(){
 if(platform()!=='linux')return null;
 const row=read('/proc/self/cgroup').split('\n').find(s=>s.startsWith('0::'));
 if(!row)return null;const path=join('/sys/fs/cgroup',row.slice(3));
 try{
  const [quota,period]=read(join(path,'cpu.max')).split(' '),memory=read(join(path,'memory.max')),swap=read(join(path,'memory.swap.max'));
  return {path,cpu_quota:quota==='max'?null:Number(quota)/Number(period),memory_limit:memory==='max'?null:Number(memory),swap_limit:swap==='max'?null:Number(swap)};
 }catch{return null;}
}
const group=cgroup();
const qualified=!!group&&group.cpu_quota===scenario.hardware.cpu_quota_cores&&group.memory_limit===scenario.hardware.memory_bytes&&group.swap_limit===0;
if(required&&!qualified)fail('Target hardware envelope unavailable: expected dedicated Linux cgroup with CPU quota 2, 4 GiB memory and zero swap. Actual '+JSON.stringify(group));
if(git('status','--porcelain','--untracked-files=normal'))fail('Benchmark requires clean source');
const source={commit:git('rev-parse','HEAD'),git_tree:git('rev-parse','HEAD^{tree}')};
if(process.env.GITHUB_SHA&&process.env.GITHUB_SHA!==source.commit)fail('Benchmark source mismatch');
const profile=mkdtempSync(join(tmpdir(),'riskweft-c28-'));
const free=()=>{const s=statfsSync(profile,{bigint:true});return Number(s.bavail*s.bsize);};
function disk(path){let logical=0,allocated=0,files=0;for(const entry of readdirSync(path,{withFileTypes:true})){const p=join(path,entry.name),s=lstatSync(p);if(entry.isSymbolicLink())continue;if(entry.isDirectory()){const sub=disk(p);logical+=sub.logical_bytes;allocated+=sub.allocated_bytes;files+=sub.files;}else if(entry.isFile()){logical+=s.size;allocated+=s.blocks*512;files++;}}return {logical_bytes:logical,allocated_bytes:allocated,files};}
const freeBefore=free();if(required&&freeBefore<scenario.hardware.min_free_disk_bytes){rmSync(profile,{recursive:true,force:true});fail('Insufficient target free disk capacity');}
function counters(){
 if(!qualified)return null;
 const cpu=statMap(read(join(group.path,'cpu.stat'))),events=statMap(read(join(group.path,'memory.events')));
 return {cpu_usage_usec:cpu.usage_usec,cpu_user_usec:cpu.user_usec,cpu_system_usec:cpu.system_usec,throttled_usec:cpu.throttled_usec,nr_throttled:cpu.nr_throttled,memory_current_bytes:Number(read(join(group.path,'memory.current'))),memory_peak_bytes:Number(read(join(group.path,'memory.peak'))),events};
}
let maxRss=0,maxProcesses=0,sampleCount=0;
function sample(){if(!qualified)return;let rss=0,n=0;for(const pid of read(join(group.path,'cgroup.procs')).split(/\s+/)){try{const s=read('/proc/'+pid+'/status'),m=/^VmRSS:\s+(\d+) kB/m.exec(s);if(m){rss+=Number(m[1])*1024;n++;}}catch{}}maxRss=Math.max(maxRss,rss);maxProcesses=Math.max(maxProcesses,n);sampleCount++;}
const first=counters(),phases=[];
async function measure(name,fn){const a=counters(),start=performance.now();try{return await fn();}finally{const b=counters();phases.push({name,wall_ms:round(performance.now()-start),cpu_usec:a&&b?b.cpu_usage_usec-a.cpu_usage_usec:null,memory_current_bytes:b?.memory_current_bytes??null,memory_peak_bytes:b?.memory_peak_bytes??null});sample();}}
const server=createWebServer({root:'dist/web',config:json('ops/web/runtime-config.json'),projectId:json('ops/web/brand.json').slug});
let context=null,timer=null;
async function waitText(page,id,text){await page.waitForFunction(({id,text})=>document.querySelector('[data-testid="'+id+'"]')?.textContent?.includes(text),{id,text},{timeout:15000});}
const element=(page,id)=>page.getByTestId(id),draft=page=>page.getByLabel('Bootstrap architecture revision JSON');
const evaluation=page=>page.getByRole('region',{name:'Architecture evaluation',exact:true}),local=page=>page.getByRole('region',{name:'Local storage',exact:true}),rules=page=>page.getByRole('region',{name:'Declarative rule packs',exact:true});
const startButton=page=>evaluation(page).getByRole('button',{name:'Evaluate architecture',exact:true}),cancelButton=page=>evaluation(page).getByRole('button',{name:'Cancel evaluation',exact:true});
const result=page=>element(page,'evaluation-result');
const status=page=>element(page,'evaluation-status');
async function open(origin){context=await chromium.launchPersistentContext(profile,{headless:true,viewport:{width:1280,height:900},acceptDownloads:true});context.setDefaultTimeout(15000);const page=context.pages()[0]??await context.newPage();await page.goto(origin);await waitText(page,'engine-state','ready:');return page;}
async function compile(page){await rules(page).getByRole('button',{name:'Load bundled STRIDE pack'}).click();await rules(page).getByRole('button',{name:'Compile rule pack'}).click();await waitText(page,'rule-status','Compiled 8 rules');const digest=await element(page,'rule-digest').locator('code').innerText();assert.match(digest,/^[a-f0-9]{64}$/);return digest;}
async function snapshot(page){return page.evaluate(()=>new Promise((resolve,reject)=>{const request=indexedDB.open('riskweft-local-c05',1);request.onerror=()=>reject(request.error);request.onsuccess=()=>{const db=request.result,tx=db.transaction('workspace'),s=tx.objectStore('workspace'),keys=s.getAllKeys(),values=s.getAll();tx.oncomplete=()=>{db.close();resolve({keys:keys.result,values:values.result});};tx.onabort=()=>{db.close();reject(tx.error);};};}));}
async function complete(page,action=()=>startButton(page).click()){
 const started=performance.now();await action();await waitText(page,'evaluation-status','Evaluation complete');await result(page).waitFor({state:'visible'});return {latency_ms:round(performance.now()-started),summary:await element(page,'evaluation-summary').innerText(),semantic:await element(page,'evaluation-semantic-digest').innerText(),evaluation:await element(page,'evaluation-digest').innerText(),provenance:await element(page,'provenance-digest').innerText()};
}
async function rejected(page,expected){
 const start=performance.now();await startButton(page).click();await waitText(page,'evaluation-status',expected);assert.equal(await result(page).count(),0);return {code:expected,latency_ms:round(performance.now()-start),partial_report:false};
}
try{
 server.listen(0,'127.0.0.1');await once(server,'listening');const origin='http://127.0.0.1:'+server.address().port;
 timer=setInterval(sample,100);timer.unref();
 const page=await measure('cold_browser_start',()=>open(origin));
 const session=await context.newCDPSession(page),version=await session.send('Browser.getVersion');await session.detach();
 const pinned=json('node_modules/playwright-core/browsers.json').browsers.find(x=>x.name==='chromium');assert.equal(version.product.split('/').at(-1),pinned.browserVersion,'Locked browser mismatch');
 const digest=await measure('compile_rules',()=>compile(page));const model=makeWorkload(positive,digest),text=JSON.stringify(model);
 assert.ok(Buffer.byteLength(text)<scenario.revision_bytes);
 await measure('load_target_and_commit',async()=>{await draft(page).fill(text);await local(page).getByRole('button',{name:'Enable local demo storage'}).click();await local(page).getByRole('button',{name:'Commit revision locally'}).click();await waitText(page,'storage-generation','1');});
 const baseline=await snapshot(page),accepted=await element(page,'accepted-semantic-hash').innerText();assert.match(accepted,/^[a-f0-9]{64}$/);
 const samples=[],expectedSummary=scenario.target.expected_findings+' findings · '+scenario.target.flows+' flows · 8 rules · '+scenario.target.expected_pairs+' evaluations';
 let reference;
 const same=(observed)=>{assert.equal(observed.summary,expectedSummary);assert.equal(observed.semantic,accepted);if(reference){assert.equal(observed.semantic,reference.semantic);assert.equal(observed.evaluation,reference.evaluation);assert.equal(observed.provenance,reference.provenance);}else reference=observed;};
 await measure('target_repeated_evaluation',async()=>{for(let i=0;i<scenario.samples;i++){const observed=await complete(page);same(observed);samples.push(observed.latency_ms);}});
 await measure('layout_invariance',async()=>{await draft(page).fill(JSON.stringify(makeWorkload(positive,digest,'layout')));same(await complete(page));assert.deepEqual(await snapshot(page),baseline);});
 const overload=await measure('over_limit_flows',async()=>{await draft(page).fill(JSON.stringify(makeWorkload(positive,digest,'over-limit')));return rejected(page,negative.expected_over_limit);});
 const dense=await measure('dense_result_budget',async()=>{await draft(page).fill(JSON.stringify(makeWorkload(positive,digest,'dense')));const begin=performance.now();await startButton(page).click();await page.waitForFunction(()=>/Evaluation complete|LIMIT_EXCEEDED|DEADLINE_EXCEEDED/.test(document.querySelector('[data-testid="evaluation-status"]')?.textContent??''),null,{timeout:15000});const observed=await status(page).innerText(),latency_ms=round(performance.now()-begin);if(observed.includes('Evaluation complete')){const summary=await element(page,'evaluation-summary').innerText();assert.equal(summary,'2000 findings · 500 flows · 8 rules · 4000 evaluations');return {code:'COMPLETE',summary,latency_ms};}const code=observed.split(':')[0];assert.ok(scenario.overload.allowed_dense_errors.includes(code));assert.equal(await result(page).count(),0);return {code,latency_ms,partial_report:false};});
 await draft(page).fill(text);
 const saturation=await measure('single_flight_saturation',async()=>{
  await page.evaluate(()=>{const Native=window.Worker;globalThis.__c28WorkerCount=0;globalThis.__c28Native=Native;window.Worker=class extends Native{constructor(url,opts){super(url,opts);if(opts?.name?.startsWith('riskweft-evaluation'))globalThis.__c28WorkerCount++;}};});
  try{const observation=await complete(page,()=>startButton(page).evaluate(button=>{button.click();button.click();button.click();}));same(observation);const created=await page.evaluate(()=>globalThis.__c28WorkerCount);assert.equal(created,2);return {attempted_starts:3,worker_instances:created,accepted_jobs:1,latency_ms:observation.latency_ms};}finally{await page.evaluate(()=>{window.Worker=globalThis.__c28Native;delete globalThis.__c28Native;delete globalThis.__c28WorkerCount;});}
 });
 const cancellation=await measure('real_worker_cancellation',async()=>{
  const begin=performance.now();
  await startButton(page).evaluate(async button=>{button.click();await new Promise(resolve=>requestAnimationFrame(resolve));const cancel=[...button.parentElement.querySelectorAll('button')].find(b=>b.textContent==='Cancel evaluation');if(!cancel||cancel.disabled)throw Error('No active evaluation to cancel');cancel.click();});
  await waitText(page,'evaluation-status','CANCELLED');assert.equal(await result(page).count(),0);return {code:'CANCELLED',latency_ms:round(performance.now()-begin),partial_report:false};
 });
 const timeout=await measure('nonresponsive_worker_deadline',async()=>{
  await page.evaluate(()=>{const Native=window.Worker;globalThis.__c28Native=Native;window.Worker=class extends Native{constructor(url,opts){super(url,opts);if(opts?.name==='riskweft-evaluation')this.postMessage=()=>{};}};});
  try{return await rejected(page,'DEADLINE_EXCEEDED');}finally{await page.evaluate(()=>{window.Worker=globalThis.__c28Native;delete globalThis.__c28Native;});}
 });
 same(await measure('retry_after_interruptions',()=>complete(page)));assert.deepEqual(await snapshot(page),baseline);
 const quota=await page.evaluate(()=>navigator.storage.estimate());
 await measure('close_browser',async()=>{await context.close();context=null;});
 const storedDisk=disk(profile);
 const recovered=await measure('fresh_browser_process_recovery',async()=>{
  const next=await open(origin);await local(next).getByRole('button',{name:'Enable local demo storage'}).click();await waitText(next,'storage-generation','1');assert.deepEqual(await snapshot(next),baseline);assert.equal(await element(next,'accepted-semantic-hash').innerText(),accepted);assert.equal(await compile(next),digest);
  const recoveredModel=JSON.parse(await draft(next).inputValue());assert.equal(recoveredModel.revision_id,model.revision_id);assert.equal(recoveredModel.flows.length,model.flows.length);const observed=await complete(next);same(observed);return {accepted_generation:1,semantic_digest:accepted,evaluation_digest:observed.evaluation,provenance_digest:observed.provenance,storage_unchanged:true,latency_ms:observed.latency_ms};
 });
 await context.close();context=null;sample();clearInterval(timer);timer=null;const last=counters();
 if(qualified){assert.ok(last.memory_peak_bytes<=scenario.hardware.memory_bytes,'Cgroup memory ceiling exceeded');assert.equal(last.events.oom-first.events.oom,0,'OOM event');assert.equal(last.events.oom_kill-first.events.oom_kill,0,'OOM kill');assert.ok(sampleCount>0&&maxRss>0&&last.cpu_usage_usec>first.cpu_usage_usec,'No resource measurements');}
 assert.equal(git('status','--porcelain','--untracked-files=normal'),'');assert.equal(git('rev-parse','HEAD'),source.commit);
 console.log(JSON.stringify({scope:'C28 measured local workload',passed:true,target_qualified:qualified,source,fixture_license:'Apache-2.0',fixture_sha256:fixtureHashes(),toolchain:{node:process.version,chromium:pinned.browserVersion,chromium_revision:pinned.revision},hardware:{platform:platform(),kernel:release(),arch:arch(),host_parallelism:availableParallelism(),host_ram_bytes:totalmem(),cgroup:group,free_disk_before_bytes:freeBefore,free_disk_after_bytes:free()},measurement:{cpu_usage_usec:first&&last?last.cpu_usage_usec-first.cpu_usage_usec:null,memory_peak_bytes:last?.memory_peak_bytes??null,sampled_sum_rss_peak_bytes:qualified?maxRss:null,sampled_processes_max:qualified?maxProcesses:null,sample_count:sampleCount,oom_events:first&&last?last.events.oom-first.events.oom:null,oom_kills:first&&last?last.events.oom_kill-first.events.oom_kill:null,throttled_usec:first&&last?last.throttled_usec-first.throttled_usec:null,profile_disk:storedDisk,web_build_disk:disk('dist/web'),storage_estimate:quota},workload:{...scenario.target,input_bytes:Buffer.byteLength(text),input_sha256:hash(text),rule_digest:digest,semantic_digest:reference.semantic,evaluation_digest:reference.evaluation,provenance_digest:reference.provenance},latency:summarize(samples),overload,dense,saturation,cancellation,timeout,recovered,phases,limitations:['CPU quota and memory cgroup are actual enforced limits, not exclusive physical hardware; profile and build disk sizes are file bytes, free disk is capacity not quota.','RSS is sampled sum across processes, may double-count shared pages; cgroup memory peak includes cache.','Ten wall-clock UI samples include automation overhead; not statistical guarantee or exhaustive worst-case.','Chromium/Linux only; dense risk workload may be rejected within existing limits.'],core_ready:false}));
}catch(error){console.error('C28 BENCHMARK FAILED:',error);process.exitCode=1;}
finally{if(timer)clearInterval(timer);if(context)await context.close();server.closeAllConnections();await new Promise(resolve=>server.close(()=>resolve()));rmSync(profile,{recursive:true,force:true});}

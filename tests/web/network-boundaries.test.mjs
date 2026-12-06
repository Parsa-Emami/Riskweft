import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {request} from 'node:http';
import {spawnSync} from 'node:child_process';
import {once} from 'node:events';
import {createHash} from 'node:crypto';
import {createWebServer} from '../../scripts/serve-web.mjs';
const root='tests/fixtures/riskweft/C32/';
const positive=JSON.parse(await readFile(root+'positive.json','utf8')),negative=JSON.parse(await readFile(root+'negative.json','utf8'));
const config={projectId:'riskweft',apiBasePath:'/api',engineEnabled:false,maxPreviewBytes:1048576};
async function fixture(t){
 const dir=await mkdtemp(join(tmpdir(),'riskweft-c32-'));await mkdir(join(dir,'assets'));
 await writeFile(join(dir,'index.html'),'<h1>synthetic</h1>');await writeFile(join(dir,'assets/app-123.js'),'export const test=1');await writeFile(join(dir,'assets/secret.js'),'PRIVATE_C32_SENTINEL');await writeFile(join(dir,'private.txt'),'PRIVATE_C32_SENTINEL');
 let server;const stop=async()=>{if(server){server.closeAllConnections();await new Promise(resolve=>server.close(resolve));server=undefined;}};
 const start=async(port=0,host='127.0.0.1')=>{server=createWebServer({root:dir,config,projectId:'riskweft'});server.listen(port,host);await once(server,'listening');return server.address().port;};
 t.after(async()=>{await stop();await rm(dir,{recursive:true,force:true});});
 return {dir,start,stop};
}
// The restart probe deliberately creates a new TCP connection, not a pooled
// keep-alive socket belonging to the stopped listener. No retry masks a failure.
function raw(port,path,headers={},method='GET'){
 return new Promise((resolve,reject)=>{const req=request({hostname:'127.0.0.1',port,path,headers,method,timeout:4000,agent:false},res=>{let body='';res.setEncoding('utf8');res.on('data',v=>body+=v);res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,body}));});req.on('error',reject);req.on('timeout',()=>req.destroy(Error('HTTP deadline')));req.end();});
}
test('C32 exact loopback authority, no spoofed proxy admission and canonical static routes',async t=>{
 const f=await fixture(t),port=await f.start();
 assert.equal(positive.provenance.license,'Apache-2.0');assert.equal(negative.provenance.license,'Apache-2.0');
 for(const host of positive.allowed_hosts)assert.equal((await raw(port,'/healthz',{Host:host+':'+port})).status,200);
 for(const host of [...negative.hosts,'localhost:'+(port===65535?65534:port+1)])assert.equal((await raw(port,'/healthz',{Host:host,'X-Forwarded-Host':'localhost:'+port})).status,403,host);
 for(const [path,status] of Object.entries(positive.routes))assert.equal((await raw(port,path)).status,status,path);
 for(const path of negative.paths){const r=await raw(port,path);assert.ok(r.status>=400,path);assert.doesNotMatch(r.body,/PRIVATE_C32_SENTINEL/);}
 for(const origin of negative.origins)assert.equal((await raw(port,'/index.html',{Origin:origin})).status,403,origin);
 assert.equal((await raw(port,'/index.html',{Origin:'http://127.0.0.1:'+port,'Sec-Fetch-Site':'same-origin'})).status,200);
 for(const site of ['same-site','cross-site'])assert.equal((await raw(port,'/assets/app-123.js',{'Sec-Fetch-Site':site,'Sec-Fetch-Mode':'no-cors','Sec-Fetch-Dest':'script'})).status,403);
 assert.equal((await raw(port,'/',{'Sec-Fetch-Site':'cross-site','Sec-Fetch-Mode':'navigate','Sec-Fetch-Dest':'document'})).status,200);
 const api=await raw(port,'/api/v1/revisions',{'Authorization':'Bearer synthetic','X-Forwarded-User':'admin','X-Role':'workspace_admin','X-Forwarded-Proto':'https'});
 assert.equal(api.status,503);assert.equal((await raw(port,'/api/v1/revisions',{},'POST')).status,405);
 assert.equal(api.headers['access-control-allow-origin'],undefined);
});
test('C32 cache/credential/query boundaries and restart with explicit missing assets',async t=>{
 const f=await fixture(t),port=await f.start(),asset='/assets/app-123.js';
 const check=async()=>{
  const r=await raw(port,asset);assert.equal(r.status,200);assert.equal(r.headers['cache-control'],positive.cache.immutable);
  assert.equal(r.headers['cross-origin-resource-policy'],'same-origin');assert.match(r.headers['content-security-policy'],/connect-src 'self'/);
  for(const [path,headers] of [[asset+'?synthetic=1',{}],[asset,{Authorization:'Bearer synthetic'}],[asset,{Cookie:'synthetic=1'}],[asset,{Range:'bytes=0-2'}],[asset,{'Proxy-Authorization':'Basic synthetic'}],['/',{}],['/runtime-config.json',{}],['/sw.js',{}],['/api',{}]])assert.equal((await raw(port,path,headers)).headers['cache-control'],positive.cache.mutable,path);
  assert.equal((await raw(port,asset,{},'HEAD')).body,'');
 };
 await check();await f.stop();await f.start(port);await check();
 assert.equal((await raw(port,'/healthz')).status,200);
 await rm(join(f.dir,'index.html'));assert.equal((await raw(port,'/readyz')).status,503);assert.equal((await raw(port,'/healthz')).status,200);
 console.log(JSON.stringify({scope:'C32 real network boundaries',passed:true,fixture_sha256:Object.fromEntries(await Promise.all(['positive.json','negative.json','README.md'].map(async n=>[root+n,createHash('sha256').update(await readFile(root+n)).digest('hex')]))),restart:true,cache_policy:true,provider_absent_explicit:true}));
});
test('C32 actual wildcard listener is denied; CLI refuses missing or unsafe launch prerequisites',async t=>{
 const f=await fixture(t),port=await f.start(0,'0.0.0.0');assert.equal((await raw(port,'/healthz')).status,403);await f.stop();
 const launch=args=>spawnSync(process.execPath,['scripts/serve-web.mjs',...args],{encoding:'utf8',timeout:5000});
 for(const args of [['--host','0.0.0.0'],['--host','::'],['--root',join(f.dir,'missing')],['--config',join(f.dir,'missing.json')],['--port','0']]){
  const r=launch(args);assert.equal(r.status,1,JSON.stringify(args));assert.match(r.stderr,/WEB_UNAVAILABLE/);assert.doesNotMatch(r.stdout,/engineRuntime/);
 }
 const invalid=join(f.dir,'invalid.json');await writeFile(invalid,JSON.stringify({...config,engineEnabled:true}));
 const r=launch(['--root',f.dir,'--config',invalid]);assert.equal(r.status,1);assert.match(r.stderr,/WEB_UNAVAILABLE/);
 const occupied=await f.start();const blocked=launch(['--root',f.dir,'--port',String(occupied)]);assert.equal(blocked.status,1);assert.match(blocked.stderr,/EADDRINUSE/);
});

test('C35 serves base64url Vite hashes without weakening C32 boundaries',async t=>{
 const f=await fixture(t);
 const assets=['index-CHDry-mR.js','worker-ab_cd-e.js','style-ab-cd--.css'];
 for(const name of assets)await writeFile(join(f.dir,'assets',name),'synthetic asset '+name);
 await writeFile(join(f.dir,'assets','private-a-b.txt'),'PRIVATE_C32_SENTINEL');
 const port=await f.start();
 for(const name of assets){
  const path='/assets/'+name,r=await raw(port,path);
  assert.equal(r.status,200,path);
  assert.equal(r.body,'synthetic asset '+name);
  assert.match(r.headers['content-type'],name.endsWith('.css')?/^text\/css/:/^text\/javascript/);
  assert.equal(r.headers['cache-control'],positive.cache.immutable);
  assert.equal((await raw(port,path+'?x=1')).headers['cache-control'],positive.cache.mutable);
  assert.equal((await raw(port,path,{'Sec-Fetch-Site':'cross-site','Sec-Fetch-Mode':'no-cors','Sec-Fetch-Dest':'script'})).status,403);
 }
 for(const path of ['/assets/private-a-b.txt','/assets/secret.js','/assets/%2e%2e/private.txt','/assets/missing-ab-cd.js']){
  const r=await raw(port,path);assert.ok(r.status>=400,path);assert.doesNotMatch(r.body,/PRIVATE_C32_SENTINEL/);
 }
});

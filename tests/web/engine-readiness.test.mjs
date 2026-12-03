import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,rm,symlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {createWebServer} from '../../scripts/serve-web.mjs';
import {readFileSync} from 'node:fs';
const fixture=JSON.parse(readFileSync(new URL('../fixtures/riskweft/C29/negative.json',import.meta.url),'utf8'));
async function launch(t){
 const dir=await mkdtemp(join(tmpdir(),'riskweft-c29-')),root=join(dir,'web');await mkdir(root);
 const config={projectId:'riskweft',apiBasePath:'/api',engineEnabled:false,maxPreviewBytes:1048576};
 const server=createWebServer({root,config,projectId:'riskweft'});server.listen(0,'127.0.0.1');await once(server,'listening');
 t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));await rm(dir,{recursive:true,force:true});});
 return {dir,root,base:'http://127.0.0.1:'+server.address().port};
}
test('C29 web liveness is not readiness or browser authority; missing and aliased index fail closed',async t=>{
 const {dir,root,base}=await launch(t);assert.equal((await fetch(base+'/healthz')).status,200);assert.equal((await fetch(base+'/readyz')).status,503);
 let response=await fetch(base+'/diagnosticsz');assert.equal(response.status,503);let body=await response.json();assert.equal(body.web,'WEB_UNAVAILABLE');assert.equal(body.engine,'browser-not-observed');assert.equal(body.storage,'browser-not-observed');
 await mkdir(join(root,'index.html'));assert.equal((await fetch(base+'/readyz')).status,503);await rm(join(root,'index.html'),{recursive:true});await writeFile(join(dir,'outside.html'),'synthetic');await symlink(join(dir,'outside.html'),join(root,'index.html'));assert.equal((await fetch(base+'/readyz')).status,503);await rm(join(root,'index.html'));await writeFile(join(root,'index.html'),'<!doctype html><title>synthetic</title>');
 assert.deepEqual(await (await fetch(base+'/readyz')).json(),{status:'ready',scope:'web-shell',engineReady:false});response=await fetch(base+'/diagnosticsz');assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'no-store');body=await response.json();assert.equal(body.web,'WEB_READY');assert.equal(body.engine,'browser-not-observed');assert.equal(body.storage,'browser-not-observed');assert.equal(body.server_engine_enabled,false);assert.equal(body.private_identity_enabled,false);assert.equal(body.core_ready,false);
});
test('C29 HTTP diagnostic log is bounded and never includes credential query header body or path sentinels',async t=>{
 const {root,base}=await launch(t);await writeFile(join(root,'index.html'),'synthetic');const [credential,token,model]=fixture.sentinels;
 for(let i=0;i<40;i++){const r=await fetch(base+'/api/'+model+'?token='+token,{headers:{Authorization:'Bearer '+credential}});assert.equal(r.status,503);}
 const write=await fetch(base+'/diagnosticsz',{method:'POST',body:model,headers:{Authorization:credential}});assert.equal(write.status,405);
 const response=await fetch(base+'/diagnosticsz?secret='+token,{headers:{Authorization:credential}}),text=await response.text(),body=JSON.parse(text);
 assert.equal(body.events.length,32);assert.ok(body.events.every(x=>['HTTP_REJECTED','HTTP_UNAVAILABLE','HTTP_OK'].includes(x)));for(const sentinel of fixture.sentinels)assert.ok(!text.includes(sentinel));assert.ok(Buffer.byteLength(text)<2048);assert.equal(await (await fetch(base+'/diagnosticsz',{method:'HEAD'})).text(),'');
});

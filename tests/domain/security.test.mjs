import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,symlink,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {request} from 'node:http';
import {once} from 'node:events';
import {createWebServer} from '../../scripts/serve-web.mjs';
test('real HTTP service refuses forged hosts, private asset aliases, arbitrary types and writes',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'riskweft-c27-http-'));await mkdir(join(dir,'assets'));await writeFile(join(dir,'index.html'),'<h1>synthetic shell</h1>');await writeFile(join(dir,'private.txt'),'PRIVATE_C27_SENTINEL');await writeFile(join(dir,'assets','app-123.js'),'export const ok=true;');await writeFile(join(dir,'assets','secret.txt'),'PRIVATE_C27_SENTINEL');await symlink(join(dir,'private.txt'),join(dir,'assets','alias.js'));await mkdir(join(dir,'assets','nested'));await writeFile(join(dir,'assets','nested','hidden.js'),'PRIVATE_C27_SENTINEL');
 const server=createWebServer({root:dir,config:{projectId:'riskweft',apiBasePath:'/api',engineEnabled:false,maxPreviewBytes:1048576},projectId:'riskweft'});server.listen(0,'127.0.0.1');await once(server,'listening');
 t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));await rm(dir,{recursive:true,force:true});});
 const port=server.address().port;
 const fetchRaw=(path,method='GET',headers={})=>new Promise((resolve,reject)=>{const req=request({hostname:'127.0.0.1',port,path,method,headers},res=>{let body='';res.setEncoding('utf8');res.on('data',x=>body+=x);res.on('end',()=>resolve({status:res.statusCode,body,headers:res.headers}));});req.on('error',reject);req.end();});
 assert.equal((await fetchRaw('/healthz','GET',{Host:'untrusted.invalid','X-Forwarded-Host':'localhost'})).status,403);
 for(const path of ['/assets/alias.js','/assets/secret.txt','/assets/nested/hidden.js','/assets/%2e%2e/private.txt','/tests/fixtures/riskweft/C27/harness.html']){const r=await fetchRaw(path);assert.ok(r.status>=400,path);assert.doesNotMatch(r.body,/PRIVATE_C27_SENTINEL/);}
 const a=await fetchRaw('/api/v1/revisions/synthetic','GET',{'Authorization':'Bearer synthetic','X-Forwarded-User':'admin','X-Role':'workspace_admin'});assert.equal(a.status,503);
 assert.equal((await fetchRaw('/api/v1/projects/synthetic/revisions','POST',{'Authorization':'Bearer synthetic'})).status,405);
 const app=await fetchRaw('/assets/app-123.js');assert.equal(app.status,200);assert.match(app.headers['content-security-policy'],/default-src 'none'/);assert.equal(app.headers['x-content-type-options'],'nosniff');
 assert.equal((await fetchRaw('/runtime-config.json')).headers['cache-control'],'no-store');
});

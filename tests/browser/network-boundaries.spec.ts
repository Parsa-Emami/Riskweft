import {test,expect} from '@playwright/test';
import {readFileSync} from 'node:fs';
import {createWebServer} from '../../scripts/serve-web.mjs';
import {install,enableStorage,save,snapshot,fixture,status} from '../../apps/web/tests/offline.spec';
const config=JSON.parse(readFileSync('ops/web/runtime-config.json','utf8')),projectId=JSON.parse(readFileSync('ops/web/brand.json','utf8')).slug;
async function launch(port=0){
 const server=createWebServer({root:'dist/web',config,projectId});
 await new Promise<void>((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',resolve);});
 const address=server.address();if(!address||typeof address==='string')throw Error('Missing loopback address');
 return {server,port:address.port,origin:'http://127.0.0.1:'+address.port};
}
const close=async(s:Awaited<ReturnType<typeof launch>>)=>{s.server.closeAllConnections();await new Promise<void>(resolve=>s.server.close(()=>resolve()));};
test('C32 real isolated origins, native cache/storage and restart preserve local authority',async({context})=>{
 test.setTimeout(90000);
 let a=await launch();const b=await launch();
 try{
  const first=await context.newPage();await first.goto(a.origin);await install(first);await enableStorage(first);await save(first,fixture.first,1);const accepted=await snapshot(first);
  const other=await context.newPage();await other.goto(b.origin);await enableStorage(other);await expect(other.getByTestId('storage-generation')).toHaveText('0');
  expect(await snapshot(other)).toEqual({keys:[],values:[]});
  expect(await other.evaluate(()=>caches.keys())).toEqual([]);
  // Same host but different port is a different origin. A cross-origin
  // request cannot use the existing service-worker cache or local authority.
  const request=await first.request.get(b.origin+'/index.html',{headers:{Origin:a.origin,'Sec-Fetch-Site':'same-site','Sec-Fetch-Mode':'cors'}});
  expect(request.status()).toBe(403);expect(request.headers()['access-control-allow-origin']).toBeUndefined();
  const cached=await first.evaluate(async()=>{const n=(await caches.keys()).find(x=>x.startsWith('riskweft-shell-v1-'))!;const c=await caches.open(n);return (await c.keys()).map(x=>x.url).sort();});
  const response=await first.evaluate(async()=>({query:(await fetch('/index.html?c32=synthetic')).status,api:(await fetch('/api/private?c32=synthetic')).status}));
  expect(response).toEqual({query:200,api:503});
  expect(await first.evaluate(async()=>{const n=(await caches.keys()).find(x=>x.startsWith('riskweft-shell-v1-'))!;return (await (await caches.open(n)).keys()).map(x=>x.url).sort();})).toEqual(cached);
  await close(a);a=await launch(a.port);
  await first.reload();await enableStorage(first);expect(await snapshot(first)).toEqual(accepted);
  await context.setOffline(true);await first.reload();await expect(status(first)).toContainText('Offline shell ready');await enableStorage(first);expect(await snapshot(first)).toEqual(accepted);
  expect(await first.evaluate(()=>fetch('/index.html?c32=offline').then(()=>false,()=>true))).toBe(true);
  await context.setOffline(false);
  await other.reload();await enableStorage(other);await expect(other.getByTestId('storage-generation')).toHaveText('0');
  expect(await snapshot(other)).toEqual({keys:[],values:[]});
  console.log(JSON.stringify({scope:'C32 native origin/cache/storage restart',passed:true,distinct_origins:true,accepted_history_preserved:true,offline_query_rejected:true,server_engine_disabled:true}));
 }finally{await context.setOffline(false);await close(a);await close(b);}
});

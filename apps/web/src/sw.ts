/// <reference lib="webworker" />
export {};
type ShellSpec={version:string;assets:Record<string,string>;projectId:string};
declare const SHELL:ShellSpec;
const sw=globalThis as unknown as ServiceWorkerGlobalScope;
const prefix='riskweft-shell-v1-',name=prefix+SHELL.version;
const allowed=new Set([...Object.keys(SHELL.assets),'/runtime-config.json']);
const key=(path:string)=>new URL(path,sw.location.origin).href;
async function sha(response:Response){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await response.arrayBuffer())),b=>b.toString(16).padStart(2,'0')).join('');}
async function check(path:string,response:Response){
 if(!response.ok||response.redirected||response.type==='opaque')throw Error('Shell response unavailable');
 if(path==='/runtime-config.json'){
  const value=await response.clone().json();
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).sort().join(',')!=='apiBasePath,engineEnabled,maxPreviewBytes,projectId'||value.projectId!==SHELL.projectId||value.apiBasePath!=='/api'||value.engineEnabled!==false||!Number.isSafeInteger(value.maxPreviewBytes)||value.maxPreviewBytes<1||value.maxPreviewBytes>1048576)throw Error('Invalid public configuration');
 }else if(await sha(response.clone())!==SHELL.assets[path])throw Error('Shell asset integrity mismatch');
 return response;
}
sw.addEventListener('install',event=>{event.waitUntil((async()=>{
 const cache=await caches.open(name);
 try{for(const path of allowed){const response=await fetch(key(path),{cache:'no-store',credentials:'omit',redirect:'error'});await check(path,response);await cache.put(key(path),response);}
 }catch(error){await caches.delete(name);throw error;}
})());});
sw.addEventListener('activate',event=>{event.waitUntil((async()=>{
 // Default lifecycle waits for older controlled tabs to close. Never clear other caches or IndexedDB.
 for(const cache of await caches.keys())if(cache.startsWith(prefix)&&cache!==name)await caches.delete(cache);
 await sw.clients.claim();
})());});
async function inventory(repair:boolean){
 const cache=await caches.open(name);
 for(const path of allowed){
  try{const response=await cache.match(key(path));if(!response)throw Error('Missing');await check(path,response);continue;}catch{}
  if(!repair)return false;
  try{const response=await fetch(key(path),{cache:'no-store',credentials:'omit',redirect:'error'});await check(path,response);await cache.put(key(path),response);}catch{return false;}
 }
 return true;
}
sw.addEventListener('message',event=>{
 if(!['RISKWEFT_SHELL_STATUS','RISKWEFT_SHELL_REPAIR'].includes(event.data)||!event.ports[0])return;
 event.waitUntil((async()=>{let ready=false;try{ready=await inventory(event.data==='RISKWEFT_SHELL_REPAIR');}catch{}event.ports[0].postMessage({version:SHELL.version,kind:'riskweft-shell',ready});})());
});
sw.addEventListener('fetch',event=>{
 const request=event.request,url=new URL(request.url);
 if(request.method!=='GET'||url.origin!==sw.location.origin||url.search||request.headers.has('range')||request.headers.has('authorization')||request.headers.has('proxy-authorization')||request.headers.has('cookie'))return;
 const path=url.pathname==='/'?'/index.html':url.pathname;
 if(!allowed.has(path)||request.mode==='navigate'&&path!=='/index.html')return;
 event.respondWith((async()=>{
  const cache=await caches.open(name);
  try{const cached=await cache.match(key(path));if(cached)return await check(path,cached);}catch{}
  // Never mix a newly deployed asset with an older app version.
  try{const response=await fetch(key(path),{cache:'no-store',credentials:'omit',redirect:'error'});await check(path,response);await cache.put(key(path),response.clone());return response;}
  catch{return new Response(path==='/index.html'?'RiskWeft offline shell unavailable. Reconnect and reload to repair the installed application.':'Offline shell asset unavailable; reconnect to repair.',{status:503,headers:{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'}});}
 })());
});

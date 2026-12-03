import {test,expect} from '@playwright/test';
import {readFileSync} from 'node:fs';
import {cp,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {createWebServer} from '../../scripts/serve-web.mjs';
import {buildOfflineShell} from '../../scripts/build-offline-shell.mjs';
import {fixture,panel,status,local,draft,install,enableStorage,save,snapshot} from '../../apps/web/tests/offline.spec';
test('installed shell reloads offline, evaluates and commits a new revision, survives fresh tab',async({page,context})=>{
 test.setTimeout(60000);await page.goto('/');await install(page);await enableStorage(page);await save(page,fixture.first,1);const before=await snapshot(page);
 await context.setOffline(true);await page.reload();await expect(status(page)).toContainText('Offline shell ready');await enableStorage(page);expect(await snapshot(page)).toEqual(before);await save(page,fixture.second,2);
 const rules=page.getByRole('region',{name:'Declarative rule packs'});await rules.getByRole('button',{name:'Load bundled STRIDE pack'}).click();await rules.getByRole('button',{name:'Compile rule pack'}).click();await expect(page.getByTestId('rule-status')).toContainText('Compiled 8 rules');await rules.getByRole('button',{name:'Attach compiled digest'}).click();await page.getByRole('button',{name:'Evaluate architecture'}).click();await expect(page.getByTestId('evaluation-status')).toContainText('Evaluation complete');
 const after=await snapshot(page);await page.close();const next=await context.newPage();await next.goto('/');await enableStorage(next);expect(await snapshot(next)).toEqual(after);expect(JSON.parse(await draft(next).inputValue()).revision_id).toBe(fixture.second.revision_id);
});
test('cache inventory permits only pinned shell and public config; API and query URLs never cached',async({page,context})=>{
 await page.goto('/');await install(page);const result=await page.evaluate(async()=>{const names=await caches.keys(),name=names.find(n=>n.startsWith('riskweft-shell-v1-'))!,cache=await caches.open(name),before=(await cache.keys()).map(x=>new URL(x.url).pathname).sort();const api=await fetch('/api/private?token=synthetic').then(r=>r.status);await fetch('/index.html?sentinel=synthetic');return {names,before,after:(await cache.keys()).map(x=>new URL(x.url).pathname).sort(),api};});expect(result.names.filter(n=>n.startsWith('riskweft-shell-v1-'))).toHaveLength(1);expect(result.before).toEqual(result.after);expect(result.before).toContain('/runtime-config.json');expect(result.before).toContain('/index.html');expect(result.before.every(x=>['/runtime-config.json','/index.html','/icon.svg','/manifest.webmanifest','/icon-192.png','/icon-512.png'].includes(x)||/^\/assets\/[\w.-]+\.(js|css)$/.test(x))).toBe(true);expect(result.api).toBe(503);await context.setOffline(true);expect(await page.evaluate(()=>fetch('/api/private').then(()=>false,()=>true))).toBe(true);
});
test('corrupt cached asset refuses offline response and recovers verified bytes when online',async({page,context})=>{
 await page.goto('/');await install(page);const path=await page.evaluate(async()=>{const n=(await caches.keys()).find(x=>x.startsWith('riskweft-shell-v1-'))!,c=await caches.open(n),r=(await c.keys()).find(x=>x.url.endsWith('.js'))!;await c.put(r,new Response('CORRUPT',{headers:{'Content-Type':'text/javascript'}}));return new URL(r.url).pathname;});
 await context.setOffline(true);expect(await page.evaluate(p=>fetch(p).then(r=>r.status),path)).toBe(503);await context.setOffline(false);expect(await page.evaluate(p=>fetch(p).then(r=>r.status),path)).toBe(200);await context.setOffline(true);expect(await page.evaluate(p=>fetch(p).then(r=>r.status),path)).toBe(200);
});
test('unavailable service worker gives explicit failure and leaves stored bytes intact',async({page})=>{
 await page.goto('/');await enableStorage(page);await save(page,fixture.first,1);const before=await snapshot(page);await page.evaluate(()=>Object.defineProperty(navigator,'serviceWorker',{configurable:true,value:undefined}));await panel(page).getByRole('button',{name:'Enable offline shell'}).click();await expect(status(page)).toContainText('OFFLINE_UNAVAILABLE');expect(await snapshot(page)).toEqual(before);
});
test('real version upgrade waits for active tabs, preserves IndexedDB and unrelated caches; bad update retains old version',async({context})=>{
 test.setTimeout(90000);const dir=await mkdtemp(join(tmpdir(),'riskweft-c25-'));await cp('dist/web',dir,{recursive:true});const config=JSON.parse(readFileSync('ops/web/runtime-config.json','utf8')),projectId=JSON.parse(readFileSync('ops/web/brand.json','utf8')).slug;
 const server=createWebServer({root:dir,config,projectId});await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));const address=server.address();if(!address||typeof address==='string')throw Error('server unavailable');const origin='http://127.0.0.1:'+address.port;
 try{
  const p=await context.newPage();await p.goto(origin);await install(p);await enableStorage(p);await save(p,fixture.first,1);const before=await snapshot(p);
  const old=await p.evaluate(async()=>{await caches.open('unrelated-cache');return (await caches.keys()).find(x=>x.startsWith('riskweft-shell-v1-'))!;});
  const source=await readFile('apps/web/src/sw.ts','utf8');const html=await readFile(join(dir,'index.html'),'utf8');
  await writeFile(join(dir,'index.html'),html+'<!-- synthetic upgrade -->');const next=await buildOfflineShell(dir,source+'\n// synthetic upgrade\n');await p.evaluate(async()=>{const r=await navigator.serviceWorker.getRegistration('/');await r!.update();});await expect.poll(()=>p.evaluate(async()=>!!(await navigator.serviceWorker.getRegistration('/'))?.waiting),{timeout:25000}).toBe(true);expect(await p.evaluate(async()=>await caches.keys())).toContain(old);expect(await snapshot(p)).toEqual(before);
  await p.close();const q=await context.newPage();await q.goto(origin);await expect.poll(()=>q.evaluate(async()=>{const names=await caches.keys();return names.filter(x=>x.startsWith('riskweft-shell-v1-'));}),{timeout:25000}).toEqual(['riskweft-shell-v1-'+next.version]);await expect(status(q)).toContainText('Offline shell ready');await enableStorage(q);expect(await snapshot(q)).toEqual(before);expect(await q.evaluate(()=>caches.keys())).toContain('unrelated-cache');
  const bad=await buildOfflineShell(dir,source+'\n// synthetic failed upgrade\n');await writeFile(join(dir,'index.html'),'corrupted after pinning');await q.evaluate(async()=>{const r=await navigator.serviceWorker.getRegistration('/');await r!.update();});await expect.poll(()=>q.evaluate(async()=>{const r=await navigator.serviceWorker.getRegistration('/');return !r?.installing&&!r?.waiting;}),{timeout:25000}).toBe(true);expect(await q.evaluate(()=>caches.keys())).not.toContain('riskweft-shell-v1-'+bad.version);await context.setOffline(true);await q.reload();await enableStorage(q);expect(await snapshot(q)).toEqual(before);
  console.log(JSON.stringify({scope:'C25 offline upgrade',versions:[old,'riskweft-shell-v1-'+next.version],failed_update_rejected:true,fixture_sha256:Object.fromEntries(['positive.json','negative.json','README.md'].map(n=>[n,createHash('sha256').update(readFileSync('tests/fixtures/riskweft/C25/'+n)).digest('hex')]))}));
 }finally{await context.setOffline(false);await new Promise<void>(resolve=>{server.close(()=>resolve());server.closeAllConnections();});await rm(dir,{recursive:true,force:true});}
});

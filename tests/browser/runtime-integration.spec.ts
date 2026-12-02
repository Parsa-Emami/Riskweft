import {test,expect,type Page} from '@playwright/test';
import {readFileSync} from 'node:fs';
const fixture=JSON.parse(readFileSync('tests/fixtures/riskweft/C06/positive.json','utf8'));
const negative=JSON.parse(readFileSync('tests/fixtures/riskweft/C06/negative.json','utf8'));
const code=(id:string)=>negative.cases.find((c:{id:string})=>c.id===id).code;
const storage=(p:Page)=>p.getByRole('region',{name:'Local storage'});
const input=(p:Page)=>p.getByLabel('Bootstrap architecture revision JSON');
const button=(p:Page,name:string)=>storage(p).getByRole('button',{name});
async function enable(p:Page){await button(p,'Enable local demo storage').click();await expect(button(p,'Commit revision locally')).toBeEnabled();}
async function inspect(p:Page,revision:unknown){
  await input(p).fill(JSON.stringify(revision));
  await p.getByRole('button',{name:'Inspect revision'}).click();
  await expect(p.getByTestId('topology-result')).toBeVisible();
}
async function save(p:Page,revision:unknown){await input(p).fill(JSON.stringify(revision));await button(p,'Commit revision locally').click();}
async function generation(p:Page,n:number){await expect(p.getByTestId('storage-generation')).toHaveText(String(n));}
async function reject(p:Page,id:string){await expect(p.getByTestId('storage-status')).toContainText(code(id));}
async function accepted(p:Page){
  return p.evaluate(()=>new Promise<{head:{text:string;generation:number;digest:string};ledger:unknown[]}>((resolve,reject)=>{
    const open=indexedDB.open('riskweft-local-c05',1);
    open.onerror=()=>reject(open.error);
    open.onsuccess=()=>{
      const db=open.result,tx=db.transaction('workspace','readonly'),store=tx.objectStore('workspace');
      const head=store.get(['local-demo','project-c03','head']),ledger=store.get(['local-demo','project-c03','ledger']);
      tx.oncomplete=()=>{db.close();resolve({head:head.result,ledger:ledger.result});};
      tx.onabort=()=>{db.close();reject(tx.error);};
    };
  }));
}
test('real Worker projection and accepted IndexedDB head remain correlated through restart and layout edits',async({page,context})=>{
  const uploads:string[]=[];context.on('request',r=>{if(r.method()!=='GET')uploads.push(r.url());});
  await page.goto('/');await expect(page.getByTestId('engine-state')).toContainText('ready:');await enable(page);
  await inspect(page,fixture.first);const original=await page.getByTestId('topology-result').innerText();
  await inspect(page,{...fixture.first,layout:{api:{x:900,y:800}}});await expect.poll(()=>page.getByTestId('topology-result').innerText()).toBe(original);
  await save(page,fixture.first);await generation(page,1);
  await inspect(page,fixture.second);await expect(page.getByTestId('topology-result')).toContainText('3 components · 2 flows');
  await save(page,fixture.second);await generation(page,2);
  const before=await accepted(page);expect(before.head.generation).toBe(2);expect(before.ledger).toHaveLength(2);expect(JSON.parse(before.head.text).layout).toBeUndefined();
  await page.close();const restarted=await context.newPage();await restarted.goto('/');await expect(restarted.getByTestId('engine-state')).toContainText('ready:');await enable(restarted);
  await generation(restarted,2);await expect(restarted.getByTestId('topology-result')).toContainText('runtime-next');
  await expect(restarted.getByTestId('topology-result')).toContainText('Crossing flows: request');
  expect(await accepted(restarted)).toEqual(before);expect(uploads).toEqual([]);
});
test('concurrent writers, stale revision, duplicate revision and invalid contract preserve real accepted bytes',async({page,context})=>{
  await page.goto('/');await enable(page);const stale=await context.newPage();await stale.goto('/');await enable(stale);
  await save(page,fixture.first);await generation(page,1);
  const first=await accepted(page);
  await save(stale,fixture.second);await reject(stale,'stale');expect(await accepted(page)).toEqual(first);
  await save(page,fixture.first);await reject(page,'duplicate');expect(await accepted(page)).toEqual(first);
  await save(page,{...fixture.second,schema_version:99});await reject(page,'invalid_revision');expect(await accepted(page)).toEqual(first);
  await button(stale,'Recover accepted revision').click();await generation(stale,1);
  await Promise.all([save(page,fixture.second),save(stale,{...fixture.second,revision_id:'runtime-other'})]);
  await expect.poll(async()=>[(await page.getByTestId('storage-status').innerText()),(await stale.getByTestId('storage-status').innerText())].filter(s=>s.includes('Committed')).length).toBe(1);
  await expect.poll(async()=>[(await page.getByTestId('storage-status').innerText()),(await stale.getByTestId('storage-status').innerText())].filter(s=>s.includes(code('stale'))).length).toBe(1);
  const head=await accepted(page);expect(head.head.generation).toBe(2);expect(head.ledger).toHaveLength(2);
});
test('interrupted atomic write and expired capability cannot replace accepted bytes',async({page,context})=>{
  await context.addInitScript(()=>{const clock=Date.now;let offset=0;Object.defineProperty(window,'expireRuntimeSession',{value:()=>{offset=901000;}});Date.now=()=>clock()+offset;});
  await page.goto('/');await enable(page);await save(page,fixture.first);await generation(page,1);const first=await accepted(page);
  await page.evaluate(()=>{
    const original=IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put=function(value,key){
      const request=original.call(this,value,key);
      if(Array.isArray(key)&&key.at(-1)==='head'){IDBObjectStore.prototype.put=original;request.addEventListener('success',()=>this.transaction.abort(),{once:true});}
      return request;
    };
  });
  await save(page,fixture.second);await reject(page,'interrupted');expect(await accepted(page)).toEqual(first);
  await page.evaluate(()=>{(window as unknown as {expireRuntimeSession:()=>void}).expireRuntimeSession();});
  await save(page,fixture.second);await reject(page,'expired');expect(await accepted(page)).toEqual(first);
  await page.reload();await enable(page);await generation(page,1);expect(await accepted(page)).toEqual(first);
  await save(page,fixture.second);await generation(page,2);
});

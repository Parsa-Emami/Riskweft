import {test,expect} from '@playwright/test';
import {readFileSync} from 'node:fs';
const fixture=JSON.parse(readFileSync('tests/fixtures/riskweft/C05/positive.json','utf8'));
const panel=(page:import('@playwright/test').Page)=>page.getByRole('region',{name:'Local storage'});
const input=(page:import('@playwright/test').Page)=>page.getByLabel('Bootstrap architecture revision JSON');
async function enable(page:import('@playwright/test').Page){await page.goto('/');await panel(page).getByRole('button',{name:'Enable local demo storage'}).click();await expect(panel(page).getByRole('button',{name:'Commit revision locally'})).toBeEnabled();}
async function save(page:import('@playwright/test').Page,revision:unknown){await input(page).fill(JSON.stringify(revision));await panel(page).getByRole('button',{name:'Commit revision locally'}).click();}
async function recover(page:import('@playwright/test').Page){await panel(page).getByRole('button',{name:'Recover accepted revision'}).click();}
test('actual IndexedDB commit survives reload, layout excluded and stale tab rejected',async({page,context})=>{
  await enable(page);await save(page,fixture.first);await expect(panel(page).getByTestId('storage-generation')).toHaveText('1');
  const other=await context.newPage();await enable(other);await expect(panel(other).getByTestId('storage-generation')).toHaveText('1');
  await save(page,fixture.second);await expect(panel(page).getByTestId('storage-generation')).toHaveText('2');
  await save(other,{...fixture.second,revision_id:'other-revision'});await expect(panel(other).getByTestId('storage-status')).toContainText('STALE_GENERATION');
  await page.reload();await panel(page).getByRole('button',{name:'Enable local demo storage'}).click();
  await expect(panel(page).getByTestId('storage-generation')).toHaveText('2');await recover(page);
  await expect.poll(async()=>JSON.parse(await input(page).inputValue())).toEqual(Object.fromEntries(Object.entries(fixture.second).filter(([k])=>k!=='layout')));
  await panel(page).getByRole('button',{name:'Revoke local session'}).click();await expect(panel(page).getByRole('button',{name:'Commit revision locally'})).toBeDisabled();
});
test('actual transaction abort after staging head preserves accepted state and retry succeeds',async({page})=>{
  await enable(page);await save(page,fixture.first);await expect(panel(page).getByTestId('storage-generation')).toHaveText('1');
  await page.evaluate(()=>{
    const original=IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put=function(value,key){const request=original.call(this,value,key);if(Array.isArray(key)&&key.at(-1)==='head'){IDBObjectStore.prototype.put=original;request.addEventListener('success',()=>{this.transaction.abort();},{once:true});}return request;};
  });
  await save(page,fixture.second);await expect(panel(page).getByTestId('storage-status')).toContainText('INTERRUPTED');
  await expect(panel(page).getByTestId('storage-generation')).toHaveText('1');
  await save(page,fixture.second);await expect(panel(page).getByTestId('storage-generation')).toHaveText('2');
  await page.reload();await panel(page).getByRole('button',{name:'Enable local demo storage'}).click();await expect(panel(page).getByTestId('storage-generation')).toHaveText('2');
});
test('controlled browser quota estimate rejects a new write and preserves the real IndexedDB head',async({page})=>{
  await enable(page);await save(page,fixture.first);await expect(panel(page).getByTestId('storage-generation')).toHaveText('1');
  const actual=await page.evaluate(async()=>{
    const original=navigator.storage.estimate.bind(navigator.storage);
    const estimate=await original();
    Object.defineProperty(navigator.storage,'estimate',{value:async()=>({usage:estimate.usage??0,quota:(estimate.usage??0)+1024}),configurable:true});
    return estimate;
  });
  console.log(JSON.stringify({scope:'C05 quota estimate fault injection',actual_before:actual,free_headroom_bytes:1024}));
  const larger=structuredClone(fixture.second);
  larger.components=Array.from({length:200},(_,i)=>({id:'c'+i,kind:'process',boundary_id:null,name:'x'.repeat(128),owner:'y'.repeat(128)}));
  larger.flows=Array.from({length:500},(_,i)=>({id:'f'+i,source_id:'c0',target_id:'c1',protocol:'p'.repeat(64),authentication:'a'.repeat(128),data_classification:'d'.repeat(128)}));
  try{
    await save(page,larger);await expect(panel(page).getByTestId('storage-status')).toContainText('QUOTA_EXCEEDED');
    await expect(panel(page).getByTestId('storage-generation')).toHaveText('1');
  }finally{await page.evaluate(()=>Reflect.deleteProperty(navigator.storage,'estimate'));}
  await recover(page);await expect(panel(page).getByTestId('storage-status')).toContainText('storage-initial');
  await save(page,fixture.second);await expect(panel(page).getByTestId('storage-generation')).toHaveText('2');
});
test('scope and corrupt persisted state reject without overwriting',async({page})=>{
  await enable(page);await save(page,{...fixture.first,project_id:'unrelated'});await expect(panel(page).getByTestId('storage-status')).toContainText('SCOPE_DENIED');
  await save(page,fixture.first);await expect(panel(page).getByTestId('storage-generation')).toHaveText('1');
  await page.evaluate(()=>new Promise<void>((resolve,reject)=>{
    const open=indexedDB.open('riskweft-local-c05',1);open.onerror=()=>reject(open.error);
    open.onsuccess=()=>{const db=open.result,tx=db.transaction('workspace','readwrite'),store=tx.objectStore('workspace'),key=['local-demo','project-c03','head'],get=store.get(key);
      get.onsuccess=()=>store.put({...get.result,digest:'0'.repeat(64)},key);
      tx.oncomplete=()=>{db.close();resolve();};tx.onabort=()=>{db.close();reject(tx.error);};
    };
  }));
  await recover(page);await expect(panel(page).getByTestId('storage-status')).toContainText('INTEGRITY_MISMATCH');
  await save(page,fixture.second);await expect(panel(page).getByTestId('storage-status')).toContainText('INTEGRITY_MISMATCH');
  await expect(panel(page).getByTestId('storage-generation')).toHaveText('1');
});

test('quota error after staging head aborts the real transaction without partial writes',async({page})=>{
  await enable(page);await save(page,fixture.first);await expect(panel(page).getByTestId('storage-generation')).toHaveText('1');
  await page.evaluate(()=>{
    const original=IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put=function(value,key){
      if(Array.isArray(key)&&key.at(-1)==='ledger'){
        IDBObjectStore.prototype.put=original;throw new DOMException('Injected quota failure','QuotaExceededError');
      }
      return original.call(this,value,key);
    };
  });
  await save(page,fixture.second);await expect(panel(page).getByTestId('storage-status')).toContainText('QUOTA_EXCEEDED');
  await recover(page);await expect(panel(page).getByTestId('storage-status')).toContainText('storage-initial');
  await save(page,fixture.second);await expect(panel(page).getByTestId('storage-generation')).toHaveText('2');
});
test('exact operation replay across tabs returns old receipt without regressing the accepted head',async({page,context})=>{
  await enable(page);const stale=await context.newPage();await enable(stale);
  const operation='11111111-1111-4111-8111-111111111111';
  for(const p of [page,stale])await p.evaluate(id=>{Object.defineProperty(crypto,'randomUUID',{value:()=>id,configurable:true});},operation);
  await save(page,fixture.first);await expect(panel(page).getByTestId('storage-generation')).toHaveText('1');
  await page.evaluate(()=>{Object.defineProperty(crypto,'randomUUID',{value:()=> '22222222-2222-4222-8222-222222222222',configurable:true});});
  await save(page,fixture.second);await expect(panel(page).getByTestId('storage-generation')).toHaveText('2');
  await save(stale,fixture.first);await expect(panel(stale).getByTestId('storage-status')).toContainText('Replayed receipt');
  await expect(panel(stale).getByTestId('storage-generation')).toHaveText('2');
  await expect.poll(async()=>JSON.parse(await input(stale).inputValue()).revision_id).toBe('storage-next');
});
test('missing browser provider and expired capability fail closed',async({page,context})=>{
  await context.addInitScript(()=>{const original=Date.now;let offset=0;Object.defineProperty(window,'advanceStorageClock',{value:()=>{offset=901000;}});Date.now=()=>original()+offset;});
  await enable(page);await save(page,fixture.first);await expect(panel(page).getByTestId('storage-generation')).toHaveText('1');
  await page.evaluate(()=>{(window as unknown as {advanceStorageClock:()=>void}).advanceStorageClock();});
  await save(page,fixture.second);await expect(panel(page).getByTestId('storage-status')).toContainText('IDENTITY_EXPIRED');
  await expect(panel(page).getByTestId('storage-generation')).toHaveText('1');
  await page.evaluate(()=>Object.defineProperty(window,'indexedDB',{value:undefined,configurable:true}));
  await panel(page).getByRole('button',{name:'Enable local demo storage'}).click();
  await expect(panel(page).getByTestId('storage-status')).toContainText('PROVIDER_UNAVAILABLE');
  await expect(panel(page).getByRole('button',{name:'Commit revision locally'})).toBeDisabled();
});

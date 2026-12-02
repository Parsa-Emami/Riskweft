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
test('actual browser quota exhaustion preserves accepted state',async({page,context})=>{
  await enable(page);await save(page,fixture.first);await expect(panel(page).getByTestId('storage-generation')).toHaveText('1');
  const cdp=await context.newCDPSession(page),origin=new URL(page.url()).origin;
  const usage=await cdp.send('Storage.getUsageAndQuota',{origin});
  await cdp.send('Storage.overrideQuotaForOrigin',{origin,quotaSize:Math.ceil(usage.usage)});
  const larger=structuredClone(fixture.second);
  larger.components=Array.from({length:200},(_,i)=>({id:'c'+i,kind:'process',boundary_id:null,name:'x'.repeat(128),owner:'y'.repeat(128)}));
  larger.flows=Array.from({length:500},(_,i)=>({id:'f'+i,source_id:'c0',target_id:'c1',protocol:'p'.repeat(64),authentication:'a'.repeat(128),data_classification:'d'.repeat(128)}));
  try{
    await save(page,larger);await expect(panel(page).getByTestId('storage-status')).toContainText('QUOTA_EXCEEDED',{timeout:10000});
    await expect(panel(page).getByTestId('storage-generation')).toHaveText('1');
  }finally{await cdp.send('Storage.overrideQuotaForOrigin',{origin});}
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

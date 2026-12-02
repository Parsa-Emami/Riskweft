import {test,expect,type Page} from '@playwright/test';
import {readFileSync} from 'node:fs';
const model=JSON.parse(readFileSync('tests/fixtures/riskweft/C10/positive.json','utf8'));
const draft=(p:Page)=>p.getByLabel('Bootstrap architecture revision JSON'),status=(p:Page)=>p.getByTestId('import-status'),file=(p:Page)=>p.getByLabel('Choose portable model');
const upload=(p:Page,value:unknown,name='model.json')=>file(p).setInputFiles({name,mimeType:'application/json',buffer:Buffer.from(typeof value==='string'?value:JSON.stringify(value))});
async function ready(p:Page){await p.goto('/');await expect(p.getByTestId('engine-state')).toContainText('ready:');}
async function archive(p:Page){return p.evaluate(()=>new Promise<unknown>((resolve,reject)=>{
  const open=indexedDB.open('riskweft-local-c05',1);open.onerror=()=>reject(open.error);open.onsuccess=()=>{const db=open.result,tx=db.transaction('workspace'),get=tx.objectStore('workspace').getAll();tx.oncomplete=()=>{db.close();resolve(get.result);};tx.onabort=()=>{db.close();reject(tx.error);};};
}));}
test('real import Worker changes draft only and explicit commit persists new revision',async({page,context})=>{
  const writes:string[]=[];context.on('request',r=>{if(r.method()!=='GET')writes.push(r.url());});
  await ready(page);const storage=page.getByRole('region',{name:'Local storage'});await storage.getByRole('button',{name:'Enable local demo storage'}).click();await storage.getByRole('button',{name:'Commit revision locally'}).click();await expect(page.getByTestId('storage-generation')).toHaveText('1');
  const before=await archive(page);await upload(page,model);await expect(status(page)).toContainText('Imported as draft');await expect.poll(async()=>JSON.parse(await draft(page).inputValue())).toEqual(model);await expect(page.getByTestId('topology-result')).toContainText(model.revision_id);expect(await archive(page)).toEqual(before);
  await storage.getByRole('button',{name:'Commit revision locally'}).click();await expect(page.getByTestId('storage-generation')).toHaveText('2');expect(writes).toEqual([]);
});
test('invalid files preserve previous draft, projection and accepted IndexedDB bytes',async({page})=>{
  await ready(page);const storage=page.getByRole('region',{name:'Local storage'});await storage.getByRole('button',{name:'Enable local demo storage'}).click();await storage.getByRole('button',{name:'Commit revision locally'}).click();await expect(page.getByTestId('storage-generation')).toHaveText('1');const before=await archive(page),text=await draft(page).inputValue();
  const cases:[unknown,string,string][]=[['{','model.json','INVALID_JSON'],[{...model,schema_version:2},'model.json','UNSUPPORTED_VERSION'],[{...model,flows:[{id:'bad',source_id:'missing',target_id:'api'}]},'model.json','UNKNOWN_COMPONENT'],[' '.repeat(1048577),'model.json','INPUT_TOO_LARGE'],['{"__proto__":{}}','model.json','UNSAFE_KEY'],[model,'archive.zip','UNSAFE_FILE']];
  for(const [value,name,code] of cases){await upload(page,value,name);await expect(status(page)).toContainText(code);await expect(draft(page)).toHaveValue(text);expect(await archive(page)).toEqual(before);}
  await file(page).setInputFiles({name:'model.json',mimeType:'application/json',buffer:Buffer.from([0xc0,0xaf])});await expect(status(page)).toContainText('INVALID_ENCODING');await expect(draft(page)).toHaveValue(text);
});
test('verified envelope accepts matching digest and rejects tampered digest',async({page})=>{
  await ready(page);await upload(page,model);await expect(status(page)).toContainText('Imported as draft');const hash=await page.getByTestId('semantic-hash').locator('code').innerText();
  const envelope={format:'riskweft-model',version:1,revision:model,semantic_hash:{algorithm:'riskweft-semantic-v1-sha256',digest:hash}};
  await upload(page,envelope);await expect(status(page)).toContainText('hash verified');const before=await draft(page).inputValue();
  await upload(page,{...envelope,semantic_hash:{...envelope.semantic_hash,digest:'0'.repeat(64)}});await expect(status(page)).toContainText('HASH_MISMATCH');await expect(draft(page)).toHaveValue(before);
});
async function stall(p:Page){
  await p.evaluate(()=>{
    const Native=window.Worker;let once=true;
    window.Worker=class extends Native{
      constructor(url:URL|string,options?:WorkerOptions){super(url,options);if(options?.name==='riskweft-import'&&once){once=false;this.postMessage=()=>{document.documentElement.dataset.importStalled='yes';};}}
    };
  });
}
test('cancel actual import Worker and retry with a fresh worker',async({page})=>{
  await ready(page);const before=await draft(page).inputValue();await stall(page);
  const created=page.waitForEvent('worker',{predicate:w=>w.url().includes('import-worker')});
  await upload(page,model);const worker=await created;await expect(page.locator('html')).toHaveAttribute('data-import-stalled','yes');
  let closed=false;worker.on('close',()=>{closed=true;});
  await page.getByRole('button',{name:'Cancel model import'}).click();await expect.poll(()=>closed).toBe(true);await expect(status(page)).toContainText('IMPORT_CANCELLED');await expect(draft(page)).toHaveValue(before);
  await upload(page,model);await expect(status(page)).toContainText('Imported as draft');
});
test('bounded timeout terminates stalled Worker and leaves draft intact',async({page})=>{
  await ready(page);const before=await draft(page).inputValue();await stall(page);await upload(page,model);await expect(status(page)).toContainText('IMPORT_TIMEOUT',{timeout:10000});await expect(draft(page)).toHaveValue(before);await upload(page,model);await expect(status(page)).toContainText('Imported as draft');
});
test('newer draft edit cannot be replaced by a late successful import',async({page})=>{
  await ready(page);
  await page.evaluate(()=>{
    const Native=window.Worker;
    window.Worker=class extends Native{
      constructor(url:URL|string,options?:WorkerOptions){super(url,options);if(options?.name==='riskweft-import'){const post=this.postMessage.bind(this);this.postMessage=(value:any,transfer:any)=>{document.documentElement.dataset.importDelayed='yes';setTimeout(()=>post(value,transfer),1000);};}}
    };
  });
  await upload(page,model);await expect(page.locator('html')).toHaveAttribute('data-import-delayed','yes');await draft(page).fill('newer local draft');await expect(status(page)).toContainText('DRAFT_CHANGED');await expect(draft(page)).toHaveValue('newer local draft');
});

test('actual import worker script failure leaves draft unchanged and permits retry',async({page,context})=>{
  await ready(page);const before=await draft(page).inputValue(),asset=/\/assets\/import-worker-[^/]+\.js(?:\?.*)?$/;
  await context.route(asset,route=>route.fulfill({status:200,contentType:'text/javascript',body:'throw Error("synthetic import worker failure");'}));
  await upload(page,model);await expect(status(page)).toContainText('IMPORT_FAILED');await expect(draft(page)).toHaveValue(before);
  await context.unroute(asset);await upload(page,model);await expect(status(page)).toContainText('Imported as draft');
});

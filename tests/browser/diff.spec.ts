import {test,expect,type Page} from '@playwright/test';
import {readFileSync} from 'node:fs';
const {first,second}=JSON.parse(readFileSync('tests/fixtures/riskweft/C20/positive.json','utf8'));
const storage=(p:Page)=>p.getByRole('region',{name:'Local storage',exact:true}),panel=(p:Page)=>p.getByRole('region',{name:'Revision comparison',exact:true}),status=(p:Page)=>p.getByTestId('storage-status'),draft=(p:Page)=>p.getByLabel('Bootstrap architecture revision JSON');
const gen=(p:Page,n:number)=>expect(p.getByTestId('storage-generation')).toHaveText(String(n));
async function enable(p:Page){await p.goto('/');await storage(p).getByRole('button',{name:'Enable local demo storage'}).click();await expect(storage(p).getByRole('button',{name:'Commit revision locally'})).toBeEnabled();}
async function commit(p:Page,value:unknown){await draft(p).fill(JSON.stringify(value));await storage(p).getByRole('button',{name:'Commit revision locally'}).click();}
async function compare(p:Page,a=first.revision_id,b=second.revision_id){await panel(p).getByLabel('Base revision').selectOption(a);await panel(p).getByLabel('Target revision').selectOption(b);await panel(p).getByRole('button',{name:'Compare revisions'}).click();await expect(p.getByTestId('revision-diff-result')).toBeVisible();}
async function snapshot(p:Page){return p.evaluate(()=>new Promise<{head:any;ledger:any[];history:any[]}>((resolve,reject)=>{const open=indexedDB.open('riskweft-local-c05',1);open.onerror=()=>reject(open.error);open.onsuccess=()=>{const db=open.result,tx=db.transaction('workspace'),s=tx.objectStore('workspace'),prefix=['local-demo','project-c03'],h=s.get([...prefix,'head']),l=s.get([...prefix,'ledger']),r=s.getAll(IDBKeyRange.bound([...prefix,'revision'],[...prefix,'revision',[]],true,true));tx.oncomplete=()=>{db.close();resolve({head:h.result,ledger:l.result,history:r.result});};tx.onabort=()=>{db.close();reject(tx.error);};};}));}
test('real retained revisions compare read-only with keyboard, literal sentinel and 360px layout',async({page,context})=>{
 await page.setViewportSize({width:360,height:800});await enable(page);const literal='<script>window.diffInjected=true</script>',target={...second,components:second.components.map((c:any)=>c.id==='api'?{...c,name:literal}:c)};
 await commit(page,first);await gen(page,1);await commit(page,target);await gen(page,2);const before=await snapshot(page),draftBefore=await draft(page).inputValue();
 await panel(page).getByLabel('Base revision').selectOption(first.revision_id);await panel(page).getByLabel('Target revision').selectOption(second.revision_id);await panel(page).getByRole('button',{name:'Compare revisions'}).focus();await page.keyboard.press('Enter');await expect(page.getByTestId('revision-diff-summary')).toContainText('1 renamed');await expect(page.getByTestId('revision-diff-summary')).toContainText('2 modified');
 const row=page.getByTestId('revision-change').filter({hasText:'authentication'});await expect(row).toContainText('verified-client');await expect(page.getByTestId('revision-diff-result')).toContainText(literal);expect(await page.evaluate(()=>Reflect.get(window,'diffInjected'))).toBeUndefined();
 await panel(page).getByLabel('Change type').selectOption('renamed');await expect(row).toHaveCount(0);await panel(page).getByText('Comparison identity',{exact:true}).click();const digest=await page.getByTestId('revision-diff-digest').textContent();expect(await draft(page).inputValue()).toBe(draftBefore);expect(await snapshot(page)).toEqual(before);expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
 await page.close();const next=await context.newPage();await enable(next);await gen(next,2);await compare(next);await panel(next).getByText('Comparison identity',{exact:true}).click();await expect(next.getByTestId('revision-diff-digest')).toHaveText(digest!);expect(await snapshot(next)).toEqual(before);
});
test('actual layout-only revisions produce no semantic changes',async({page})=>{
 await enable(page);await commit(page,first);await gen(page,1);await commit(page,{...first,revision_id:second.revision_id,layout:{api:{x:99,y:100}}});await gen(page,2);await compare(page);await expect(page.getByTestId('revision-diff-status')).toHaveText('No semantic changes.');await expect(page.getByTestId('revision-change')).toHaveCount(0);
});
test('writer termination after staged history leaves complete old or new snapshot',async({page,context})=>{
 await enable(page);await commit(page,first);await gen(page,1);const before=await snapshot(page);
 await page.evaluate(()=>{const original=IDBObjectStore.prototype.add;IDBObjectStore.prototype.add=function(value,key){const request=original.call(this,value,key);if(Array.isArray(key)&&key[2]==='revision'){IDBObjectStore.prototype.add=original;const store=this;request.addEventListener('success',()=>{document.documentElement.dataset.diffStaged='yes';const end=performance.now()+4000;const keep=()=>{if(performance.now()<end){const r=store.get(key);r.addEventListener('success',keep,{once:true});}};keep();},{once:true});}return request;};});
 await commit(page,second);await expect(page.locator('html')).toHaveAttribute('data-diff-staged','yes');await page.close();const restored=await context.newPage();await enable(restored);const actual=await snapshot(restored);expect([1,2]).toContain(actual.head.generation);expect(actual.ledger.length).toBe(actual.head.generation);expect(actual.history.length).toBe(actual.head.generation);expect(actual.history[0]).toEqual(before.history[0]);expect(actual.head.revisionId).toBe(actual.history.at(-1).revisionId);
 if(actual.head.generation===1){expect(actual).toEqual(before);await commit(restored,second);await gen(restored,2);}else{await gen(restored,2);}await compare(restored);await expect(restored.getByTestId('revision-diff-summary')).toContainText('1 renamed');
});
test('quota rejection leaves previous comparison and accepted revision history intact',async({page})=>{
 await enable(page);await commit(page,first);await gen(page,1);await commit(page,second);await gen(page,2);await compare(page);const before=await snapshot(page);await page.evaluate(()=>Object.defineProperty(navigator.storage,'estimate',{configurable:true,value:async()=>({usage:100,quota:100})}));await commit(page,{...second,revision_id:'diff-third'});await expect(status(page)).toContainText('QUOTA_EXCEEDED');await gen(page,2);expect(await snapshot(page)).toEqual(before);await compare(page);await expect(page.getByTestId('revision-diff-summary')).toContainText('1 renamed');
});
test('lost acknowledgement replays the same operation across fresh writer and diff does not duplicate records',async({page,context})=>{
 await enable(page);await commit(page,first);await gen(page,1);const other=await context.newPage();await enable(other);await gen(other,1);
 const id='22222222-2222-4222-8222-222222222222';for(const p of [page,other])await p.evaluate(id=>Object.defineProperty(crypto,'randomUUID',{value:()=>id,configurable:true}),id);
 await page.evaluate(()=>{const original=IDBDatabase.prototype.transaction;IDBDatabase.prototype.transaction=function(store,mode,options){const tx=original.call(this,store,mode,options);if(mode==='readwrite'){tx.addEventListener('complete',event=>{event.stopImmediatePropagation();document.documentElement.dataset.diffAckLost='yes';},{once:true});}return tx;};});
 await commit(page,second);await expect(page.locator('html')).toHaveAttribute('data-diff-ack-lost','yes');const accepted=await snapshot(other);await page.close();await commit(other,second);await expect(status(other)).toContainText('Replayed receipt');await gen(other,2);await compare(other);expect(await snapshot(other)).toEqual(accepted);expect(accepted.history.length).toBe(2);
});
test('historical bytes corrupted after loading invalidate comparison without overwriting storage',async({page})=>{
 await enable(page);await commit(page,first);await gen(page,1);await commit(page,second);await gen(page,2);await compare(page);
 await page.evaluate(()=>new Promise<void>((resolve,reject)=>{const open=indexedDB.open('riskweft-local-c05',1);open.onerror=()=>reject(open.error);open.onsuccess=()=>{const db=open.result,tx=db.transaction('workspace','readwrite'),s=tx.objectStore('workspace'),key=['local-demo','project-c03','revision',1],r=s.get(key);r.onsuccess=()=>s.put({...r.result,text:r.result.text+' '},key);tx.oncomplete=()=>{db.close();resolve();};tx.onabort=()=>{db.close();reject(tx.error);};};}));const broken=await snapshot(page);
 await panel(page).getByRole('button',{name:'Compare revisions'}).click();await expect(page.getByTestId('revision-diff-status')).toContainText('INTEGRITY_MISMATCH');await expect(page.getByTestId('revision-diff-result')).toHaveCount(0);expect(await snapshot(page)).toEqual(broken);
});

test('lost completion acknowledgement releases same-tab writer and exact retry never duplicates history',async({page})=>{
 await enable(page);await commit(page,first);await gen(page,1);
 await page.evaluate(()=>{
  const original=IDBDatabase.prototype.transaction;
  IDBDatabase.prototype.transaction=function(store,mode,options){
   const tx=original.call(this,store,mode,options);
   if(mode==='readwrite'){
    IDBDatabase.prototype.transaction=original;
    tx.addEventListener('complete',event=>{event.stopImmediatePropagation();document.documentElement.dataset.diffSameTabAckLost='yes';},{once:true});
   }
   return tx;
  };
 });
 await commit(page,second);await expect(page.locator('html')).toHaveAttribute('data-diff-same-tab-ack-lost','yes');
 const accepted=await snapshot(page);expect(accepted.head.generation).toBe(2);expect(accepted.ledger.length).toBe(2);expect(accepted.history.length).toBe(2);
 await expect(status(page)).toContainText('INTERRUPTED: Transaction acknowledgement timed out',{timeout:10000});
 await expect(storage(page).getByRole('button',{name:'Commit revision locally'})).toBeEnabled();await gen(page,1);
 await storage(page).getByRole('button',{name:'Commit revision locally'}).click();await expect(status(page)).toContainText('Replayed receipt');await gen(page,2);
 expect(await snapshot(page)).toEqual(accepted);await compare(page);await expect(page.getByTestId('revision-diff-summary')).toContainText('1 renamed');
});

import {test,expect,type Page} from '@playwright/test';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const {first,second,third}=JSON.parse(readFileSync('tests/fixtures/riskweft/C09/positive.json','utf8'));
const {cases}=JSON.parse(readFileSync('tests/fixtures/riskweft/C09/negative.json','utf8'));
const panel=(p:Page)=>p.getByRole('region',{name:'Local storage'}),status=(p:Page)=>p.getByTestId('storage-status'),input=(p:Page)=>p.getByLabel('Bootstrap architecture revision JSON');
const gen=(p:Page,n:number)=>expect(p.getByTestId('storage-generation')).toHaveText(String(n));
async function enable(p:Page){await p.goto('/');await panel(p).getByRole('button',{name:'Enable local demo storage'}).click();await expect(panel(p).getByRole('button',{name:'Commit revision locally'})).toBeEnabled();}
async function save(p:Page,value:unknown){await input(p).fill(JSON.stringify(value));await panel(p).getByRole('button',{name:'Commit revision locally'}).click();}
async function snapshot(p:Page){return p.evaluate(()=>new Promise<{head:any;ledger:any[];history:any[]}>((resolve,reject)=>{
  const open=indexedDB.open('riskweft-local-c05',1);open.onerror=()=>reject(open.error);
  open.onsuccess=()=>{const db=open.result,tx=db.transaction('workspace'),s=tx.objectStore('workspace'),prefix=['local-demo','project-c03'],head=s.get([...prefix,'head']),ledger=s.get([...prefix,'ledger']),history=s.getAll(IDBKeyRange.bound([...prefix,'revision'],[...prefix,'revision',[]],true,true));tx.oncomplete=()=>{db.close();resolve({head:head.result,ledger:ledger.result,history:history.result});};tx.onabort=()=>{db.close();reject(tx.error);};};
}));}
test('actual immutable revision history survives reload and old revision is only a draft',async({page})=>{
  await enable(page);await save(page,first);await gen(page,1);const one=await snapshot(page);
  await save(page,second);await gen(page,2);await save(page,third);await gen(page,3);const three=await snapshot(page);
  expect(three.history).toHaveLength(3);expect(three.history[0]).toEqual(one.history[0]);expect(three.history.map(r=>r.parentRevisionId)).toEqual([null,first.revision_id,second.revision_id]);
  await enable(page);await gen(page,3);await expect(page.getByTestId('revision-history-summary')).toContainText('Retained revisions: 3');
  await panel(page).getByLabel('Retained revision').selectOption(first.revision_id);await panel(page).getByRole('button',{name:'Load retained revision as draft'}).click();await expect.poll(async()=>JSON.parse(await input(page).inputValue()).revision_id).toBe(first.revision_id);await gen(page,3);expect(await snapshot(page)).toEqual(three);
  await save(page,first);await expect(status(page)).toContainText(cases.duplicate);expect(await snapshot(page)).toEqual(three);
});
test('real concurrent writer and lost acknowledgement preserve single immutable revision per generation',async({page,context})=>{
  await enable(page);const retry=await context.newPage();await enable(retry);
  const id='11111111-1111-4111-8111-111111111111';for(const p of [page,retry])await p.evaluate(id=>Object.defineProperty(crypto,'randomUUID',{value:()=>id,configurable:true}),id);
  await page.evaluate(()=>{const original=IDBDatabase.prototype.transaction;IDBDatabase.prototype.transaction=function(store,mode,options){const tx=original.call(this,store,mode,options);if(mode==='readwrite')tx.addEventListener('complete',e=>{e.stopImmediatePropagation();document.documentElement.dataset.lostAck='true';},{once:true});return tx;};});
  await save(page,first);await expect(page.locator('html')).toHaveAttribute('data-lost-ack','true');const before=await snapshot(retry);expect(before.history).toHaveLength(1);await page.close();
  await save(retry,first);await expect(status(retry)).toContainText('Replayed receipt');await gen(retry,1);expect(await snapshot(retry)).toEqual(before);
});
test('actual staged history abort and quota rejection retain all prior records',async({page})=>{
  await enable(page);await save(page,first);await gen(page,1);const before=await snapshot(page);
  await page.evaluate(()=>{const original=IDBObjectStore.prototype.add;IDBObjectStore.prototype.add=function(value,key){const request=original.call(this,value,key);if(Array.isArray(key)&&key[2]==='revision'){IDBObjectStore.prototype.add=original;request.addEventListener('success',()=>this.transaction.abort(),{once:true});}return request;};});
  await save(page,second);await expect(status(page)).toContainText(cases.abort);expect(await snapshot(page)).toEqual(before);
  await enable(page);await page.evaluate(()=>Object.defineProperty(navigator.storage,'estimate',{value:async()=>({usage:100,quota:100}),configurable:true}));
  await save(page,second);await expect(status(page)).toContainText(cases.quota);expect(await snapshot(page)).toEqual(before);
  await page.evaluate(()=>Reflect.deleteProperty(navigator.storage,'estimate'));await save(page,second);await gen(page,2);expect((await snapshot(page)).history).toHaveLength(2);
});
test('tampering historical bytes prevents recovery and further acceptance',async({page})=>{
  await enable(page);await save(page,first);await gen(page,1);await save(page,second);await gen(page,2);
  await page.evaluate(()=>new Promise<void>((resolve,reject)=>{const open=indexedDB.open('riskweft-local-c05',1);open.onerror=()=>reject(open.error);open.onsuccess=()=>{const db=open.result,tx=db.transaction('workspace','readwrite'),s=tx.objectStore('workspace'),key=['local-demo','project-c03','revision',1],get=s.get(key);get.onsuccess=()=>s.put({...get.result,text:get.result.text+' '},key);tx.oncomplete=()=>{db.close();resolve();};tx.onabort=()=>{db.close();reject(tx.error);};};}));
  await page.reload();await panel(page).getByRole('button',{name:'Enable local demo storage'}).click();await expect(status(page)).toContainText(cases.tampered);await expect(panel(page).getByRole('button',{name:'Commit revision locally'})).toBeDisabled();
});
test('actual blocked IndexedDB open is actionable and recovers after lock release',async({page,context})=>{
  await enable(page);await save(page,first);await gen(page,1);const before=await snapshot(page);const blocker=await context.newPage();await blocker.goto('/');
  await blocker.evaluate(()=>new Promise<void>((resolve,reject)=>{const open=indexedDB.open('riskweft-local-c05',1);open.onerror=()=>reject(open.error);open.onsuccess=()=>{const db=open.result;(window as any).heldDb=db;const upgrade=indexedDB.open('riskweft-local-c05',2);upgrade.onblocked=()=>resolve();upgrade.onupgradeneeded=()=>upgrade.transaction!.abort();upgrade.onerror=()=>{};};}));
  await page.reload();await panel(page).getByRole('button',{name:'Enable local demo storage'}).click();await expect(status(page)).toContainText(cases.blocked,{timeout:10000});await expect(status(page)).toContainText('close other RiskWeft tabs');await expect(panel(page).getByRole('button',{name:'Commit revision locally'})).toBeDisabled();
  await blocker.evaluate(()=>(window as any).heldDb.close());await blocker.close();await enable(page);await gen(page,1);expect(await snapshot(page)).toEqual(before);
});

test('legacy receipt-only gap is visible and the existing head becomes the first retained revision',async({page})=>{
  await enable(page);
  const values=[first,second].map(value=>{const {layout,...semantic}=value;const text=JSON.stringify(semantic);return {revisionId:value.revision_id,text,digest:createHash('sha256').update(text).digest('hex')};});
  await page.evaluate(values=>new Promise<void>((resolve,reject)=>{
    const open=indexedDB.open('riskweft-local-c05',1);open.onerror=()=>reject(open.error);
    open.onsuccess=()=>{const db=open.result,tx=db.transaction('workspace','readwrite'),store=tx.objectStore('workspace'),scope={owner:'local-demo',project:'project-c03'};
      store.put({version:1,scope,generation:2,...values[1]},[scope.owner,scope.project,'head']);
      store.put(values.map((row,i)=>({operationId:'legacy-'+i,generation:i+1,revisionId:row.revisionId,digest:row.digest})),[scope.owner,scope.project,'ledger']);
      tx.oncomplete=()=>{db.close();resolve();};tx.onabort=()=>{db.close();reject(tx.error);};
    };
  }),values);
  await enable(page);await gen(page,2);await expect(page.getByTestId('revision-history-summary')).toContainText('unavailable legacy revisions: 1');
  const old=await snapshot(page);expect(old.history).toEqual([]);
  await save(page,third);await gen(page,3);const next=await snapshot(page);
  expect(next.head.historyStart).toBe(2);expect(next.history.map(r=>r.revisionId)).toEqual([second.revision_id,third.revision_id]);expect(next.ledger.slice(0,2)).toEqual(old.ledger);
  await expect(page.getByTestId('revision-history-summary')).toContainText('Retained revisions: 2 · unavailable legacy revisions: 1');
});
test('terminate actual Chromium writer after immutable record staging and recover whole chain',async({page,context,browser})=>{
  await enable(page);await save(page,first);await gen(page,1);const before=await snapshot(page);
  const debuggerSession=await context.newCDPSession(page),browserSession=await browser.newBrowserCDPSession();
  const {targetInfo}=await debuggerSession.send('Target.getTargetInfo');await debuggerSession.send('Debugger.enable');
  await page.evaluate(()=>{
    const original=IDBObjectStore.prototype.add;
    IDBObjectStore.prototype.add=function(value,key){const request=original.call(this,value,key);if(Array.isArray(key)&&key[2]==='revision'){IDBObjectStore.prototype.add=original;request.addEventListener('success',function stagedRevision(){debugger;},{once:true});}return request;};
  });
  await input(page).fill(JSON.stringify(second));
  const paused=new Promise<any>(resolve=>debuggerSession.once('Debugger.paused',resolve));
  const click=panel(page).getByRole('button',{name:'Commit revision locally'}).click().catch(()=>{});
  const event=await Promise.race([paused,new Promise<never>((_,reject)=>setTimeout(()=>reject(Error('Writer did not pause at immutable revision staging')),8000))]);
  expect(event.callFrames.some((frame:any)=>frame.functionName==='stagedRevision')).toBe(true);
  const closed=page.waitForEvent('close');expect((await browserSession.send('Target.closeTarget',{targetId:targetInfo.targetId})).success).toBe(true);await closed;await click;await browserSession.detach();
  const restarted=await context.newPage();await enable(restarted);const recovered=await snapshot(restarted);
  if(recovered.head.generation===1)expect(recovered).toEqual(before);
  else{expect(recovered.head.generation).toBe(2);expect(recovered.history).toHaveLength(2);expect(recovered.ledger).toHaveLength(2);expect(recovered.history[0]).toEqual(before.history[0]);expect(recovered.history[1].parentDigest).toBe(before.head.digest);expect(recovered.history[1].digest).toBe(recovered.head.digest);}
  await gen(restarted,recovered.head.generation);
  console.log(JSON.stringify({scope:'C09 writer termination',staged_revision_breakpoint:true,target_closed:true,recovered_generation:recovered.head.generation,retained_revisions:recovered.history.length,receipt_count:recovered.ledger.length}));
});

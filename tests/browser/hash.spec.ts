import {test,expect,type Page} from '@playwright/test';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const positive=JSON.parse(readFileSync('tests/fixtures/riskweft/C08/positive.json','utf8'));
const expected=JSON.parse(readFileSync('tests/fixtures/riskweft/C08/expected.json','utf8'));
const digest=createHash('sha256').update(expected.algorithm+'\n'+expected.canonical).digest('hex');
const input=(p:Page)=>p.getByLabel('Bootstrap architecture revision JSON');
const panel=(p:Page)=>p.getByRole('region',{name:'Local storage'});
const status=(p:Page)=>p.getByTestId('storage-status');
const generation=(p:Page,n:number)=>expect(p.getByTestId('storage-generation')).toHaveText(String(n));
async function enable(p:Page){await p.goto('/');await expect(p.getByTestId('engine-state')).toContainText('ready:');await panel(p).getByRole('button',{name:'Enable local demo storage'}).click();await expect(panel(p).getByRole('button',{name:'Commit revision locally'})).toBeEnabled();}
async function save(p:Page,value:unknown){await input(p).fill(JSON.stringify(value));await panel(p).getByRole('button',{name:'Commit revision locally'}).click();}
async function inspect(p:Page,value:unknown){await input(p).fill(JSON.stringify(value));await p.getByRole('button',{name:'Inspect revision'}).click();await expect(p.getByTestId('semantic-hash')).toBeVisible();}
function equivalent(){const changed=structuredClone(positive);changed.components.reverse();changed.flows.reverse();changed.trust_boundaries.reverse();changed.layout={api:{x:999,y:888}};return Object.fromEntries(Object.entries(changed).reverse());}
async function snapshot(p:Page){return p.evaluate(()=>new Promise<{head:any;ledger:any[]}>((resolve,reject)=>{
  const open=indexedDB.open('riskweft-local-c05',1);open.onerror=()=>reject(open.error);
  open.onsuccess=()=>{const db=open.result,tx=db.transaction('workspace'),store=tx.objectStore('workspace'),head=store.get(['local-demo','project-c03','head']),ledger=store.get(['local-demo','project-c03','ledger']);tx.oncomplete=()=>{db.close();resolve({head:head.result,ledger:ledger.result});};tx.onabort=()=>{db.close();reject(tx.error);};};
}));}
test('actual Worker canonical identity agrees with IndexedDB and reload',async({page})=>{
  await enable(page);await inspect(page,positive);await expect(page.getByTestId('semantic-hash')).toContainText(digest);
  await inspect(page,equivalent());await expect(page.getByTestId('semantic-hash')).toContainText(digest);
  await inspect(page,{...positive,rule_pack_digest:'b'.repeat(64)});await expect(page.getByTestId('semantic-hash')).not.toContainText(digest);
  await save(page,positive);await generation(page,1);await expect(page.getByTestId('accepted-semantic-hash')).toHaveText(digest);
  const before=await snapshot(page);expect(before.head.semanticHash.digest).toBe(digest);expect(before.ledger[0].semanticHash.digest).toBe(digest);
  await enable(page);await generation(page,1);await expect(page.getByTestId('semantic-hash')).toContainText(digest);expect(await snapshot(page)).toEqual(before);
});
test('lost acknowledgement after actual commit and reordered replay do not duplicate side effect',async({page,context})=>{
  await enable(page);const retry=await context.newPage();await enable(retry);
  const id='11111111-1111-4111-8111-111111111111';for(const p of [page,retry])await p.evaluate(id=>Object.defineProperty(crypto,'randomUUID',{value:()=>id,configurable:true}),id);
  await page.evaluate(()=>{
    const original=IDBDatabase.prototype.transaction;
    IDBDatabase.prototype.transaction=function(store,mode,options){
      const tx=original.call(this,store,mode,options);
      if(mode==='readwrite')tx.addEventListener('complete',event=>{event.stopImmediatePropagation();document.documentElement.dataset.lostAck='true';},{once:true});
      return tx;
    };
  });
  await save(page,positive);await expect(page.locator('html')).toHaveAttribute('data-lost-ack','true');await generation(page,0);
  const accepted=await snapshot(retry);expect(accepted.head.generation).toBe(1);await page.close();
  await save(retry,equivalent());await expect(status(retry)).toContainText('Replayed receipt');await generation(retry,1);expect(await snapshot(retry)).toEqual(accepted);
});
test('legacy head survives compatible read and new hash-bearing write',async({page})=>{
  await enable(page);
  const {layout,...semantic}=positive;const text=JSON.stringify(semantic),byteDigest=createHash('sha256').update(text).digest('hex');
  await page.evaluate(({text,byteDigest,revisionId})=>new Promise<void>((resolve,reject)=>{
    const open=indexedDB.open('riskweft-local-c05',1);open.onerror=()=>reject(open.error);
    open.onsuccess=()=>{const db=open.result,tx=db.transaction('workspace','readwrite'),store=tx.objectStore('workspace'),scope={owner:'local-demo',project:'project-c03'};
      store.put({version:1,scope,generation:1,revisionId,text,digest:byteDigest},[scope.owner,scope.project,'head']);
      store.put([{operationId:'legacy-op',generation:1,revisionId,digest:byteDigest}],[scope.owner,scope.project,'ledger']);
      tx.oncomplete=()=>{db.close();resolve();};tx.onabort=()=>{db.close();reject(tx.error);};
    };
  }),{text,byteDigest,revisionId:positive.revision_id});
  await enable(page);await generation(page,1);await expect(page.getByTestId('accepted-semantic-hash')).toHaveText(digest);
  const old=await snapshot(page);expect(old.head.semanticHash).toBeUndefined();
  await save(page,{...positive,revision_id:'canonical-next'});await generation(page,2);const next=await snapshot(page);
  expect(next.ledger[0]).toEqual(old.ledger[0]);expect(next.head.semanticHash.digest).toBe(digest);
});
test('actual transaction abort at staged head and quota failure retain complete accepted state on restart',async({page,context})=>{
  await enable(page);await save(page,positive);await generation(page,1);const before=await snapshot(page);
  await page.evaluate(()=>{
    const original=IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put=function(value,key){const request=original.call(this,value,key);if(Array.isArray(key)&&key.at(-1)==='head'){IDBObjectStore.prototype.put=original;request.addEventListener('success',()=>this.transaction.abort(),{once:true});}return request;};
  });
  const next={...positive,revision_id:'canonical-next',rule_pack_digest:'b'.repeat(64)};
  await save(page,next);await expect(status(page)).toContainText('INTERRUPTED');await page.close();
  const restarted=await context.newPage();await enable(restarted);expect(await snapshot(restarted)).toEqual(before);
  await restarted.evaluate(()=>Object.defineProperty(navigator.storage,'estimate',{value:async()=>({usage:100,quota:100}),configurable:true}));
  await save(restarted,next);await expect(status(restarted)).toContainText('QUOTA_EXCEEDED');expect(await snapshot(restarted)).toEqual(before);
  await restarted.evaluate(()=>Reflect.deleteProperty(navigator.storage,'estimate'));await save(restarted,next);await generation(restarted,2);
});
test('tampered stored semantic identity fails closed on reload',async({page})=>{
  await enable(page);await save(page,positive);await generation(page,1);const before=await snapshot(page);
  await page.evaluate(()=>new Promise<void>((resolve,reject)=>{
    const open=indexedDB.open('riskweft-local-c05',1);open.onerror=()=>reject(open.error);
    open.onsuccess=()=>{const db=open.result,tx=db.transaction('workspace','readwrite'),store=tx.objectStore('workspace'),key=['local-demo','project-c03','head'],get=store.get(key);
      get.onsuccess=()=>store.put({...get.result,semanticHash:{...get.result.semanticHash,digest:'0'.repeat(64)}},key);
      tx.oncomplete=()=>{db.close();resolve();};tx.onabort=()=>{db.close();reject(tx.error);};
    };
  }));
  await page.reload();await panel(page).getByRole('button',{name:'Enable local demo storage'}).click();await expect(status(page)).toContainText('INTEGRITY_MISMATCH');await expect(panel(page).getByRole('button',{name:'Commit revision locally'})).toBeDisabled();
  expect((await snapshot(page)).ledger).toEqual(before.ledger);
});

test('terminate actual writer target at staged-byte boundary and recover one complete state',async({page,context,browser})=>{
  await enable(page);await save(page,positive);await generation(page,1);const before=await snapshot(page);
  const next={...positive,revision_id:'canonical-terminated',rule_pack_digest:'b'.repeat(64)};
  const debuggerSession=await context.newCDPSession(page),browserSession=await browser.newBrowserCDPSession();
  const {targetInfo}=await debuggerSession.send('Target.getTargetInfo');
  await debuggerSession.send('Debugger.enable');
  await page.evaluate(()=>{
    const original=IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put=function(value,key){
      const request=original.call(this,value,key);
      if(Array.isArray(key)&&key.at(-1)==='head'){
        IDBObjectStore.prototype.put=original;
        request.addEventListener('success',function stagedHeadBeforeAcknowledgement(){debugger;},{once:true});
      }
      return request;
    };
  });
  await input(page).fill(JSON.stringify(next));
  const paused=new Promise<any>(resolve=>debuggerSession.once('Debugger.paused',resolve));
  const click=panel(page).getByRole('button',{name:'Commit revision locally'}).click().catch(()=>{});
  const event=await Promise.race([paused,new Promise<never>((_,reject)=>setTimeout(()=>reject(Error('Writer did not pause at staged head')),8000))]);
  expect(event.callFrames.some((frame:any)=>frame.functionName==='stagedHeadBeforeAcknowledgement')).toBe(true);
  const closed=page.waitForEvent('close');
  const termination=await browserSession.send('Target.closeTarget',{targetId:targetInfo.targetId});
  expect(termination.success).toBe(true);await closed;await click;await browserSession.detach();
  const restarted=await context.newPage();await enable(restarted);const recovered=await snapshot(restarted);
  if(recovered.head.generation===1)expect(recovered).toEqual(before);
  else{
    expect(recovered.head.generation).toBe(2);expect(recovered.ledger).toHaveLength(2);
    expect(recovered.ledger[0]).toEqual(before.ledger[0]);
    expect(recovered.head.revisionId).toBe(next.revision_id);
    expect(recovered.ledger[1].semanticHash).toEqual(recovered.head.semanticHash);
    expect(recovered.head.digest).toBe(createHash('sha256').update(recovered.head.text).digest('hex'));
  }
  await generation(restarted,recovered.head.generation);await expect(restarted.getByTestId('accepted-semantic-hash')).toHaveText(recovered.head.semanticHash.digest);
  console.log(JSON.stringify({scope:'C08 writer termination',staged_head_breakpoint:true,target_closed:true,recovered_generation:recovered.head.generation,receipt_count:recovered.ledger.length}));
});

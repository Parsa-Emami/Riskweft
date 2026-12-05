import {test,expect,chromium,type Page} from '@playwright/test';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {bundle,local,review,rules,draft,enable,save,snapshot,download,inspect,accepted} from '../../apps/web/tests/portable.spec';
import {history,selectRestore} from '../../apps/web/tests/history.spec';

const root='tests/fixtures/riskweft/C30/';
const f=JSON.parse(readFileSync(root+'positive.json','utf8'));
const n=JSON.parse(readFileSync(root+'negative.json','utf8'));
const scenario=JSON.parse(readFileSync('tests/scenarios/clone-to-value.json','utf8'));
const panel=(p:Page)=>p.getByRole('region',{name:'Revision comparison',exact:true});
const status=(p:Page)=>p.getByTestId('storage-status');
async function upload(p:Page,value:unknown){
  await p.getByLabel('Choose portable model').setInputFiles({name:'c30-model.json',mimeType:'application/json',buffer:Buffer.from(typeof value==='string'?value:JSON.stringify(value))});
}
async function compile(p:Page,attach:boolean){
  await rules(p).getByLabel('Rule pack JSON').fill(JSON.stringify(f.pack));
  await rules(p).getByRole('button',{name:'Compile rule pack'}).click();
  await expect(p.getByTestId('rule-status')).toContainText('Compiled 1 rules');
  if(attach){await rules(p).getByRole('button',{name:'Attach compiled digest'}).click();await expect(p.getByTestId('rule-status')).toContainText('Digest attached');}
}
async function evaluate(p:Page){
  await p.getByRole('button',{name:'Evaluate architecture'}).click();
  await expect(p.getByTestId('evaluation-status')).toContainText('Evaluation complete',{timeout:15000});
  await expect(p.getByTestId('evaluation-result')).toBeVisible();
}
async function compare(p:Page){
  await panel(p).getByLabel('Base revision').selectOption(f.boundary_revision);
  await panel(p).getByLabel('Target revision').selectOption(f.authenticated_revision);
  await panel(p).getByRole('button',{name:'Compare revisions'}).click();
  await expect(p.getByTestId('revision-change').filter({hasText:'authentication'})).toContainText(f.authentication);
  await panel(p).getByText('Comparison identity',{exact:true}).click();
  return await p.getByTestId('revision-diff-digest').innerText();
}
test('C30 candidate: continuous native workflow, detached transfer and local restore',async({page,context,browser})=>{
  test.setTimeout(150000);
  page.setDefaultTimeout(10000);page.setDefaultNavigationTimeout(15000);
  expect(scenario.steps.map((s:{id:string})=>s.id)).toEqual(['open_model','add_boundary','evaluate','inspect_threat','edit_flow','semantic_diff','export_bundle','import_clean_browser','restart_restore']);
  await page.goto('/');
  await expect(page.getByTestId('diagnostic-engine')).toHaveText('ENGINE_READY');
  await enable(page);
  await upload(page,f.initial);
  await expect(page.getByTestId('import-status')).toContainText('Imported as draft');
  await compile(page,true);
  await save(page,1);
  const first=JSON.parse(await draft(page).inputValue());
  const bounded={...first,revision_id:f.boundary_revision,trust_boundaries:[f.boundary],components:first.components.map((c:any)=>({...c,boundary_id:c.id==='client'?null:f.boundary.id}))};
  await draft(page).fill(JSON.stringify(bounded));
  await save(page,2);
  await evaluate(page);
  const finding=page.getByTestId('evaluation-finding');
  await expect(finding).toHaveCount(1);
  await expect(finding).toHaveAttribute('data-rule-id',f.expected_rule);
  const id=await finding.getAttribute('data-finding-id');
  const digest=await page.getByTestId('evaluation-digest').innerText();
  await evaluate(page);
  await expect(finding).toHaveAttribute('data-finding-id',id!);
  await expect(page.getByTestId('evaluation-digest')).toHaveText(digest);
  await finding.locator('summary').click();
  await expect(finding).toContainText('Suggested mitigation');
  await expect(finding.getByTestId('threat-inspector')).toBeVisible();
  await review(page).getByRole('button',{name:'Enable local demo reviews'}).click();
  await expect(page.getByTestId('triage-status')).toContainText('Review history loaded');
  await page.getByTestId('triage-row').first().getByRole('button').click();
  await review(page).getByLabel('Reviewer rationale').fill(f.rationale);
  await review(page).getByRole('button',{name:'Record review decision'}).click();
  await expect(page.getByTestId('review-sequence')).toHaveText('1');
  const authenticated={...bounded,revision_id:f.authenticated_revision,flows:bounded.flows.map((flow:any)=>flow.id==='request'?{...flow,authentication:f.authentication}:flow)};
  await draft(page).fill(JSON.stringify(authenticated));
  await evaluate(page);
  await expect(page.getByTestId('evaluation-summary')).toContainText('0 findings');
  await expect(page.getByTestId('review-timeline')).toContainText(f.rationale);
  await save(page,3);
  const hash=await page.getByTestId('accepted-semantic-hash').innerText();
  const diff=await compare(page);
  const before=await snapshot(page);
  await page.getByRole('button',{name:'Check runtime readiness'}).click();
  await expect(page.getByTestId('diagnostic-status')).toContainText('Readiness snapshot complete',{timeout:20000});
  await expect(page.getByTestId('diagnostic-storage')).toHaveText('STORAGE_READ_VERIFIED');
  await expect(page.getByTestId('diagnostic-crypto')).toHaveText('PROVIDER_READY');
  await expect(page.getByTestId('diagnostic-quota')).toHaveText('PROVIDER_READY');
  console.log('C30 checkpoint: source accepted and compared');
  const archiveBytes=await download(page,'Export project archive');
  const archiveDigest=JSON.parse(archiveBytes.toString()).integrity.digest;
  const bytes=await download(page,'Export portable report');
  const fingerprint=JSON.parse(bytes.toString()).integrity.digest;
  const fresh=await browser.newContext({acceptDownloads:true});
  try{
    const target=await fresh.newPage();target.setDefaultTimeout(10000);target.setDefaultNavigationTimeout(15000);await target.goto('/');await enable(target);
    const empty=await snapshot(target);
    const archivePanel=target.getByRole('region',{name:'Portable project archive',exact:true});
    async function inspectArchive(buffer:Buffer,digest:string){
      await archivePanel.getByLabel('Expected archive SHA-256 (optional)').fill(digest);
      await archivePanel.getByLabel('Project archive file').setInputFiles({name:'archive.json',mimeType:'application/json',buffer});
      await archivePanel.getByRole('button',{name:'Inspect project archive'}).click();
    }
    await inspectArchive(archiveBytes,archiveDigest);
    await expect(target.getByTestId('project-archive-counts')).toHaveText('3 retained revisions · 2 semantic comparisons · 1 retained review decisions');
    await expect(target.getByTestId('project-archive-head')).toHaveText(hash);
    await expect(target.getByTestId('project-archive-digest')).toHaveText(archiveDigest);
    await archivePanel.getByText(f.boundary_revision+' → '+f.authenticated_revision,{exact:true}).click();
    await expect(target.getByTestId('project-archive-diff').last()).toHaveText(diff);
    await expect(archivePanel).toContainText(f.authentication);
    await archivePanel.getByText('Retained review declarations',{exact:true}).click();
    await expect(archivePanel).toContainText(f.rationale);
    expect(await snapshot(target)).toEqual(empty);
    const tampered=JSON.parse(archiveBytes.toString());tampered.integrity.digest='0'.repeat(64);
    await inspectArchive(Buffer.from(JSON.stringify(tampered)),'');
    await expect(target.getByTestId('project-archive-status')).toContainText('INTEGRITY_MISMATCH');
    await expect(target.getByTestId('project-archive-result')).toHaveCount(0);
    const changed=JSON.parse(archiveBytes.toString()),payload=JSON.parse(changed.payload);
    const historical=JSON.parse(payload.historyText);historical.history.shift();
    payload.historyText=JSON.stringify(historical);changed.payload=JSON.stringify(payload);
    changed.integrity.digest=createHash('sha256').update(changed.integrity.algorithm+'\n'+changed.payload).digest('hex');
    await inspectArchive(Buffer.from(JSON.stringify(changed)),'');
    await expect(target.getByTestId('project-archive-status')).toContainText('INTEGRITY_MISMATCH');
    expect(await snapshot(target)).toEqual(empty);
    const forgedDiff=JSON.parse(archiveBytes.toString()),diffPayload=JSON.parse(forgedDiff.payload);diffPayload.diffText='[]';forgedDiff.payload=JSON.stringify(diffPayload);forgedDiff.integrity.digest=createHash('sha256').update(forgedDiff.integrity.algorithm+'\n'+forgedDiff.payload).digest('hex');
    await inspectArchive(Buffer.from(JSON.stringify(forgedDiff)),'');await expect(target.getByTestId('project-archive-status')).toContainText('INTEGRITY_MISMATCH');expect(await snapshot(target)).toEqual(empty);
    await accepted(target,bytes);
    await expect(target.getByTestId('bundle-semantic-digest')).toHaveText(hash);
    await expect(target.getByTestId('bundle-counts')).toContainText('1 retained review decisions');
    expect(await snapshot(target)).toEqual(empty);
    await bundle(target).getByLabel('Recovered draft revision ID').fill(f.recovered_revision);
    const recovered=await download(target,'Download recovered model draft');
    await upload(target,recovered.toString());await expect(target.getByTestId('import-status')).toContainText('Imported as draft');
    await save(target,1);
    await expect(target.getByTestId('accepted-semantic-hash')).toHaveText(hash);
    const persisted=await snapshot(target);
    await target.close();const reopened=await fresh.newPage();await reopened.goto('/');await enable(reopened);
    expect(await snapshot(reopened)).toEqual(persisted);
    // Detached review declarations are not imported local authority.
    await expect(reopened.getByTestId('review-sequence')).toHaveText('0');
  }finally{await fresh.close();}
  console.log('C30 checkpoint: detached transfer and negative integrity cases passed');
  const profile=await mkdtemp(join(tmpdir(),'riskweft-c30-'));
  const options={headless:true,acceptDownloads:true,timeout:15000,...(process.env.WEB_TEST_CHROMIUM?{executablePath:process.env.WEB_TEST_CHROMIUM,args:['--no-sandbox']}:{})};
  let restoredContext=await chromium.launchPersistentContext(profile,options);
  try{
    const target=await restoredContext.newPage();await target.goto('http://127.0.0.1:4173/');
    target.setDefaultTimeout(10000);target.setDefaultNavigationTimeout(15000);
    // A fresh profile has no workspace store until the real storage adapter initializes it.
    await enable(target);
    await expect(target.getByTestId('storage-generation')).toHaveText('0');
    const archivePanel=target.getByRole('region',{name:'Portable project archive',exact:true});
    async function inspectArchive(){
      await archivePanel.getByLabel('Project archive file').setInputFiles({name:'archive.json',mimeType:'application/json',buffer:archiveBytes});
      await archivePanel.getByRole('button',{name:'Inspect project archive'}).click();
      await expect(target.getByTestId('project-archive-counts')).toHaveText('3 retained revisions · 2 semantic comparisons · 1 retained review decisions');
    }
    await inspectArchive();
    const restoreButton=archivePanel.getByRole('button',{name:'Restore archive into empty local history'});
    await expect(restoreButton).toBeDisabled();
    await archivePanel.getByLabel('Restore confirmation').fill('RESTORE project-c03');
    const empty=await snapshot(target);
    expect(empty).toEqual({keys:[],values:[]});
    console.log('C30 checkpoint: clean persistent profile initialized');
    await target.evaluate(()=>Object.defineProperty(navigator.storage,'estimate',{configurable:true,value:async()=>({usage:100,quota:100})}));
    await restoreButton.click();await expect(target.getByTestId('project-archive-status')).toContainText('QUOTA_EXCEEDED');
    expect(await snapshot(target)).toEqual(empty);
    console.log('C30 checkpoint: quota rejection preserved empty history');
    await target.evaluate(()=>Reflect.deleteProperty(navigator.storage,'estimate'));
    await target.evaluate(()=>{const native=IDBObjectStore.prototype.put;IDBObjectStore.prototype.put=function(value,key){const req=native.call(this,value,key);if(Array.isArray(key)&&key[2]==='restored-archive-v1'){IDBObjectStore.prototype.put=native;req.addEventListener('success',()=>this.transaction.abort(),{once:true});}return req;};});
    await restoreButton.click();await expect(target.getByTestId('project-archive-status')).toContainText('INTERRUPTED');
    expect(await snapshot(target)).toEqual(empty);
    console.log('C30 checkpoint: native transaction abort preserved empty history');
    await restoreButton.click();
    await expect(target.getByTestId('project-archive-status')).toContainText('Restored 3 revisions');
    await enable(target);
    await expect(target.getByTestId('storage-generation')).toHaveText('3');
    console.log('C30 checkpoint: atomic restore accepted');
    await expect(target.getByTestId('accepted-semantic-hash')).toHaveText(hash);
    expect(await compare(target)).toBe(diff);
    const restored=await snapshot(target);
    const sourceRows=before.values.filter((_,i)=>before.keys[i][2]==='revision');
    const restoredRows=restored.values.filter((_,i)=>restored.keys[i][2]==='revision');
    expect(restoredRows).toEqual(sourceRows);
    const sourceLedger=before.values[before.keys.findIndex(k=>k[2]==='ledger')];
    const restoredLedger=restored.values[restored.keys.findIndex(k=>k[2]==='ledger')];
    expect(restoredLedger.map((r:any)=>r.operationId)).not.toEqual(sourceLedger.map((r:any)=>r.operationId));
    await inspectArchive();
    await archivePanel.getByLabel('Restore confirmation').fill('RESTORE project-c03');
    await restoreButton.click();
    await expect(target.getByTestId('project-archive-status')).toContainText('STALE_GENERATION');
    expect(await snapshot(target)).toEqual(restored);
    await restoredContext.close();
    restoredContext=await chromium.launchPersistentContext(profile,options);
    const restarted=await restoredContext.newPage();restarted.setDefaultTimeout(10000);restarted.setDefaultNavigationTimeout(15000);await restarted.goto('http://127.0.0.1:4173/');await enable(restarted);
    expect(await snapshot(restarted)).toEqual(restored);
    expect(await compare(restarted)).toBe(diff);
    await expect(restarted.getByTestId('review-sequence')).toHaveText('0');
    const detached=restarted.getByRole('region',{name:'Portable project archive',exact:true});
    await detached.getByRole('button',{name:'Load saved project archive'}).click();
    await expect(restarted.getByTestId('project-archive-counts')).toHaveText('3 retained revisions · 2 semantic comparisons · 1 retained review decisions');
    await expect(restarted.getByTestId('project-archive-digest')).toHaveText(archiveDigest);
    await detached.getByText('Retained review declarations',{exact:true}).click();
    await expect(detached).toContainText(f.rationale);
    expect(await snapshot(restarted)).toEqual(restored);
    console.log('C30 checkpoint: new Chromium process recovered archive and review declarations');
  }finally{await restoredContext.close();await rm(profile,{recursive:true,force:true});}
  expect(await snapshot(page)).toEqual(before);
  await page.close();
  const next=await context.newPage();next.setDefaultTimeout(10000);next.setDefaultNavigationTimeout(15000);await next.goto('/');await enable(next);
  await expect(next.getByTestId('storage-generation')).toHaveText('3');
  await expect(next.getByTestId('accepted-semantic-hash')).toHaveText(hash);
  expect(await snapshot(next)).toEqual(before);
  expect(await compare(next)).toBe(diff);
  await compile(next,false);await evaluate(next);
  await review(next).getByRole('button',{name:'Enable local demo reviews'}).click();
  await expect(next.getByTestId('review-sequence')).toHaveText('1');
  await selectRestore(next,f.boundary_revision,f.restored_revision);
  await expect(status(next)).toContainText('Restored revision staged');
  expect(await snapshot(next)).toEqual(before);
  await save(next,4);
  await evaluate(next);await expect(next.getByTestId('evaluation-finding')).toHaveAttribute('data-finding-id',id!);
  console.log(JSON.stringify({scope:'C30 candidate; detached full revision archive and local recovery',archiveDigest,fingerprint,diff,semantic_hash:hash,fixture_sha256:Object.fromEntries(['positive.json','negative.json'].map(name=>[name,createHash('sha256').update(readFileSync(root+name)).digest('hex')]))}));
});
test('C30 candidate: malformed import and unavailable native storage leave accepted bytes unchanged',async({page})=>{
  test.setTimeout(60000);page.setDefaultTimeout(10000);page.setDefaultNavigationTimeout(15000);
  await page.goto('/');await enable(page);
  await upload(page,f.initial);await expect(page.getByTestId('import-status')).toContainText('Imported as draft');
  await save(page,1);const before=await snapshot(page),text=await draft(page).inputValue();
  await upload(page,n.malformed_json);await expect(page.getByTestId('import-status')).toContainText(n.invalid_model_code);
  await expect(draft(page)).toHaveValue(text);expect(await snapshot(page)).toEqual(before);
  await page.evaluate(()=>{const d=Object.getOwnPropertyDescriptor(globalThis,'indexedDB');Object.defineProperty(globalThis,'__c30Restore',{configurable:true,value:()=>{if(d)Object.defineProperty(globalThis,'indexedDB',d);else Reflect.deleteProperty(globalThis,'indexedDB');}});Object.defineProperty(globalThis,'indexedDB',{configurable:true,value:undefined});});
  try{await local(page).getByRole('button',{name:'Recover accepted revision'}).click();await expect(status(page)).toContainText(n.provider_code);}
  finally{await page.evaluate(()=>Reflect.get(globalThis,'__c30Restore')());}
  expect(await snapshot(page)).toEqual(before);
});

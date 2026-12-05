import {test,expect,type Page,type Locator} from '@playwright/test';
import {readFileSync} from 'node:fs';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {bundle,local,review,rules,draft,snapshot} from '../../apps/web/tests/portable.spec';
import {history} from '../../apps/web/tests/history.spec';
import {previousFixture} from '../../scripts/c33-previous-fixture.mjs';

const root='tests/fixtures/riskweft/C33/',f=JSON.parse(readFileSync(root+'positive.json','utf8')),n=JSON.parse(readFileSync(root+'negative.json','utf8'));
const editor=(p:Page)=>p.getByRole('region',{name:'Architecture editor'}),components=(p:Page)=>editor(p).getByRole('region',{name:'Components',exact:true}),flows=(p:Page)=>editor(p).getByRole('region',{name:'Data flows',exact:true}),boundaries=(p:Page)=>editor(p).getByRole('region',{name:'Trust boundaries',exact:true});
const archive=(p:Page)=>p.getByRole('region',{name:'Portable project archive',exact:true}),comparison=(p:Page)=>p.getByRole('region',{name:'Revision comparison',exact:true});
const btn=(p:Page,name:string)=>p.getByRole('button',{name,exact:true});
const hashes=()=>Object.fromEntries(['positive.json','negative.json','README.md'].map(name=>[root+name,createHash('sha256').update(readFileSync(root+name)).digest('hex')]));
async function key(p:Page,target:Locator,k='Enter'){await expect(target).toBeEnabled();await target.focus();await expect(target).toBeFocused();await p.keyboard.press(k);}
async function text(p:Page,target:Locator,value:string){await target.focus();await p.keyboard.press('ControlOrMeta+a');if(value)await p.keyboard.insertText(value);else await p.keyboard.press('Backspace');await expect(target).toHaveValue(value);}
async function choose(p:Page,target:Locator,value:string){
 const index=await target.evaluate((node,v)=>Array.from((node as HTMLSelectElement).options).findIndex(o=>o.value===v),value);expect(index).toBeGreaterThanOrEqual(0);
 await target.focus();await p.keyboard.press('Home');for(let i=0;i<index;i++)await p.keyboard.press('ArrowDown');await expect(target).toHaveValue(value);
}
async function file(p:Page,target:Locator,bytes:Buffer){
 // Browser automation supplies the OS file chooser selection; focus and
 // activation of the real file input are keyboard actions, not pointer clicks.
 const waiting=p.waitForEvent('filechooser');await key(p,target);const chooser=await waiting;await chooser.setFiles({name:'c33-fixture.json',mimeType:'application/json',buffer:bytes});
}
async function download(p:Page,name:string){const waiting=p.waitForEvent('download');await key(p,btn(p,name));const result=await waiting;return readFile((await result.path())!);}
async function enable(p:Page){await key(p,btn(p,'Enable local demo storage'));await expect(btn(p,'Commit revision locally')).toBeEnabled();}
async function save(p:Page,generation:number){await key(p,btn(p,'Commit revision locally'));await expect(p.getByTestId('storage-generation')).toHaveText(String(generation));}
async function compile(p:Page,attach=true){await text(p,rules(p).getByLabel('Rule pack JSON'),JSON.stringify(f.pack));await key(p,btn(p,'Compile rule pack'));await expect(p.getByTestId('rule-status')).toContainText('Compiled 1 rules');if(attach){await key(p,btn(p,'Attach compiled digest'));await expect(p.getByTestId('rule-status')).toContainText('Digest attached');}}
async function evaluate(p:Page){await key(p,btn(p,'Evaluate architecture'));await expect(p.getByTestId('evaluation-status')).toContainText('Evaluation complete',{timeout:15000});}
async function rename(p:Page,id:string){await text(p,editor(p).getByLabel('Draft revision ID'),id);await key(p,btn(p,'Set revision ID'));await expect.poll(async()=>JSON.parse(await draft(p).inputValue()).revision_id).toBe(id);}
async function compare(p:Page){await choose(p,comparison(p).getByLabel('Base revision'),f.boundary_revision);await choose(p,comparison(p).getByLabel('Target revision'),f.authenticated_revision);await key(p,btn(p,'Compare revisions'));await expect(p.getByTestId('revision-change').filter({hasText:'authentication'})).toContainText(f.authentication);await key(p,comparison(p).getByText('Comparison identity',{exact:true}));return p.getByTestId('revision-diff-digest').innerText();}
async function reflow(p:Page){const info=await p.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth,offenders:[...document.querySelectorAll('main *')].filter(el=>el.getBoundingClientRect().right>innerWidth+1).slice(0,10).map(el=>({tag:el.tagName,cls:String(el.className).slice(0,80),right:el.getBoundingClientRect().right}))}));expect(info.scroll,JSON.stringify(info)).toBeLessThanOrEqual(info.width);}
async function ready(p:Page,origin='/'){p.setDefaultTimeout(12000);p.setDefaultNavigationTimeout(15000);await p.goto(origin);await expect(p.getByTestId('diagnostic-engine')).toHaveText('ENGINE_READY');}
async function inspectReport(p:Page,bytes:Buffer,digest=''){await text(p,bundle(p).getByLabel('Expected report SHA-256 (optional)'),digest);await file(p,bundle(p).getByLabel('Report file'),bytes);await key(p,btn(p,'Inspect portable report'));}
async function inspectArchive(p:Page,bytes:Buffer,digest=''){await text(p,archive(p).getByLabel('Expected archive SHA-256 (optional)'),digest);await file(p,archive(p).getByLabel('Project archive file'),bytes);await key(p,btn(p,'Inspect project archive'));}
async function tabTo(p:Page,target:Locator,max=150){for(let i=0;i<max;i++){if(await target.evaluate(el=>document.activeElement===el))return;await p.keyboard.press('Tab');}throw Error('Target is not reachable by sequential keyboard navigation');}

for(const viewport of f.viewports as {width:number;height:number}[]){
 test('C33 complete keyboard/table reference workflow at '+viewport.width+' CSS px',async({page,browser,context})=>{
  test.setTimeout(120000);await page.setViewportSize(viewport);await ready(page);await enable(page);
  await file(page,page.getByLabel('Choose portable model'),Buffer.from(JSON.stringify(f.initial)));await expect(page.getByTestId('import-status')).toContainText('Imported as draft');await compile(page);await save(page,1);
  const skip=page.getByRole('link',{name:'Skip diagram to table editor'});await page.locator('body').focus();await tabTo(page,skip);await page.keyboard.press('Enter');await expect(editor(page).getByRole('heading',{name:'Architecture editor'})).toBeFocused();
  for(const [panel,name] of [[components(page),'Current components'],[flows(page),'Current data flows'],[boundaries(page),'Current trust boundaries']] as const){const table=panel.getByRole('table');await expect(table).toHaveAccessibleName(name);await expect(table.getByRole('columnheader',{name:'ID',exact:true})).toHaveCount(1);}
  await expect(boundaries(page).getByRole('table')).toContainText('No entries');
  await rename(page,f.boundary_revision);await text(page,boundaries(page).getByLabel('Boundary ID'),f.boundary.id);await key(page,btn(page,'Create boundary'));
  await expect(boundaries(page).getByLabel('Choose boundary')).toBeFocused();
  for(const id of ['api','store']){await key(page,components(page).getByRole('button',{name:'Edit component '+id}),'F2');await expect(components(page).getByLabel('Choose component')).toBeFocused();await choose(page,components(page).getByLabel('Trust boundary'),f.boundary.id);await key(page,btn(page,'Update component'));}
  await expect(boundaries(page).getByRole('table')).toContainText('api, store');await save(page,2);await evaluate(page);
  const finding=page.getByTestId('evaluation-finding');await expect(finding).toHaveCount(1);await expect(finding).toHaveAttribute('data-rule-id',f.expected_rule);const findingId=await finding.getAttribute('data-finding-id'),digest=await page.getByTestId('evaluation-digest').innerText();
  // Keyboard layout controls are a projection only: preserve semantic facts
  // and the accepted revision while the actual Workers reproduce the digest.
  const acceptedBefore=await snapshot(page);await key(page,components(page).getByRole('button',{name:'Edit component api'}));await key(page,btn(page,'Move component right'));await expect(page.getByTestId('editor-status')).toContainText('Layout updated');
  await evaluate(page);await expect(page.getByTestId('evaluation-digest')).toHaveText(digest);await expect(finding).toHaveAttribute('data-finding-id',findingId!);expect(await snapshot(page)).toEqual(acceptedBefore);
  await key(page,finding.locator('summary'));await expect(finding.getByTestId('threat-inspector')).toBeVisible();await expect(finding).toContainText('Suggested mitigation');
  await key(page,btn(page,'Enable local demo reviews'));await expect(page.getByTestId('triage-status')).toContainText('Review history loaded');await key(page,page.getByTestId('triage-row').first().getByRole('button'));await text(page,review(page).getByLabel('Reviewer rationale'),f.rationale);await key(page,btn(page,'Record review decision'));await expect(page.getByTestId('review-sequence')).toHaveText('1');
  await rename(page,f.authenticated_revision);await key(page,flows(page).getByRole('button',{name:'Edit flow request'}),'F2');await expect(flows(page).getByLabel('Choose flow')).toBeFocused();await text(page,flows(page).getByLabel('Flow authentication'),f.authentication);await key(page,btn(page,'Update flow'));await evaluate(page);await expect(page.getByTestId('evaluation-summary')).toContainText('0 findings');await expect(page.getByTestId('review-timeline')).toContainText(f.rationale);await save(page,3);
  const hash=await page.getByTestId('accepted-semantic-hash').innerText(),diff=await compare(page),before=await snapshot(page);
  const reportBytes=await download(page,'Export portable report'),archiveBytes=await download(page,'Export project archive');await reflow(page);
  const fresh=await browser.newContext({viewport,acceptDownloads:true});try{
   const target=await fresh.newPage();await ready(target,'http://127.0.0.1:4173/');await enable(target);const empty=await snapshot(target);expect(empty).toEqual({keys:[],values:[]});
   await inspectReport(target,reportBytes,JSON.parse(reportBytes.toString()).integrity.digest);await expect(target.getByTestId('bundle-result')).toContainText('unsigned-untrusted');await expect(target.getByTestId('bundle-semantic-digest')).toHaveText(hash);expect(await snapshot(target)).toEqual(empty);
   await inspectArchive(target,archiveBytes,JSON.parse(archiveBytes.toString()).integrity.digest);await expect(target.getByTestId('project-archive-counts')).toHaveText('3 retained revisions · 2 semantic comparisons · 1 retained review decisions');await expect(target.getByTestId('project-archive-head')).toHaveText(hash);
   await key(target,archive(target).getByText(f.boundary_revision+' → '+f.authenticated_revision,{exact:true}));await expect(target.getByTestId('project-archive-diff').last()).toHaveText(diff);
   await text(target,archive(target).getByLabel('Restore confirmation'),'RESTORE project-c03');await key(target,btn(target,'Restore archive into empty local history'));await expect(target.getByTestId('project-archive-status')).toContainText('Restored 3 revisions');await enable(target);await expect(target.getByTestId('accepted-semantic-hash')).toHaveText(hash);expect(await compare(target)).toBe(diff);
   const restored=await snapshot(target);expect(restored.values.filter((_,i)=>restored.keys[i][2]==='revision')).toEqual(before.values.filter((_,i)=>before.keys[i][2]==='revision'));
   await target.reload();await enable(target);expect(await snapshot(target)).toEqual(restored);await key(target,btn(target,'Load saved project archive'));await expect(target.getByTestId('project-archive-head')).toHaveText(hash);await expect(target.getByTestId('review-sequence')).toHaveText('0');await reflow(target);
  }finally{await fresh.close();}
  expect(await snapshot(page)).toEqual(before);
  await page.reload();await enable(page);expect(await snapshot(page)).toEqual(before);await compile(page,false);
  await choose(page,history(page).getByLabel('Restore source'),f.boundary_revision);await text(page,history(page).getByLabel('New restore revision ID'),f.restored_revision);await key(page,btn(page,'Stage restored revision'));await expect(page.getByTestId('storage-status')).toContainText('Restored revision staged');expect(await snapshot(page)).toEqual(before);await save(page,4);await evaluate(page);await expect(page.getByTestId('evaluation-finding')).toHaveAttribute('data-finding-id',findingId!);await reflow(page);
  console.log(JSON.stringify({scope:'C33 keyboard reference workflow',passed:true,viewport,semantic_hash:hash,diff,layout_invariant:true,retained_review:true,archive_restore:true,restart:true,keyboard_file_chooser:true,fixture_sha256:hashes()}));
 });
}

test('C33 invalid/empty, cancelled native Worker, provider outage, stale and replayed revisions preserve authority',async({page,context})=>{
 test.setTimeout(90000);await page.setViewportSize({width:360,height:800});await ready(page);await enable(page);await file(page,page.getByLabel('Choose portable model'),Buffer.from(JSON.stringify(f.initial)));await expect(page.getByTestId('import-status')).toContainText('Imported as draft');await compile(page);await save(page,1);
 const accepted=await snapshot(page),model=await draft(page).inputValue();
 await file(page,page.getByLabel('Choose portable model'),Buffer.from(n.malformed));await expect(page.getByTestId('import-status')).toContainText(n.expected.invalid);await expect(draft(page)).toHaveValue(model);expect(await snapshot(page)).toEqual(accepted);
 await text(page,draft(page),n.malformed);await expect(page.getByTestId('editor-status')).toHaveAttribute('role','alert');await expect(page.getByTestId('editor-status')).toContainText(n.expected.invalid);
 const empty={...JSON.parse(model),revision_id:'c33-empty',components:[],flows:[],trust_boundaries:[],layout:{}};await text(page,draft(page),JSON.stringify(empty));await expect(components(page).getByRole('table')).toContainText('No entries');await evaluate(page);await expect(page.getByTestId('evaluation-result')).toContainText('No matching risk indicators');expect(await snapshot(page)).toEqual(accepted);
 await text(page,draft(page),model);
 // Actual browser Worker is created, then its response is stalled to exercise cancellation.
 await page.evaluate(()=>{const Native=window.Worker;let once=true;window.Worker=class extends Native{constructor(url:URL|string,options?:WorkerOptions){super(url,options);if(options?.name==='riskweft-evaluation'&&once){once=false;this.postMessage=()=>{document.documentElement.dataset.c33Stalled='yes';};}}};});
 const created=page.waitForEvent('worker',{predicate:w=>w.url().includes('/evaluate-')});await key(page,btn(page,'Evaluate architecture'));const worker=await created;await expect(page.locator('html')).toHaveAttribute('data-c33-stalled','yes');let closed=false;worker.on('close',()=>{closed=true;});await key(page,btn(page,'Cancel evaluation'));await expect(page.getByTestId('evaluation-status')).toContainText(n.expected.cancel);await expect.poll(()=>closed).toBe(true);await expect(page.getByTestId('evaluation-result')).toHaveCount(0);expect(await snapshot(page)).toEqual(accepted);await evaluate(page);
 await page.evaluate(()=>{const d=Object.getOwnPropertyDescriptor(globalThis,'indexedDB');Object.defineProperty(globalThis,'__c33Restore',{configurable:true,value:()=>{if(d)Object.defineProperty(globalThis,'indexedDB',d);else Reflect.deleteProperty(globalThis,'indexedDB');}});Object.defineProperty(globalThis,'indexedDB',{configurable:true,value:undefined});});
 try{await key(page,btn(page,'Recover accepted revision'));await expect(page.getByTestId('storage-status')).toContainText(n.expected.provider);}finally{await page.evaluate(()=>Reflect.get(globalThis,'__c33Restore')());}
 expect(await snapshot(page)).toEqual(accepted);await enable(page);await key(page,btn(page,'Commit revision locally'));await expect(page.getByTestId('storage-status')).toContainText(n.expected.replay);expect(await snapshot(page)).toEqual(accepted);
 const winner=await context.newPage();await ready(winner);await enable(winner);await rename(winner,'c33-winner');await save(winner,2);const latest=await snapshot(winner);
 await rename(page,'c33-stale');await key(page,btn(page,'Commit revision locally'));await expect(page.getByTestId('storage-status')).toContainText(n.expected.stale);expect(await snapshot(page)).toEqual(latest);
 await key(page,btn(page,'Revoke local session'));await expect(btn(page,'Commit revision locally')).toBeDisabled();await enable(page);expect(await snapshot(page)).toEqual(latest);await reflow(page);
 console.log(JSON.stringify({scope:'C33 native failure recovery',passed:true,invalid:true,empty:true,worker_cancelled:true,provider_outage:true,stale_replay_rejected:true,revoked_session_disabled:true,accepted_bytes_preserved:true,fixture_sha256:hashes()}));
});

test('C33 actual previous-milestone data/report/archive compatibility and untrusted negative imports',async({page,browser})=>{
 test.setTimeout(90000);await page.setViewportSize({width:360,height:800});const old=await previousFixture();await ready(page);await enable(page);
 await file(page,page.getByLabel('Choose portable model'),Buffer.from(old.model));await expect(page.getByTestId('import-status')).toContainText('Imported as draft');await save(page,1);await expect(page.getByTestId('accepted-semantic-hash')).toHaveText(old.head);const before=await snapshot(page);
 const bytes=Buffer.from(old.report),envelope=JSON.parse(old.report);
 const tampered={...envelope,integrity:{...envelope.integrity,digest:(envelope.integrity.digest[0]==='0'?'1':'0')+envelope.integrity.digest.slice(1)}};
 for(const [value,code] of [[tampered,n.expected.tampered],[{format:envelope.format,schema_version:envelope.schema_version,integrity:envelope.integrity},n.expected.missing],[{...envelope,signer:'untrusted'},n.expected.signer]] as const){
  await inspectReport(page,Buffer.from(JSON.stringify(value)));await expect(page.getByTestId('bundle-status')).toContainText(code);await expect(page.getByTestId('bundle-result')).toHaveCount(0);expect(await snapshot(page)).toEqual(before);
 }
 for(let i=0;i<2;i++){await inspectReport(page,bytes,old.reportDigest);await expect(page.getByTestId('bundle-result')).toContainText('unsigned-untrusted');await expect(page.getByTestId('bundle-semantic-digest')).toHaveText(old.head);expect(await snapshot(page)).toEqual(before);}
 const fresh=await browser.newContext({viewport:{width:1440,height:900},acceptDownloads:true});try{
  const target=await fresh.newPage();await ready(target,'http://127.0.0.1:4173/');await enable(target);await inspectArchive(target,Buffer.from(old.archive),old.archiveDigest);await expect(target.getByTestId('project-archive-counts')).toHaveText('2 retained revisions · 1 semantic comparisons · 1 retained review decisions');await expect(target.getByTestId('project-archive-head')).toHaveText(old.head);
  await text(target,archive(target).getByLabel('Restore confirmation'),'RESTORE project-c03');await key(target,btn(target,'Restore archive into empty local history'));await expect(target.getByTestId('project-archive-status')).toContainText('Restored 2 revisions');await enable(target);
  const stored=await snapshot(target);expect(stored.values.filter((_,i)=>stored.keys[i][2]==='revision')).toEqual(old.history);await expect(target.getByTestId('review-sequence')).toHaveText('0');
  await target.reload();await enable(target);expect(await snapshot(target)).toEqual(stored);await key(target,btn(target,'Load saved project archive'));await expect(target.getByTestId('project-archive-digest')).toHaveText(old.archiveDigest);await key(target,archive(target).getByText('Retained review declarations',{exact:true}));await expect(archive(target)).toContainText(f.previous.review);await reflow(target);
 }finally{await fresh.close();}
 expect(await snapshot(page)).toEqual(before);
 console.log(JSON.stringify({scope:'C33 previous milestone compatibility',passed:true,previous_commit:old.previous_commit,previous_tree:old.previous_tree,previous_fixture_sha256:old.previous_fixture_sha256,model_sha256:old.model_sha256,report_sha256:old.report_sha256,archive_sha256:old.archive_sha256,head:old.head,untrusted_replay_detached:true,previous_archive_restored:true,fixture_sha256:hashes()}));
});

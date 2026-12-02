import {test,expect,type Page} from '@playwright/test';
import {readFileSync} from 'node:fs';
const {revision}=JSON.parse(readFileSync('tests/fixtures/riskweft/C11/positive.json','utf8'));
const editor=(p:Page)=>p.getByRole('region',{name:'Architecture editor'}),components=(p:Page)=>editor(p).getByRole('region',{name:'Components',exact:true}),flows=(p:Page)=>editor(p).getByRole('region',{name:'Data flows',exact:true}),input=(p:Page)=>p.getByLabel('Bootstrap architecture revision JSON'),status=(p:Page)=>p.getByTestId('editor-status');
const draft=async(p:Page)=>JSON.parse(await input(p).inputValue());
async function assertNarrow(p:Page){const actual=await p.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth,offenders:[...document.querySelectorAll('body *')].filter(el=>el.getBoundingClientRect().right>innerWidth+1&&getComputedStyle(el).position!=='absolute').slice(0,12).map(el=>({tag:el.tagName,cls:el.className,text:el.textContent?.slice(0,70),right:el.getBoundingClientRect().right}))}));expect(actual.scroll,JSON.stringify(actual)).toBeLessThanOrEqual(actual.width);}
async function ready(p:Page){await p.goto('/');await expect(p.getByTestId('engine-state')).toContainText('ready:');}
async function inspect(p:Page){await expect(p.getByRole('button',{name:'Inspect revision'})).toBeEnabled();await p.getByRole('button',{name:'Inspect revision'}).click();await expect(p.getByTestId('semantic-hash')).toBeVisible();}
test('keyboard editor creates all component kinds and updates owner and membership',async({page})=>{
  await ready(page);const panel=components(page);
  for(const kind of ['external-actor','process','data-store']){
    await panel.getByLabel('Component ID').fill('new-'+kind);await panel.getByLabel('Component kind').selectOption(kind);await panel.getByLabel('Component name').fill('New '+kind);await panel.getByLabel('Component owner').fill('Platform');await panel.getByLabel('Trust boundary').selectOption('service');
    await panel.getByRole('button',{name:'Create component'}).focus();await page.keyboard.press('Enter');await expect(status(page)).toContainText('Draft updated');await expect(panel.getByRole('table')).toContainText('new-'+kind);await panel.getByRole('button',{name:'New component',exact:true}).click();
  }
  expect((await draft(page)).components.filter((x:any)=>x.id.startsWith('new-')).map((x:any)=>x.kind)).toEqual(['external-actor','process','data-store']);
  await panel.getByLabel('Choose component').selectOption('new-process');await panel.getByLabel('Component owner').fill('New owner');await panel.getByLabel('Trust boundary').selectOption('');await panel.getByRole('button',{name:'Update component'}).click();
  expect((await draft(page)).components.find((x:any)=>x.id==='new-process')).toMatchObject({owner:'New owner',boundary_id:null});
});
test('rename updates both endpoints, duplicate and dependency rejection preserve draft',async({page})=>{
  await ready(page);const panel=components(page);
  await panel.getByLabel('Choose component').selectOption('api');await panel.getByLabel('Component ID').fill('gateway');await panel.getByRole('button',{name:'Update component'}).click();
  const changed=await draft(page);expect(changed.flows).toEqual([{id:'request',source_id:'client',target_id:'gateway'},{id:'persist',source_id:'gateway',target_id:'store'}]);
  await panel.getByLabel('Component ID').fill('client');await panel.getByRole('button',{name:'Update component'}).click();await expect(status(page)).toContainText('DUPLICATE_ID');expect(await draft(page)).toEqual(changed);
  await panel.getByRole('button',{name:'Delete component'}).click();await expect(status(page)).toContainText('DEPENDENT_FLOWS');expect(await draft(page)).toEqual(changed);
  for(const id of ['request','persist']){await flows(page).getByLabel('Choose flow').selectOption(id);await flows(page).getByRole('button',{name:'Delete flow'}).click();}
  await panel.getByLabel('Choose component').selectOption('gateway');await panel.getByRole('button',{name:'Delete component'}).click();expect((await draft(page)).components.map((x:any)=>x.id)).toEqual(['client','store']);
});
test('flow create and update endpoints, protocol, auth and classification then delete',async({page})=>{
  await ready(page);const panel=flows(page);
  await panel.getByLabel('Flow ID').fill('events');await panel.getByLabel('Source component').selectOption('api');await panel.getByLabel('Target component').selectOption('store');await panel.getByLabel('Flow protocol').fill('HTTPS');await panel.getByLabel('Flow authentication').fill('mTLS');await panel.getByLabel('Flow data classification').fill('private');await panel.getByRole('button',{name:'Create flow'}).click();
  expect((await draft(page)).flows.at(-1)).toEqual({id:'events',source_id:'api',target_id:'store',protocol:'HTTPS',authentication:'mTLS',data_classification:'private'});
  await panel.getByLabel('Flow ID').fill('events-v2');await panel.getByLabel('Source component').selectOption('client');await panel.getByLabel('Flow authentication').fill('');await panel.getByRole('button',{name:'Update flow'}).click();expect((await draft(page)).flows.at(-1)).toEqual({id:'events-v2',source_id:'client',target_id:'store',protocol:'HTTPS',data_classification:'private'});
  await panel.getByRole('button',{name:'Delete flow'}).click();expect((await draft(page)).flows).toEqual(revision.flows);
});
test('import syncs editor, semantic edits change Worker hash and explicit commits retain old revision',async({page,context})=>{
  const writes:string[]=[];context.on('request',r=>{if(r.method()!=='GET')writes.push(r.url());});await ready(page);
  await page.getByLabel('Choose portable model').setInputFiles({name:'editor.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({...revision,revision_id:'import-editor'}))});await expect(page.getByTestId('import-status')).toContainText('Imported as draft');
  const storage=page.getByRole('region',{name:'Local storage'});await storage.getByRole('button',{name:'Enable local demo storage'}).click();await storage.getByRole('button',{name:'Commit revision locally'}).click();await expect(page.getByTestId('storage-generation')).toHaveText('1');
  await inspect(page);const oldHash=await page.getByTestId('semantic-hash').innerText();
  await components(page).getByLabel('Choose component').selectOption('api');await components(page).getByLabel('Component name').fill('Gateway');await components(page).getByRole('button',{name:'Update component'}).click();
  await expect(page.getByTestId('storage-generation')).toHaveText('1');await inspect(page);expect(await page.getByTestId('semantic-hash').innerText()).not.toBe(oldHash);
  await editor(page).getByLabel('Draft revision ID').fill('editor-next');await editor(page).getByRole('button',{name:'Set revision ID'}).click();await storage.getByRole('button',{name:'Commit revision locally'}).click();await expect(page.getByTestId('storage-generation')).toHaveText('2');
  await page.reload();await storage.getByRole('button',{name:'Enable local demo storage'}).click();await expect(page.getByTestId('storage-generation')).toHaveText('2');await expect(components(page).getByLabel('Choose component')).toContainText('Gateway');
  await storage.getByLabel('Retained revision').selectOption('import-editor');await storage.getByRole('button',{name:'Load retained revision as draft'}).click();await expect.poll(async()=>(await draft(page)).revision_id).toBe('import-editor');expect((await draft(page)).components).toEqual(revision.components);await expect(page.getByTestId('storage-generation')).toHaveText('2');expect(writes).toEqual([]);
});
test('360px invalid, empty and stopped engine states stay explicit and keyboard-accessible',async({page})=>{
  await page.setViewportSize({width:360,height:800});await ready(page);
  await input(page).fill('{');await expect(status(page)).toContainText('INVALID_JSON');await expect(components(page)).toHaveCount(0);
  await input(page).fill(JSON.stringify({...revision,components:[],flows:[],layout:{}}));await expect(components(page)).toContainText('No components');await expect(flows(page).getByRole('button',{name:'Create flow'})).toBeDisabled();
  await page.getByRole('button',{name:'Stop engine'}).click();await expect(page.getByTestId('editor-engine-status')).toContainText('not ready');
  await components(page).getByLabel('Component ID').fill('first');await components(page).getByRole('button',{name:'Create component'}).focus();await page.keyboard.press('Enter');await expect(status(page)).toContainText('Draft updated');await expect(page.getByRole('button',{name:'Inspect revision'})).toBeDisabled();
  await assertNarrow(page);
  await page.getByRole('button',{name:'Start engine'}).click();await inspect(page);await expect(page.getByTestId('topology-result')).toContainText('1 components');
});
test('HTML sentinel remains inert in form and rendered option, including narrow viewport',async({page})=>{
  await page.setViewportSize({width:360,height:800});await ready(page);
  const sentinel='<img src=x onerror=globalThis.riskweftSentinel=1>';
  await components(page).getByLabel('Component ID').fill('sentinel');await components(page).getByLabel('Component name').fill(sentinel);await components(page).getByRole('button',{name:'Create component'}).click();
  await expect(components(page).getByLabel('Choose component')).toContainText(sentinel);expect((await draft(page)).components.at(-1).name).toBe(sentinel);expect(await page.locator('img[src="x"]').count()).toBe(0);expect(await page.evaluate(()=>Object.hasOwn(globalThis,'riskweftSentinel'))).toBe(false);
  await assertNarrow(page);
});
test('invalid import and cancelled Worker do not replace editor draft',async({page})=>{
  await ready(page);await components(page).getByLabel('Choose component').selectOption('api');await components(page).getByLabel('Component name').fill('Edited');await components(page).getByRole('button',{name:'Update component'}).click();const before=await draft(page);
  await page.getByLabel('Choose portable model').setInputFiles({name:'bad.json',mimeType:'application/json',buffer:Buffer.from('{')});await expect(page.getByTestId('import-status')).toContainText('INVALID_JSON');expect(await draft(page)).toEqual(before);
  await page.evaluate(()=>{const Native=window.Worker;window.Worker=class extends Native{constructor(url:URL|string,options?:WorkerOptions){super(url,options);if(options?.name==='riskweft-import')this.postMessage=()=>{document.documentElement.dataset.editorStall='yes';};}};});
  await page.getByLabel('Choose portable model').setInputFiles({name:'editor.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(revision))});await expect(page.locator('html')).toHaveAttribute('data-editor-stall','yes');await page.getByRole('button',{name:'Cancel model import'}).click();await expect(page.getByTestId('import-status')).toContainText('IMPORT_CANCELLED');expect(await draft(page)).toEqual(before);
});
test('unavailable IndexedDB fails explicitly and leaves local editor draft untouched at 360px',async({page})=>{
  await page.setViewportSize({width:360,height:800});await ready(page);
  await page.evaluate(()=>Object.defineProperty(window,'indexedDB',{value:undefined,configurable:true}));
  await components(page).getByLabel('Choose component').selectOption('api');await components(page).getByLabel('Component name').fill('Offline draft');await components(page).getByRole('button',{name:'Update component'}).click();const before=await draft(page);
  const storage=page.getByRole('region',{name:'Local storage'});await storage.getByRole('button',{name:'Enable local demo storage'}).click();await expect(page.getByTestId('storage-status')).toContainText('PROVIDER_UNAVAILABLE');await expect(storage.getByRole('button',{name:'Commit revision locally'})).toBeDisabled();expect(await draft(page)).toEqual(before);await assertNarrow(page);
});

test('asynchronous storage recovery cannot overwrite a newer editor command',async({page})=>{
  await ready(page);const storage=page.getByRole('region',{name:'Local storage'});
  await storage.getByRole('button',{name:'Enable local demo storage'}).click();await storage.getByRole('button',{name:'Commit revision locally'}).click();await expect(page.getByTestId('storage-generation')).toHaveText('1');
  await page.evaluate(()=>{
    const digest=crypto.subtle.digest.bind(crypto.subtle);let release!:()=>void;const gate=new Promise<void>(resolve=>{release=resolve;});
    Object.defineProperty(window,'releaseEditorRecovery',{value:release,configurable:true});
    let first=true;crypto.subtle.digest=async(...args:Parameters<SubtleCrypto['digest']>)=>{if(first){first=false;document.documentElement.dataset.editorRecovery='paused';await gate;}return digest(...args);};
  });
  await storage.getByRole('button',{name:'Recover accepted revision'}).click();await expect(page.locator('html')).toHaveAttribute('data-editor-recovery','paused');
  await components(page).getByLabel('Choose component').selectOption('api');await components(page).getByLabel('Component name').fill('Newer draft');await components(page).getByRole('button',{name:'Update component'}).click();
  const newer=await draft(page);await page.evaluate(()=>{(window as unknown as {releaseEditorRecovery:()=>void}).releaseEditorRecovery();});
  await expect(page.getByTestId('storage-status')).toContainText('newer draft retained');expect(await draft(page)).toEqual(newer);await expect(page.getByTestId('storage-generation')).toHaveText('1');
  await storage.getByRole('button',{name:'Recover accepted revision'}).click();await expect(page.getByTestId('storage-status')).toHaveText('Recovered revision-c03 · generation 1');await expect.poll(async()=>(await draft(page)).components).toEqual(revision.components);
});

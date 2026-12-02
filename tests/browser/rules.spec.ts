import {test,expect,type Page} from '@playwright/test';
import {readFileSync} from 'node:fs';
const {pack,revision}=JSON.parse(readFileSync('tests/fixtures/riskweft/C14/positive.json','utf8'));
const panel=(p:Page)=>p.getByRole('region',{name:'Declarative rule packs'}),input=(p:Page)=>p.getByLabel('Rule pack JSON'),draft=(p:Page)=>p.getByLabel('Bootstrap architecture revision JSON'),status=(p:Page)=>p.getByTestId('rule-status'),digest=(p:Page)=>p.getByTestId('rule-digest');
async function ready(p:Page){await p.goto('/');await expect(p.getByTestId('engine-state')).toContainText('ready:');}
async function compile(p:Page){await panel(p).getByRole('button',{name:'Compile rule pack'}).click();await expect(status(p)).toContainText('Compiled 2 rules');await expect(digest(p)).toBeVisible();return digest(p).locator('code').innerText();}
test('actual module Worker compiles deterministic pack, explicit attach changes semantic hash and no automatic write',async({page,context})=>{
  const writes:string[]=[];context.on('request',r=>{if(r.method()!=='GET')writes.push(r.url());});await ready(page);const before=await draft(page).inputValue();
  await page.getByRole('button',{name:'Inspect revision'}).click();await expect(page.getByTestId('semantic-hash')).toBeVisible();const oldHash=await page.getByTestId('semantic-hash').innerText();
  const created=page.waitForEvent('worker',{predicate:w=>w.url().includes('rule-worker')});const first=await compile(page);await created;expect(await draft(page).inputValue()).toBe(before);
  await input(page).fill(JSON.stringify({...pack,rules:[...pack.rules].reverse().map((r:any)=>({...r,conditions:[...r.conditions].reverse()}))}));expect(await compile(page)).toBe(first);
  await panel(page).getByRole('button',{name:'Attach compiled digest'}).click();await expect(status(page)).toContainText('Digest attached');expect(JSON.parse(await draft(page).inputValue())).toEqual({...JSON.parse(before),rule_pack_digest:first});
  await expect(page.getByTestId('semantic-hash')).toBeVisible();expect(await page.getByTestId('semantic-hash').innerText()).not.toBe(oldHash);await expect(page.getByTestId('storage-generation')).toHaveText('0');expect(writes).toEqual([]);
});
test('malicious expressions, prototype keys and oversize inputs fail closed and never attach',async({page})=>{
  await ready(page);const before=await draft(page).inputValue();await compile(page);
  for(const [text,code] of [[JSON.stringify({...pack,rules:[{...pack.rules[0],conditions:[{field:'crossing',op:'eval',value:'globalThis.ruleSentinel=1'}]}]}),'UNKNOWN_OPERATOR'],['{"constructor":{}}','UNSAFE_KEY'],[' '.repeat(131073),'LIMIT_EXCEEDED']]){
    await input(page).fill(text);await panel(page).getByRole('button',{name:'Compile rule pack'}).click();await expect(status(page)).toContainText(code);await expect(panel(page).getByRole('button',{name:'Attach compiled digest'})).toBeDisabled();expect(await draft(page).inputValue()).toBe(before);
  }
  expect(await page.evaluate(()=>Object.hasOwn(globalThis,'ruleSentinel'))).toBe(false);
});
test('real Worker cancellation, timeout, failure and retry preserve draft',async({page})=>{
  await ready(page);const before=await draft(page).inputValue();
  await page.evaluate(()=>{const Native=window.Worker;Object.defineProperty(window,'nativeRuleWorker',{value:Native,configurable:true});window.Worker=class extends Native{constructor(url:URL|string,options?:WorkerOptions){super(url,options);if(options?.name==='riskweft-rules')this.postMessage=()=>{document.documentElement.dataset.ruleStalled='yes';};}};});
  const created=page.waitForEvent('worker',{predicate:w=>w.url().includes('rule-worker')});await panel(page).getByRole('button',{name:'Compile rule pack'}).click();const worker=await created;await expect(page.locator('html')).toHaveAttribute('data-rule-stalled','yes');let closed=false;worker.on('close',()=>{closed=true;});await panel(page).getByRole('button',{name:'Cancel rule compilation'}).click();await expect(status(page)).toContainText('CANCELLED');await expect.poll(()=>closed).toBe(true);
  await panel(page).getByRole('button',{name:'Compile rule pack'}).click();await expect(status(page)).toContainText('DEADLINE_EXCEEDED',{timeout:10000});expect(await draft(page).inputValue()).toBe(before);
  await page.evaluate(()=>{window.Worker=(window as unknown as {nativeRuleWorker:typeof Worker}).nativeRuleWorker;});await compile(page);
});
test('explicit digest commit survives reload while pack contents are not silently persisted',async({page})=>{
  await ready(page);const storage=page.getByRole('region',{name:'Local storage'});await storage.getByRole('button',{name:'Enable local demo storage'}).click();await storage.getByRole('button',{name:'Commit revision locally'}).click();await expect(page.getByTestId('storage-generation')).toHaveText('1');
  const first=await compile(page);await panel(page).getByRole('button',{name:'Attach compiled digest'}).click();await expect(page.getByTestId('storage-generation')).toHaveText('1');
  const editor=page.getByRole('region',{name:'Architecture editor'});await editor.getByLabel('Draft revision ID').fill('rules-next');await editor.getByRole('button',{name:'Set revision ID'}).click();await storage.getByRole('button',{name:'Commit revision locally'}).click();await expect(page.getByTestId('storage-generation')).toHaveText('2');
  await page.reload();await storage.getByRole('button',{name:'Enable local demo storage'}).click();await expect(page.getByTestId('storage-generation')).toHaveText('2');await expect.poll(async()=>JSON.parse(await draft(page).inputValue()).rule_pack_digest).toBe(first);await expect(digest(page)).toHaveCount(0);
});
test('360px invalid draft, stopped topology Worker and keyboard compilation remain explicit',async({page})=>{
  await page.setViewportSize({width:360,height:800});await ready(page);await draft(page).fill('{');await page.getByRole('button',{name:'Stop engine'}).click();
  await panel(page).getByRole('button',{name:'Compile rule pack'}).focus();await page.keyboard.press('Enter');await expect(status(page)).toContainText('Compiled 2 rules');await panel(page).getByRole('button',{name:'Attach compiled digest'}).focus();await page.keyboard.press('Enter');await expect(status(page)).toContainText('INVALID_JSON');expect(await draft(page).inputValue()).toBe('{');expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

test('forged Worker compilation response cannot become attachable',async({page,context})=>{
  await ready(page);const before=await draft(page).inputValue();
  const asset=/\/assets\/rule-worker-[^/]+\.js(?:\?.*)?$/;
  await context.route(asset,route=>route.fulfill({status:200,contentType:'text/javascript',body:'self.onmessage=e=>self.postMessage({id:e.data.id,result:{ok:true,compiled:{algorithm:"riskweft-rule-pack-v1-sha256",digest:"'+'0'.repeat(64)+'",pack:{}}}});'}));
  await panel(page).getByRole('button',{name:'Compile rule pack'}).click();await expect(status(page)).toContainText('WORKER_FAILED');await expect(panel(page).getByRole('button',{name:'Attach compiled digest'})).toBeDisabled();expect(await draft(page).inputValue()).toBe(before);
  await context.unroute(asset);await compile(page);
});
test('editing rule text during an actual stalled Worker invalidates job and permits fresh compilation',async({page})=>{
  await ready(page);const before=await draft(page).inputValue();
  await page.evaluate(()=>{const Native=window.Worker;Object.defineProperty(window,'nativeRuleWorker',{value:Native,configurable:true});window.Worker=class extends Native{constructor(url:URL|string,options?:WorkerOptions){super(url,options);if(options?.name==='riskweft-rules')this.postMessage=()=>{document.documentElement.dataset.ruleStalled='yes';};}};});
  const created=page.waitForEvent('worker',{predicate:w=>w.url().includes('rule-worker')});await panel(page).getByRole('button',{name:'Compile rule pack'}).click();const worker=await created;await expect(page.locator('html')).toHaveAttribute('data-rule-stalled','yes');
  let closed=false;worker.on('close',()=>{closed=true;});await input(page).fill(JSON.stringify({...pack,version:2}));await expect.poll(()=>closed).toBe(true);await expect(status(page)).toContainText('compile again');await expect(panel(page).getByRole('button',{name:'Attach compiled digest'})).toBeDisabled();expect(await draft(page).inputValue()).toBe(before);
  await page.evaluate(()=>{window.Worker=(window as unknown as {nativeRuleWorker:typeof Worker}).nativeRuleWorker;});await compile(page);await expect(panel(page)).toContainText('version 2');
});

import {test,expect,chromium,type Page} from '@playwright/test';
import {readFileSync} from 'node:fs';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {draft,rules,snapshot,enable,save} from '../../apps/web/tests/portable.spec';

const dir='tests/fixtures/riskweft/C36/',f=JSON.parse(readFileSync(dir+'positive.json','utf8')),n=JSON.parse(readFileSync(dir+'negative.json','utf8'));
const btn=(p:Page,name:string)=>p.getByRole('button',{name,exact:true});
const origin='http://127.0.0.1:4173';
const hash=(path:string)=>createHash('sha256').update(readFileSync(path)).digest('hex');
async function ready(p:Page){p.setDefaultTimeout(12000);const response=await p.goto(origin,{waitUntil:'load'});expect(response?.status()).toBe(200);await expect(p.getByTestId('diagnostic-engine')).toHaveText('ENGINE_READY',{timeout:15000});await enable(p);}
async function compile(p:Page,attach:boolean){await rules(p).getByLabel('Rule pack JSON').fill(readFileSync(f.pack_path,'utf8'));await btn(p,'Compile rule pack').click();await expect(p.getByTestId('rule-status')).toContainText('Compiled 1 rules');if(attach){await btn(p,'Attach compiled digest').click();await expect(p.getByTestId('rule-status')).toContainText('Digest attached');}}
async function evaluate(p:Page){await btn(p,'Evaluate architecture').click();await expect(p.getByTestId('evaluation-status')).toContainText('Evaluation complete',{timeout:15000});return p.getByTestId('evaluation-digest').innerText();}
test('C36 public-input layout and failure recovery across actual browser processes',async()=>{
 test.setTimeout(90000);
 const profile=await mkdtemp(join(tmpdir(),'riskweft-c36-'));const start=performance.now();let context;
 const options={headless:true,viewport:f.viewport,acceptDownloads:true};
 try{
  expect(f.provenance.license).toBe('Apache-2.0');expect(n.provenance.license).toBe('Apache-2.0');expect(JSON.parse(readFileSync(f.model_path,'utf8'))).toEqual(f.model);expect(JSON.parse(readFileSync(f.pack_path,'utf8'))).toEqual(f.pack);
  context=await chromium.launchPersistentContext(profile,options);let p=await context.newPage();await ready(p);
  await expect(p.getByTestId('storage-generation')).toHaveText('0');expect(await snapshot(p)).toEqual({keys:[],values:[]});
  await p.getByLabel('Choose portable model').setInputFiles(f.model_path);await expect(p.getByTestId('import-status')).toContainText('Imported as draft');await compile(p,true);await save(p,1);
  const initial=await snapshot(p),head=await p.getByTestId('accepted-semantic-hash').innerText(),digest=await evaluate(p);
  await btn(p,'Edit component api').click();await btn(p,'Move component right').click();await expect(p.getByTestId('editor-status')).toContainText('Layout updated');expect(await evaluate(p)).toBe(digest);expect(await snapshot(p)).toEqual(initial);
  const currentDraft=await draft(p).inputValue();
  await p.getByLabel('Choose portable model').setInputFiles({name:'invalid.json',mimeType:'application/json',buffer:Buffer.from(n.malformed)});await expect(p.getByTestId('import-status')).toContainText(n.expected.invalid);await expect(draft(p)).toHaveValue(currentDraft);expect(await snapshot(p)).toEqual(initial);
  // Real native provider is temporarily unavailable; never substitute fake storage or clear accepted data.
  await p.evaluate(()=>{const descriptor=Object.getOwnPropertyDescriptor(globalThis,'indexedDB');Object.defineProperty(globalThis,'__c36Restore',{configurable:true,value:()=>{if(descriptor)Object.defineProperty(globalThis,'indexedDB',descriptor);else Reflect.deleteProperty(globalThis,'indexedDB');}});Object.defineProperty(globalThis,'indexedDB',{configurable:true,value:undefined});});
  try{await btn(p,'Recover accepted revision').click();await expect(p.getByTestId('storage-status')).toContainText(n.expected.provider);}finally{await p.evaluate(()=>Reflect.get(globalThis,'__c36Restore')());}
  expect(await snapshot(p)).toEqual(initial);
  await context.close();context=undefined;
  context=await chromium.launchPersistentContext(profile,options);p=await context.newPage();await ready(p);
  await expect(p.getByTestId('storage-generation')).toHaveText('1');await expect(p.getByTestId('accepted-semantic-hash')).toHaveText(head);expect(await snapshot(p)).toEqual(initial);await compile(p,false);expect(await evaluate(p)).toBe(digest);
  expect(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  const browserVersion=(await p.evaluate(()=>navigator.userAgent)).match(/(?:HeadlessChrome|Chrome)\/([\d.]+)/)?.[1];expect(browserVersion).toBeTruthy();
  const cdp=await context.newCDPSession(p);const actual=await cdp.send('Browser.getVersion');await cdp.detach();const chromiumVersion=actual.product.split('/').at(-1);expect(chromiumVersion).toBeTruthy();
  console.log(JSON.stringify({scope:'C36 native restart and failure recovery',passed:true,chromium:chromiumVersion,accepted_semantic_hash:head,evaluation_digest:digest,accepted_generation:1,layout_invariant:true,malformed_rejected:true,provider_unavailable_rejected:true,process_restart:true,accepted_bytes_preserved:true,elapsed_ms:Math.round(performance.now()-start),fixture_sha256:Object.fromEntries(['positive.json','negative.json','README.md'].map(name=>[dir+name,hash(dir+name)]))}));
 }finally{if(context)await context.close();await rm(profile,{recursive:true,force:true});}
});

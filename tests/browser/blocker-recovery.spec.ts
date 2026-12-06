import {test,expect,type Page} from '@playwright/test';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {draft,rules,snapshot,enable,save} from '../../apps/web/tests/portable.spec';
const dir='tests/fixtures/riskweft/C37/',f=JSON.parse(readFileSync(dir+'positive.json','utf8')),n=JSON.parse(readFileSync(dir+'negative.json','utf8'));
const button=(p:Page,name:string)=>p.getByRole('button',{name,exact:true});
async function ready(p:Page){
 const failures:string[]=[];const observe=(r:any)=>{if(r.url().startsWith('http://127.0.0.1:4173/assets/')&&r.status()>=400)failures.push(new URL(r.url()).pathname+':'+r.status());};
 p.on('response',observe);
 try{const res=await p.goto('http://127.0.0.1:4173/',{waitUntil:'load'});expect(res?.status()).toBe(200);expect(failures).toEqual([]);await expect(p.getByTestId('diagnostic-engine')).toHaveText('ENGINE_READY');expect(failures).toEqual([]);}
 finally{p.off('response',observe);}
}
async function evaluate(p:Page){await button(p,'Evaluate architecture').click();await expect(p.getByTestId('evaluation-status')).toContainText('Evaluation complete',{timeout:15000});return p.getByTestId('evaluation-digest').innerText();}
async function compile(p:Page,attach:boolean){await rules(p).getByLabel('Rule pack JSON').fill(readFileSync(f.pack_path,'utf8'));await button(p,'Compile rule pack').click();await expect(p.getByTestId('rule-status')).toContainText('Compiled 1 rules');if(attach){await button(p,'Attach compiled digest').click();await expect(p.getByTestId('rule-status')).toContainText('Digest attached');}}
test('C37 actual startup, malformed import, native provider recovery and layout invariance',async({page})=>{
 test.setTimeout(60000);await page.setViewportSize({width:360,height:800});expect(f.provenance.license).toBe('Apache-2.0');expect(n.provenance.license).toBe('Apache-2.0');
 await ready(page);await enable(page);expect(await snapshot(page)).toEqual({keys:[],values:[]});
 await page.getByLabel('Choose portable model').setInputFiles(f.model_path);await expect(page.getByTestId('import-status')).toContainText('Imported as draft');await compile(page,true);await save(page,f.expected.generation);
 const accepted=await snapshot(page),head=await page.getByTestId('accepted-semantic-hash').innerText(),digest=await evaluate(page);
 await button(page,'Edit component api').click();await button(page,'Move component right').click();await expect(page.getByTestId('editor-status')).toContainText('Layout updated');expect(await evaluate(page)).toBe(digest);
 const value=await draft(page).inputValue();await page.getByLabel('Choose portable model').setInputFiles({name:'malformed.json',mimeType:'application/json',buffer:Buffer.from(n.malformed)});await expect(page.getByTestId('import-status')).toContainText(n.expected.invalid);await expect(draft(page)).toHaveValue(value);
 await page.evaluate(()=>{const d=Object.getOwnPropertyDescriptor(globalThis,'indexedDB');Object.defineProperty(globalThis,'__c37Restore',{configurable:true,value:()=>{if(d)Object.defineProperty(globalThis,'indexedDB',d);else Reflect.deleteProperty(globalThis,'indexedDB');}});Object.defineProperty(globalThis,'indexedDB',{configurable:true,value:undefined});});
 try{await button(page,'Recover accepted revision').click();await expect(page.getByTestId('storage-status')).toContainText(n.expected.provider);}finally{await page.evaluate(()=>Reflect.get(globalThis,'__c37Restore')());}
 expect(await snapshot(page)).toEqual(accepted);await ready(page);await enable(page);await expect(page.getByTestId('storage-generation')).toHaveText(String(f.expected.generation));await expect(page.getByTestId('accepted-semantic-hash')).toHaveText(head);expect(await snapshot(page)).toEqual(accepted);await compile(page,false);expect(await evaluate(page)).toBe(digest);
 console.log(JSON.stringify({scope:'C37 actual startup and native recovery',passed:true,accepted_generation:f.expected.generation,semantic_hash:head,evaluation_digest:digest,asset_http_success:true,malformed_rejected:true,provider_unavailable_rejected:true,layout_invariant:true,reload_recovery:true,accepted_bytes_preserved:true,fixture_sha256:Object.fromEntries(['positive.json','negative.json','README.md'].map(x=>[dir+x,createHash('sha256').update(readFileSync(dir+x)).digest('hex')]))}));
});

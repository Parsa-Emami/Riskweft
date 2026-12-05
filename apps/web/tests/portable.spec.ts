import {expect,type Page,type BrowserContext} from '@playwright/test';
import {readFileSync} from 'node:fs';
import {readFile} from 'node:fs/promises';
export const fixture=JSON.parse(readFileSync('tests/fixtures/riskweft/C26/positive.json','utf8'));
export const bundle=(p:Page)=>p.getByRole('region',{name:'Portable report bundle',exact:true}),report=(p:Page)=>p.getByRole('region',{name:'Printable architecture report',exact:true}),local=(p:Page)=>p.getByRole('region',{name:'Local storage',exact:true}),review=(p:Page)=>p.getByRole('region',{name:'Threat management',exact:true}),rules=(p:Page)=>p.getByRole('region',{name:'Declarative rule packs'}),draft=(p:Page)=>p.getByLabel('Bootstrap architecture revision JSON');
export const origin='http://127.0.0.1:4173';
export async function open(context:BrowserContext){const p=await context.newPage();await p.goto(origin);return p;}
export async function evaluate(p:Page,model=fixture.revision){await draft(p).fill(JSON.stringify(model));await rules(p).getByRole('button',{name:'Load bundled STRIDE pack'}).click();await rules(p).getByRole('button',{name:'Compile rule pack'}).click();await expect(p.getByTestId('rule-status')).toContainText('Compiled 8 rules');await rules(p).getByRole('button',{name:'Attach compiled digest'}).click();await p.getByRole('button',{name:'Evaluate architecture'}).click();await expect(p.getByTestId('evaluation-status')).toContainText('Evaluation complete',{timeout:15000});await review(p).getByRole('button',{name:'Enable local demo reviews'}).click();await expect(p.getByTestId('triage-status')).toContainText('Review history loaded');}
export async function enable(p:Page){await local(p).getByRole('button',{name:'Enable local demo storage'}).click();await expect(local(p).getByRole('button',{name:'Commit revision locally'})).toBeEnabled();}
export async function save(p:Page,n:number){await local(p).getByRole('button',{name:'Commit revision locally'}).click();await expect(p.getByTestId('storage-generation')).toHaveText(String(n));}
export async function snapshot(p:Page){return p.evaluate(()=>new Promise<{keys:any[];values:any[]}>((resolve,reject)=>{
  let db:IDBDatabase|undefined,done=false;
  const fail=(error:unknown)=>{if(done)return;done=true;clearTimeout(timer);db?.close();reject(error);};
  const timer=setTimeout(()=>fail(new Error('Native snapshot deadline exceeded')),10000);
  const o=indexedDB.open('riskweft-local-c05',1);
  // A read-only test helper must never create an empty database without its real store.
  o.onupgradeneeded=()=>{o.transaction?.abort();fail(new Error('Workspace database has not been initialized by the storage adapter'));};
  o.onerror=()=>fail(o.error);o.onblocked=()=>fail(new Error('Native snapshot open blocked'));
  o.onsuccess=()=>{
    db=o.result;if(done){db.close();return;}
    try{
      const tx=db.transaction('workspace'),s=tx.objectStore('workspace'),keys=s.getAllKeys(),values=s.getAll();
      tx.oncomplete=()=>{if(done)return;done=true;clearTimeout(timer);db?.close();resolve({keys:keys.result,values:values.result});};
      tx.onabort=()=>fail(tx.error??new Error('Native snapshot aborted'));
      tx.onerror=()=>fail(tx.error??new Error('Native snapshot failed'));
    }catch(e){fail(e);}
  };
}));}
export async function download(p:Page,name:string){const waiting=p.waitForEvent('download');await p.getByRole('button',{name,exact:true}).click();const d=await waiting;return readFile((await d.path())!);}
export async function inspect(p:Page,bytes:Buffer,digest=''){await bundle(p).getByLabel('Expected report SHA-256 (optional)').fill(digest);await bundle(p).getByLabel('Report file').setInputFiles({name:'transfer.json',mimeType:'application/json',buffer:bytes});await bundle(p).getByRole('button',{name:'Inspect portable report'}).click();}
export async function accepted(p:Page,bytes:Buffer){await inspect(p,bytes,JSON.parse(bytes.toString()).integrity.digest);await expect(p.getByTestId('bundle-result')).toContainText('unsigned-untrusted');}
export async function printable(p:Page){await report(p).getByRole('button',{name:'Prepare imported printable report'}).click();await expect(p.getByTestId('print-report-status')).toContainText('Printable HTML ready',{timeout:25000});return download(p,'Download printable HTML');}

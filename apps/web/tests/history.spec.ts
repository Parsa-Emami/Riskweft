import {expect,type Page} from '@playwright/test';
import {readFileSync} from 'node:fs';
export const fixture=JSON.parse(readFileSync('tests/fixtures/riskweft/C24/positive.json','utf8'));
export const local=(p:Page)=>p.getByRole('region',{name:'Local storage',exact:true}),history=(p:Page)=>p.getByRole('region',{name:'Revision history actions',exact:true}),status=(p:Page)=>p.getByTestId('storage-status'),draft=(p:Page)=>p.getByLabel('Bootstrap architecture revision JSON');
export const gen=(p:Page,n:number)=>expect(p.getByTestId('storage-generation')).toHaveText(String(n));
export async function enable(p:Page){await p.goto('/');await local(p).getByRole('button',{name:'Enable local demo storage'}).click();await expect(local(p).getByRole('button',{name:'Commit revision locally'})).toBeEnabled();}
export async function save(p:Page,model:unknown){await draft(p).fill(JSON.stringify(model));await local(p).getByRole('button',{name:'Commit revision locally'}).click();}
export async function ready(p:Page){await enable(p);await save(p,fixture.first);await gen(p,1);await save(p,fixture.second);await gen(p,2);}
export async function snapshot(p:Page){return p.evaluate(()=>new Promise<{keys:any[];values:any[]}>((resolve,reject)=>{const o=indexedDB.open('riskweft-local-c05',1);o.onerror=()=>reject(o.error);o.onsuccess=()=>{const db=o.result,tx=db.transaction('workspace'),s=tx.objectStore('workspace'),k=s.getAllKeys(),v=s.getAll();tx.oncomplete=()=>{db.close();resolve({keys:k.result,values:v.result});};tx.onabort=()=>{db.close();reject(tx.error);};};}));}
export async function selectRestore(p:Page,source=fixture.first.revision_id,target=fixture.target){await history(p).getByLabel('Restore source').selectOption(source);await history(p).getByLabel('New restore revision ID').fill(target);await history(p).getByRole('button',{name:'Stage restored revision'}).click();}
export async function preview(p:Page){await history(p).getByRole('button',{name:'Preview project deletion'}).click();await expect(p.getByTestId('deletion-preview')).toBeVisible();}
export async function erase(p:Page){await history(p).getByLabel('Deletion confirmation').fill(fixture.expected.confirmation);await history(p).getByRole('button',{name:'Delete saved project data'}).click();}
export function find(s:{keys:any[];values:any[]},kind:string){return s.values[s.keys.findIndex(k=>k[0]==='local-demo'&&k[1]==='project-c03'&&k[2]===kind)];}

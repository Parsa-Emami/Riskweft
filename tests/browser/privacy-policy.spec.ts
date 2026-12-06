import {test,expect} from '@playwright/test';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {fixture,ready,preview,erase,history,status,gen,enable,draft,save} from '../../apps/web/tests/history.spec';
import {snapshot} from '../../apps/web/tests/portable.spec';
const dir='tests/fixtures/riskweft/C38/',f=JSON.parse(readFileSync(dir+'positive.json','utf8')),n=JSON.parse(readFileSync(dir+'negative.json','utf8'));
test('C38 scoped deletion preserves other data, drafts and reset fence across reload',async({page,context})=>{
 test.setTimeout(60000);await ready(page);const other=await context.newPage();await enable(other);await gen(other,2);
 await page.evaluate(async({database,store,scope,expected})=>{await new Promise<void>((resolve,reject)=>{const o=indexedDB.open(database,1);o.onerror=()=>reject(o.error);o.onsuccess=()=>{const db=o.result,tx=db.transaction(store,'readwrite');tx.objectStore(store).put(expected.sentinel,[scope[0],expected.other_scope,'head']);tx.oncomplete=()=>{db.close();resolve();};tx.onabort=()=>{db.close();reject(tx.error);};};});},f);
 const before=await snapshot(page),draftBefore=await draft(page).inputValue();await preview(page);await history(page).getByLabel('Deletion confirmation').fill(n.wrong_phrase);await expect(history(page).getByRole('button',{name:'Delete saved project data'})).toBeDisabled();await history(page).getByRole('button',{name:'Cancel deletion'}).click();expect(await snapshot(page)).toEqual(before);
 await preview(page);await expect(history(page).getByText(f.expected.delete_phrase,{exact:true})).toBeVisible();await erase(page);await expect(status(page)).toContainText('Saved project data deleted');await gen(page,0);
 const after=await snapshot(page);expect(after.keys.filter(k=>k[0]===f.scope[0]&&k[1]===f.scope[1]).map(k=>k[2])).toEqual([f.expected.reset_key]);expect(after.values).toContain(f.expected.sentinel);await expect(draft(page)).toHaveValue(draftBefore);
 await save(other,{...fixture.first,revision_id:'c38-stale-writer'});await expect(status(other)).toContainText(n.expected.stale);expect(await snapshot(other)).toEqual(after);
 await enable(page);await gen(page,0);expect(await snapshot(page)).toEqual(after);
 console.log(JSON.stringify({scope:'C38 local privacy scoped native deletion and recovery',passed:true,wrong_phrase_rejected:true,cancel_preserved:true,reset_fence_retained:true,other_scope_preserved:true,draft_preserved:true,stale_writer_rejected:true,reload_preserved:true,fixture_sha256:Object.fromEntries(['positive.json','negative.json','README.md'].map(x=>[dir+x,createHash('sha256').update(readFileSync(dir+x)).digest('hex')]))}));
});

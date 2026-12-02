import {test,expect} from '@playwright/test';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const model=JSON.parse(readFileSync('tests/fixtures/riskweft/C03/positive.json','utf8'));
const canonical=JSON.stringify({components:[...model.components].sort((a,b)=>a.id<b.id?-1:1).map(c=>Object.fromEntries(Object.entries(c).sort(([a],[b])=>a<b?-1:1))),flows:[...model.flows].sort((a,b)=>a.id<b.id?-1:1).map(f=>Object.fromEntries(Object.entries(f).sort(([a],[b])=>a<b?-1:1))),project_id:model.project_id,schema_version:1,trust_boundaries:model.trust_boundaries});
const hash={algorithm:'riskweft-semantic-v1-sha256',digest:createHash('sha256').update('riskweft-semantic-v1-sha256\n'+canonical).digest('hex')};
test('CR-03 import rejects valid self-consistent response for a different file revision',async({page,context})=>{
  await page.goto('/');await expect(page.getByTestId('engine-state')).toContainText('ready:');
  const draft=page.getByLabel('Bootstrap architecture revision JSON'),before=await draft.inputValue(),forged={...model,revision_id:'substituted',layout:{api:{x:999,y:999}}};
  const asset=/\/assets\/import-worker-[^/]+\.js(?:\?.*)?$/;
  const response={ok:true,text:JSON.stringify(forged),semantic_hash:hash,integrity:'computed'};
  await context.route(asset,route=>route.fulfill({status:200,contentType:'text/javascript',body:'self.onmessage=e=>self.postMessage({id:e.data.id,result:'+JSON.stringify(response)+'});'}));
  const file=page.getByLabel('Choose portable model');const original={...model,revision_id:'selected-file'};
  await file.setInputFiles({name:'original.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(original))});
  await expect(page.getByTestId('import-status')).toContainText('HASH_MISMATCH');await expect(draft).toHaveValue(before);
  await context.unroute(asset);await file.setInputFiles({name:'original.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(original))});
  await expect(page.getByTestId('import-status')).toContainText('Imported as draft');await expect.poll(async()=>JSON.parse(await draft.inputValue())).toEqual(original);
});
test('CR-03 topology rejects valid-shaped projection and hash for a different request',async({page,context})=>{
  const asset=/\/assets\/worker-[^/]+\.js(?:\?.*)?$/;
  const projection={project_id:model.project_id,revision_id:'substituted',component_ids:['api','client','store'],flow_ids:['persist','request'],boundary_ids:['service'],crossing_flow_ids:['request'],counts:{components:3,flows:2,boundaries:1}};
  const response={ok:true,projection,semantic_hash:hash};
  await context.route(asset,route=>route.fulfill({status:200,contentType:'text/javascript',body:'self.onmessage=e=>self.postMessage({protocol:1,id:e.data.id,result:e.data.operation==="health"?{ok:true,health:{version:"0.0.4",protocol:1,capability:"topology-inspection",coreReady:false}}:'+JSON.stringify(response)+'});'}));
  await page.goto('/');await expect(page.getByTestId('engine-state')).toContainText('ready:');await page.getByRole('button',{name:'Inspect revision'}).click();await expect(page.getByTestId('engine-error-code')).toHaveText('WORKER_PROTOCOL_MISMATCH');await expect(page.getByTestId('topology-result')).toHaveCount(0);await expect(page.getByTestId('semantic-hash')).toHaveCount(0);
  await context.unroute(asset);await page.getByRole('button',{name:'Start engine'}).click();await expect(page.getByTestId('engine-state')).toContainText('ready:');await page.getByRole('button',{name:'Inspect revision'}).click();await expect(page.getByTestId('topology-result')).toContainText('revision-c03');
});

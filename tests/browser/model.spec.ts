import {test,expect,type Page} from '@playwright/test';
import {readFileSync} from 'node:fs';
const positive=JSON.parse(readFileSync('tests/fixtures/riskweft/C07/positive.json','utf8'));
const negative=JSON.parse(readFileSync('tests/fixtures/riskweft/C07/negative.json','utf8'));
const input=(p:Page)=>p.getByLabel('Bootstrap architecture revision JSON');
const state=(p:Page)=>p.getByTestId('engine-state');
const projection=(p:Page)=>p.getByTestId('topology-result');
const storage=(p:Page)=>p.getByRole('region',{name:'Local storage'});
async function inspect(p:Page,value:unknown){
  await input(p).fill(JSON.stringify(value));
  await p.getByRole('button',{name:'Inspect revision'}).click();
  await expect(state(p)).toContainText('ready:');
}
test('actual Worker rejects all invalid model fixtures and preserves accepted IndexedDB head after restart',async({page})=>{
  await page.goto('/');await expect(state(page)).toContainText('ready:');
  await storage(page).getByRole('button',{name:'Enable local demo storage'}).click();
  await inspect(page,positive);await expect(projection(page)).toContainText('5 components · 6 flows · 3 boundaries');
  await expect(projection(page)).toContainText('Crossing flows: persist, request, return');
  await storage(page).getByRole('button',{name:'Commit revision locally'}).click();await expect(page.getByTestId('storage-generation')).toHaveText('1');
  for(const c of negative.cases){
    const value=structuredClone(positive);let target=value;for(const k of c.path.slice(0,-1))target=target[k];target[c.path.at(-1)]=c.value;
    await inspect(page,value);await expect(state(page)).toContainText(c.code);await expect(projection(page)).toHaveCount(0);
    await storage(page).getByRole('button',{name:'Commit revision locally'}).click();await expect(page.getByTestId('storage-status')).toContainText('INVALID_REVISION');
    await expect(page.getByTestId('storage-generation')).toHaveText('1');
  }
  await page.reload();await expect(state(page)).toContainText('ready:');
  await storage(page).getByRole('button',{name:'Enable local demo storage'}).click();
  await expect(page.getByTestId('storage-generation')).toHaveText('1');await expect(projection(page)).toContainText('architecture-c07');
  const {layout,...semantic}=positive;expect(JSON.parse(await input(page).inputValue())).toEqual(semantic);
  await expect(projection(page)).toContainText('Crossing flows: persist, request, return');
  await inspect(page,{...semantic,layout:{api:{x:999,y:888}}});await expect(projection(page)).toContainText('Crossing flows: persist, request, return');
});
test('unavailable real browser storage provider cannot produce accepted model',async({page,context})=>{
  await context.addInitScript(()=>Object.defineProperty(window,'indexedDB',{value:undefined,configurable:true}));
  await page.goto('/');await expect(state(page)).toContainText('ready:');
  await inspect(page,positive);await expect(projection(page)).toContainText('architecture-c07');
  await storage(page).getByRole('button',{name:'Enable local demo storage'}).click();
  await expect(page.getByTestId('storage-status')).toContainText('PROVIDER_UNAVAILABLE');await expect(storage(page).getByRole('button',{name:'Commit revision locally'})).toBeDisabled();
  await expect(page.getByTestId('storage-generation')).toHaveText('0');
});

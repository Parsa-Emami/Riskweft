import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const read=path=>JSON.parse(readFileSync(new URL('../'+path,import.meta.url),'utf8'));
export const scenarioPath='tests/scenarios/target-workload.json',fixtureRoot='tests/fixtures/riskweft/C28/';
export const scenario=read(scenarioPath),positive=read(fixtureRoot+'positive.json'),negative=read(fixtureRoot+'negative.json');
const demand=(ok,message)=>{if(!ok)throw Error(message);};
const hex=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
export function validateRecipe(value){
 demand(value?.schema_version===1&&value.provenance?.license==='Apache-2.0'&&value.provenance?.contains_real_data===false,'Malformed or unlicensed workload recipe');
 demand(value.project_id==='project-c03'&&value.revision_id==='benchmark-c28'&&value.components===200&&value.flows===500&&value.boundaries===200&&value.matched_flows===100,'Unsupported target workload recipe');
 return value;
}
export function makeWorkload(recipe,packDigest,variant='target'){
 validateRecipe(recipe);demand(hex(packDigest),'Required rule pack digest unavailable');
 demand(['target','over-limit','dense','layout'].includes(variant),'Unknown workload variant');
 const ids=(prefix,i)=>prefix+'-'+String(i).padStart(3,'0');
 const dense=variant==='dense';
 const trust_boundaries=Array.from({length:recipe.boundaries},(_,i)=>({id:ids('boundary',i),name:'Synthetic zone '+i}));
 const components=Array.from({length:recipe.components},(_,i)=>({id:ids('component',i),kind:i%2===0?'external-actor':'process',boundary_id:trust_boundaries[i].id,name:'Synthetic component '+i,...(dense?{}:{owner:'Synthetic owner'})}));
 const flows=Array.from({length:recipe.flows+(variant==='over-limit'?1:0)},(_,i)=>{
   const match=dense||i<recipe.matched_flows;
   const source=match?(i%100)*2:(i%100)*2+1;
   const target=match?source+1:((i+1)%100)*2+1;
   return {id:ids('flow',i),source_id:components[source].id,target_id:components[target].id,...(dense?{protocol:'http',data_classification:'restricted'}:{protocol:'https',authentication:'mTLS',data_classification:'public'})};
 });
 return {schema_version:1,project_id:recipe.project_id,revision_id:recipe.revision_id,components,flows,trust_boundaries,rule_pack_digest:packDigest,...(variant==='layout'?{layout:{[components[0].id]:{x:120,y:240}}}:{})};
}
export function fixtureHashes(){return Object.fromEntries([scenarioPath,...['positive.json','negative.json','README.md'].map(x=>fixtureRoot+x)].map(path=>[path,createHash('sha256').update(readFileSync(new URL('../'+path,import.meta.url))).digest('hex')]));}
export function summarize(samples){
 demand(Array.isArray(samples)&&samples.length>0&&samples.every(n=>Number.isFinite(n)&&n>=0),'No valid timing samples');
 const sorted=[...samples].sort((a,b)=>a-b),p=q=>sorted[Math.ceil(q*sorted.length)-1];
 return {samples_ms:samples,min_ms:sorted[0],p50_ms:p(.5),p95_ms:p(.95),max_ms:sorted.at(-1)};
}

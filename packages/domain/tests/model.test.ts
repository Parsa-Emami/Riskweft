import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {ArchitectureModel,DomainError} from '../src/model.ts';
import {inspectRevision,dispatchRequest,validResponse,LIMITS} from '../src/index.ts';
import {prepareRevision} from '../src/storage.ts';
const dir=new URL('../../../tests/fixtures/riskweft/C07/',import.meta.url);
const names=['positive.json','expected.json','negative.json','README.md'];
const raw=names.map(name=>readFileSync(new URL(name,dir)));
const [positive,expected,negative]=raw.slice(0,3).map(b=>JSON.parse(b.toString()));
const model=()=>ArchitectureModel.from(positive);
test('actual model and Worker projection match exact synthetic reference',()=>{
  const m=model();assert.deepEqual(m.projection(),expected);
  const result=dispatchRequest({protocol:1,id:7,operation:'inspect',text:JSON.stringify(positive)});
  assert.deepEqual(result,{protocol:1,id:7,result:{ok:true,projection:expected}});assert.equal(validResponse(result),true);
  console.log(JSON.stringify({scope:'C07 architecture model',fixture_sha256:Object.fromEntries(names.map((n,i)=>['tests/fixtures/riskweft/C07/'+n,createHash('sha256').update(raw[i]).digest('hex')])),projection:m.projection()}));
});
for(const c of negative.cases)test('model, Worker and storage reject '+c.id,()=>{
  const value=structuredClone(positive);let target=value;for(const key of c.path.slice(0,-1))target=target[key];target[c.path.at(-1)]=c.value;
  assert.throws(()=>ArchitectureModel.from(value),(error:unknown)=>error instanceof DomainError&&error.code===c.code);
  const text=JSON.stringify(value);assert.deepEqual(inspectRevision(text),dispatchRequest({protocol:1,id:7,operation:'inspect',text})?.result);
  const result=inspectRevision(text);assert.equal(result.ok,false);if(!result.ok)assert.equal(result.error.code,c.code);
  assert.throws(()=>prepareRevision(text,{owner:'local-demo',project:'project-c03'}),(error:unknown)=>!!error&&typeof error==='object'&&'code' in error&&error.code==='INVALID_REVISION');
});
test('typed entity lookup and membership preserve metadata and empty boundaries',()=>{
  const m=model();assert.equal(m.component('api')?.owner,'demo-team');assert.equal(m.flow('request')?.protocol,'HTTPS');assert.equal(m.boundary('service')?.owner,'demo-team');
  assert.equal(m.component('missing'),undefined);assert.equal(m.boundary('missing'),undefined);
  assert.deepEqual(m.members('service').map(c=>c.id),['api','worker']);assert.deepEqual(m.members(null).map(c=>c.id),['client','peer']);assert.deepEqual(m.members('empty'),[]);
  assert.throws(()=>m.members('missing'),(e:unknown)=>e instanceof DomainError&&e.code==='UNKNOWN_BOUNDARY');
});
test('crossings depend only on endpoint membership, including self and external flows',()=>{
  const m=model();for(const id of expected.crossing_flow_ids)assert.equal(m.crossesBoundary(id),true);
  for(const id of ['internal','external','self'])assert.equal(m.crossesBoundary(id),false);
  assert.throws(()=>m.crossesBoundary('missing'));
});
test('input, model records and returned projection cannot mutate authoritative model',()=>{
  const input=structuredClone(positive),m=ArchitectureModel.from(input);
  input.components[0].boundary_id='storage';input.flows.length=0;
  assert.throws(()=>Object.assign(m.component('api')!,{boundary_id:null}),TypeError);
  assert.throws(()=>Object.assign(m.revision,{project_id:'other'}),TypeError);
  assert.throws(()=>Object.assign(m.revision.components,{length:0}),TypeError);
  const p=m.projection();p.component_ids.length=0;p.counts.components=0;
  assert.deepEqual(m.projection(),expected);
});
test('layout and collection ordering do not change topology or typed membership',()=>{
  const input=structuredClone(positive);input.layout={unrelated:{x:999,y:999}};input.components.reverse();input.flows.reverse();input.trust_boundaries.reverse();
  const m=ArchitectureModel.from(input);assert.deepEqual(m.projection(),expected);assert.equal(Object.hasOwn(m.revision,'layout'),false);assert.deepEqual(m.members('service').map(c=>c.id),['api','worker']);
});
test('typed namespaces preserve v1 compatibility and identifiers are case-sensitive',()=>{
  const input=structuredClone(positive);input.trust_boundaries.push({id:'client'});input.flows.push({id:'client',source_id:'api',target_id:'client'});input.components.push({id:'Client',kind:'external-actor',boundary_id:null});
  const m=ArchitectureModel.from(input);assert.equal(m.boundary('client')?.id,'client');assert.equal(m.flow('client')?.id,'client');assert.equal(m.component('Client')?.id,'Client');
});
test('empty and maximum bounded revisions are valid, overflow and missing prerequisites reject',()=>{
  const empty={schema_version:1,project_id:'p',revision_id:'r',components:[],flows:[],trust_boundaries:[]};
  assert.deepEqual(ArchitectureModel.from(empty).projection().counts,{components:0,flows:0,boundaries:0});
  const large={...empty,components:Array.from({length:LIMITS.components},(_,i)=>({id:'c'+i,kind:'process',boundary_id:'b'+i})),trust_boundaries:Array.from({length:LIMITS.boundaries},(_,i)=>({id:'b'+i})),flows:Array.from({length:LIMITS.flows},(_,i)=>({id:'f'+i,source_id:'c0',target_id:'c1'}))};
  assert.deepEqual(ArchitectureModel.from(large).projection().counts,LIMITS);
  large.components.push({id:'overflow',kind:'process',boundary_id:'b0'});assert.throws(()=>ArchitectureModel.from(large));
  assert.throws(()=>ArchitectureModel.from(undefined));assert.throws(()=>ArchitectureModel.from({...empty,components:undefined}));
});

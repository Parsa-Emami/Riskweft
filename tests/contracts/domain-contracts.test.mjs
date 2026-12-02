import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {inspectRevision,dispatchRequest,validRevision,validRequest,validResponse,validLifecycleError,MAX_REVISION_BYTES,DEADLINE_MS,LIMITS} from '../../packages/domain/src/index.ts';
const dir=new URL('../fixtures/riskweft/C04/',import.meta.url);
const names=['positive.json','expected.json','negative.json','README.md'];
const raw=await Promise.all(names.map(n=>readFile(new URL(n,dir))));
const [positive,expected,negative]=raw.slice(0,3).map(x=>JSON.parse(x));
const request=text=>({protocol:1,id:10,operation:'inspect',text});
test('v1 typed input and actual correlated result match reference contract',()=>{
  assert.equal(validRevision(positive),true);
  assert.equal(validRequest(request(JSON.stringify(positive))),true);
  const result=dispatchRequest(request(JSON.stringify(positive)));
  assert.deepEqual(result,expected);assert.equal(validResponse(result),true);
  console.log(JSON.stringify({scope:'C04 typed contracts',fixture_sha256:Object.fromEntries(names.map((n,i)=>['tests/fixtures/riskweft/C04/'+n,createHash('sha256').update(raw[i]).digest('hex')])),result,limits:{bytes:MAX_REVISION_BYTES,deadline_ms:DEADLINE_MS,...LIMITS}}));
});
for(const c of negative.cases)test('exact rejection '+c.id,()=>{
  const value=structuredClone(positive);let target=value;
  for(const k of c.path.slice(0,-1))target=target[k];target[c.path.at(-1)]=c.value;
  const response=dispatchRequest(request(JSON.stringify(value)));
  assert.equal(response.result.ok,false);assert.equal(response.result.error.code,c.code);assert.equal(validResponse(response),true);
});
test('C03 v1 input remains compatible and layout is nonsemantic',async()=>{
  const old=JSON.parse(await readFile(new URL('../fixtures/riskweft/C03/positive.json',import.meta.url)));
  const outcome=JSON.parse(await readFile(new URL('../fixtures/riskweft/C03/expected.json',import.meta.url)));
  assert.deepEqual(inspectRevision(JSON.stringify(old)),{ok:true,projection:outcome});
  const changed=structuredClone(positive);changed.layout={api:{x:999,y:888}};changed.components.reverse();
  assert.deepEqual(dispatchRequest(request(JSON.stringify(changed))),expected);
});
test('UTF-8 exact limit and one byte over',()=>{
  const base=JSON.stringify(positive),padded=base+' '.repeat(MAX_REVISION_BYTES-Buffer.byteLength(base));
  assert.equal(dispatchRequest(request(padded)).result.ok,true);
  assert.equal(dispatchRequest(request(padded+' ')).result.error.code,'INPUT_TOO_LARGE');
  assert.equal(dispatchRequest(request('é'.repeat(MAX_REVISION_BYTES/2+1))).result.error.code,'INPUT_TOO_LARGE');
});
test('exact shape and bounded arrays, identifiers and strings',()=>{
  for(const field of ['components','flows','trust_boundaries']){
    const v=structuredClone(positive);v[field]=Array.from({length:501},()=>({id:'a'}));assert.equal(validRevision(v),false);
  }
  const v=structuredClone(positive);v.components[0].name='a'.repeat(129);assert.equal(validRevision(v),false);
  assert.equal(validRevision(JSON.parse('{"__proto__":{}}')),false);
  assert.equal(inspectRevision('{').error.code,'INVALID_JSON');
});
test('requests reject unsupported operations, extra keys and unsafe correlation',()=>{
  for(const value of [{protocol:2,id:1,operation:'health'},{protocol:1,id:1,operation:'execute'},{protocol:1,id:1,operation:'health',extra:true},{protocol:1,id:1,operation:'inspect',text:5}]){
    assert.equal(validRequest(value),false);assert.equal(dispatchRequest(value).result.error.code,'INVALID_REQUEST');
  }
  assert.equal(dispatchRequest({protocol:1,id:Number.MAX_SAFE_INTEGER+1,operation:'health'}),null);
});
test('responses reject malformed fields, forged capabilities, duplicates and inconsistent counts',()=>{
  const mutations=[
    x=>x.extra=true,x=>x.protocol=2,x=>x.id=0,x=>x.result.extra=true,x=>x.result.projection.project_id='bad/id',
    x=>x.result.projection.component_ids=['api','api'],x=>x.result.projection.component_ids.reverse(),
    x=>x.result.projection.counts.components=3,x=>x.result.projection.crossing_flow_ids=['missing'],
    x=>x.result.projection.counts.extra=1,x=>x.result.projection.flow_ids=['request',3]
  ];
  for(const mutate of mutations){const x=structuredClone(expected);mutate(x);assert.equal(validResponse(x),false);}
  assert.equal(validResponse({protocol:1,id:1,result:{ok:false,error:{code:'UNKNOWN',message:'bad'}}}),false);
  const health=dispatchRequest({protocol:1,id:1,operation:'health'});assert.equal(validResponse(health),true);
  health.result.health.coreReady=true;assert.equal(validResponse(health),false);
});
test('typed lifecycle failures are distinct from domain responses',()=>{
  for(const code of ['CANCELLED','DEADLINE_EXCEEDED','WORKER_PROTOCOL_MISMATCH'])assert.equal(validLifecycleError({code,message:'Local failure'}),true);
  assert.equal(validLifecycleError({code:'UNKNOWN_COMPONENT',message:'x'}),false);
  assert.equal(validLifecycleError({code:'CANCELLED',message:'x',extra:true}),false);
  assert.equal(DEADLINE_MS,5000);
});

test('rejects sparse arrays, unsafe layout keys and nonfinite coordinates',()=>{
  const sparse=structuredClone(expected);
  sparse.result.projection.component_ids=new Array(2);
  assert.equal(validResponse(sparse),false);
  const malformed=structuredClone(positive);
  malformed.layout=JSON.parse('{"__proto__":{"x":1,"y":1}}');
  assert.equal(validRevision(malformed),false);
  malformed.layout={api:{x:Infinity,y:0}};
  assert.equal(validRevision(malformed),false);
});
test('limits and schema version constants are aligned with the active engine',async()=>{
  const input=JSON.parse(await readFile(new URL('../../contracts/input.schema.json',import.meta.url)));
  const limits=JSON.parse(await readFile(new URL('../../contracts/limits.json',import.meta.url)));
  assert.equal(input.properties.schema_version.const,limits.schema_version);
  assert.equal(input.properties.components.maxItems,LIMITS.components);
  assert.equal(input.properties.flows.maxItems,LIMITS.flows);
  assert.equal(input.properties.trust_boundaries.maxItems,LIMITS.boundaries);
  assert.equal(input.properties.layout.maxProperties,limits.max_layout_entries);
  assert.equal(limits.max_revision_bytes,MAX_REVISION_BYTES);
  assert.equal(limits.concurrent_requests,1);
});

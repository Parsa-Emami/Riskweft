import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { health, inspectRevision, dispatchRequest, MAX_REVISION_BYTES } from '../../packages/domain/src/index.ts';
const dir=new URL('../fixtures/riskweft/C03/',import.meta.url);
const raw=await Promise.all(['positive.json','expected.json','negative.json','README.md'].map(name=>readFile(new URL(name,dir))));
const [positive,expected,negative]=raw.slice(0,3).map(bytes=>JSON.parse(bytes));
test('C03 real domain version, protocol and positive topology',()=>{
  assert.deepEqual(health(),{version:'0.0.3',protocol:1,capability:'topology-inspection',coreReady:false});
  assert.deepEqual(inspectRevision(JSON.stringify(positive)),{ok:true,projection:expected});
  console.log(JSON.stringify({scope:'C03 topology bootstrap',fixture_sha256:Object.fromEntries(['positive.json','expected.json','negative.json','README.md'].map((name,i)=>['tests/fixtures/riskweft/C03/'+name,createHash('sha256').update(raw[i]).digest('hex')])),health:health(),projection:expected}));
});
for(const c of negative.cases)test('rejects '+c.id,()=>{
  const value=structuredClone(positive);let target=value;for(const part of c.path.slice(0,-1))target=target[part];target[c.path.at(-1)]=c.value;
  const result=inspectRevision(JSON.stringify(value));assert.equal(result.ok,false);assert.equal(result.error.code,c.code);
});
test('rejects invalid JSON and UTF-8 input exceeding limit',()=>{
  assert.equal(inspectRevision('{').error.code,'INVALID_JSON');
  assert.equal(inspectRevision('é'.repeat(MAX_REVISION_BYTES/2+1)).error.code,'INPUT_TOO_LARGE');
});
test('canvas layout and collection order do not change topology projection',()=>{
  const changed=structuredClone(positive);changed.layout={different:{x:999,y:999}};changed.components.reverse();changed.flows.reverse();
  assert.deepEqual(inspectRevision(JSON.stringify(changed)),inspectRevision(JSON.stringify(positive)));
});
test('worker protocol has correlated typed result and rejects unsupported requests',()=>{
  assert.deepEqual(dispatchRequest({protocol:1,id:8,operation:'inspect',text:JSON.stringify(positive)}),{protocol:1,id:8,result:{ok:true,projection:expected}});
  assert.equal(dispatchRequest({protocol:2,id:9,operation:'health'}).result.error.code,'INVALID_REQUEST');
  assert.equal(dispatchRequest({protocol:1,id:10,operation:'inspect',text:42}).result.error.code,'INVALID_REQUEST');
  assert.equal(dispatchRequest({protocol:1,id:-1,operation:'health'}),null);
});
test('bounded collection and hostile extra field are rejected',()=>{
  const changed=structuredClone(positive);changed.components=Array.from({length:201},(_,i)=>({id:'c'+i,kind:'process',boundary_id:null}));
  assert.equal(inspectRevision(JSON.stringify(changed)).error.code,'INVALID_REVISION');
  assert.equal(inspectRevision('{"__proto__":{},"schema_version":1}').error.code,'INVALID_REVISION');
});

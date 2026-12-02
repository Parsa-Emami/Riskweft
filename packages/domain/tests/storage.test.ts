import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {LocalAuthority,SESSION_MS,MAX_OPERATIONS,prepareRevision,digestText,verifySnapshot,planCommit,type Snapshot} from '../src/storage.ts';
const dir=new URL('../../../tests/fixtures/riskweft/C05/',import.meta.url);
const names=['positive.json','negative.json','README.md'];
const bytes=await Promise.all(names.map(n=>readFile(new URL(n,dir))));
const {scope,first,second}=JSON.parse(bytes[0].toString());
const empty:Snapshot={head:null,receipts:[]};
const req=(id:string,generation:number,revision:unknown)=>({operationId:id,expectedGeneration:generation,text:JSON.stringify(revision)});
const code=(name:string)=>(error:unknown)=>!!error&&typeof error==='object'&&'code' in error&&error.code===name;
async function plan(snapshot:Snapshot,request:ReturnType<typeof req>){
  const prepared=prepareRevision(request.text,scope);return planCommit(snapshot,scope,request,prepared,await digestText(prepared.text));
}
test('first and second plans retain semantic head and exact replay receipt',async()=>{
  const a=await plan(empty,req('op-1',0,first));
  await verifySnapshot(a.snapshot,scope);assert.equal(a.result.receipt.generation,1);assert.equal(JSON.parse(a.snapshot.head!.text).layout,undefined);
  const b=await plan(a.snapshot,req('op-2',1,second));await verifySnapshot(b.snapshot,scope);assert.equal(b.result.receipt.generation,2);
  const replay=await plan(b.snapshot,req('op-1',0,first));assert.equal(replay.result.replayed,true);assert.deepEqual(replay.snapshot,b.snapshot);assert.deepEqual(replay.result.receipt,a.result.receipt);
  console.log(JSON.stringify({scope:'C05 storage planning',fixture_sha256:Object.fromEntries(names.map((n,i)=>['tests/fixtures/riskweft/C05/'+n,createHash('sha256').update(bytes[i]).digest('hex')])),first:a.result.receipt,second:b.result.receipt}));
});
test('authorization rejects forged revoked expired and unrelated sessions',()=>{
  let now=100;const auth=new LocalAuthority(scope,()=>now);const token=auth.issue('local-demo');
  auth.check(token,scope);assert.throws(()=>auth.check({},scope),code('IDENTITY_REQUIRED'));
  assert.throws(()=>auth.check({header:'Bearer forged'},scope),code('IDENTITY_REQUIRED'));
  assert.throws(()=>auth.check(token,{...scope,project:'other'}),code('SCOPE_DENIED'));
  assert.throws(()=>auth.check(token,{...scope,owner:'other'}),code('SCOPE_DENIED'));
  assert.throws(()=>auth.issue('local-private'),code('PROVIDER_UNAVAILABLE'));
  now+=SESSION_MS;assert.throws(()=>auth.check(token,scope),code('IDENTITY_EXPIRED'));
  const newToken=auth.issue('local-demo');auth.revoke(newToken);assert.throws(()=>auth.check(newToken,scope),code('IDENTITY_REPLAYED'));
});
test('invalid revision and unrelated scope reject',()=>{
  assert.throws(()=>prepareRevision('{',scope),code('INVALID_REVISION'));
  assert.throws(()=>prepareRevision(JSON.stringify({...first,project_id:'other'}),scope),code('SCOPE_DENIED'));
});
test('stale writes, replay conflicts and reused revision identity reject',async()=>{
  const a=await plan(empty,req('op-1',0,first));
  await assert.rejects(plan(a.snapshot,req('op-2',0,second)),code('STALE_GENERATION'));
  await assert.rejects(plan(a.snapshot,req('op-1',0,second)),code('REPLAY_CONFLICT'));
  await assert.rejects(plan(a.snapshot,req('op-3',1,first)),code('REPLAY_CONFLICT'));
});
test('layout changes do not alter stored content digest',async()=>{
  const a=await plan(empty,req('op-1',0,first));
  const b=await plan(a.snapshot,req('op-1',0,{...first,layout:{api:{x:5,y:8}}}));assert.equal(b.result.replayed,true);
});
test('corrupted bytes, receipt and orphan ledger reject',async()=>{
  const a=await plan(empty,req('op-1',0,first));
  await assert.rejects(verifySnapshot({...a.snapshot,head:{...a.snapshot.head!,text:a.snapshot.head!.text+' '}},scope),code('INTEGRITY_MISMATCH'));
  await assert.rejects(verifySnapshot({...a.snapshot,receipts:[]},scope),code('INTEGRITY_MISMATCH'));
  await assert.rejects(verifySnapshot({...a.snapshot,head:null},scope),code('INTEGRITY_MISMATCH'));
});
test('bounded ledger refuses overflow without eviction',async()=>{
  let snapshot=empty;
  for(let i=0;i<MAX_OPERATIONS;i++)snapshot=(await plan(snapshot,req('op-'+i,i,{...first,revision_id:'r-'+i}))).snapshot;
  await verifySnapshot(snapshot,scope);
  await assert.rejects(plan(snapshot,req('overflow',MAX_OPERATIONS,{...first,revision_id:'overflow'})),code('CAPACITY_EXCEEDED'));
});

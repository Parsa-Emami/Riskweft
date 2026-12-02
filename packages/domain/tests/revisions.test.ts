import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {planRevisionCommit,verifyRevisionSnapshot,revisionArchive,type RevisionSnapshot} from '../src/revisions.ts';
import {prepareRevision,digestText,planCommit} from '../src/storage.ts';
const dir=new URL('../../../tests/fixtures/riskweft/C09/',import.meta.url),names=['positive.json','negative.json','README.md'],raw=names.map(n=>readFileSync(new URL(n,dir)));
const {scope,first,second,third,expected}=JSON.parse(raw[0].toString()),{cases}=JSON.parse(raw[1].toString());
const empty:RevisionSnapshot={head:null,receipts:[],history:[]};
const req=(value:unknown,n:number,parent?:string|null,id='op-'+n)=>({text:JSON.stringify(value),expectedGeneration:n,expectedParentRevisionId:parent,operationId:id});
const code=(name:string)=>(e:unknown)=>!!e&&typeof e==='object'&&'code' in e&&e.code===name;
const one=()=>planRevisionCommit(empty,scope,req(first,0,null));
const two=async()=>planRevisionCommit((await one()).snapshot,scope,req(second,1,first.revision_id));
test('immutable revision chain retains exact historical bytes and parent linkage',async()=>{
  const a=await one(),b=await two(),c=await planRevisionCommit(b.snapshot,scope,req(third,2,second.revision_id));await verifyRevisionSnapshot(c.snapshot,scope);
  assert.deepEqual(c.snapshot.history.map(x=>x.generation),expected.generations);assert.deepEqual(c.snapshot.history.map(x=>x.parentRevisionId),expected.parents);
  assert.deepEqual(c.snapshot.history[0],a.snapshot.history[0]);assert.deepEqual(c.snapshot.history.slice(0,2),b.snapshot.history);assert.equal(c.snapshot.head!.version,3);assert.equal(c.snapshot.history[1].parentDigest,c.snapshot.history[0].digest);
  console.log(JSON.stringify({scope:'C09 revision history',fixture_sha256:Object.fromEntries(names.map((n,i)=>['tests/fixtures/riskweft/C09/'+n,createHash('sha256').update(raw[i]).digest('hex')])),generations:expected.generations,parents:expected.parents}));
});
test('incorrect parent, stale generation and duplicate revision reject',async()=>{
  const a=await one();await assert.rejects(planRevisionCommit(a.snapshot,scope,req(second,1,'wrong')),code(cases.wrong_parent));await assert.rejects(planRevisionCommit(a.snapshot,scope,req(second,0,null,'stale')),code(cases.stale));await assert.rejects(planRevisionCommit(a.snapshot,scope,req(first,1,first.revision_id)),code(cases.duplicate));
});
test('replay returns original receipt and never appends or replaces history',async()=>{
  const b=await two();const replay=await planRevisionCommit(b.snapshot,scope,req({...first,layout:{api:{x:99,y:77}}},0,null));assert.equal(replay.result.replayed,true);assert.deepEqual(replay.additions,[]);assert.deepEqual(replay.snapshot,b.snapshot);
  await assert.rejects(planRevisionCommit(b.snapshot,scope,req(first,0,'wrong')),code(cases.wrong_parent));
});
test('historical bytes, parent, missing record and semantic digest tampering fail closed',async()=>{
  const {snapshot}=await two();for(const change of [(s:RevisionSnapshot)=>{s.history[0].text+=' ';},(s:RevisionSnapshot)=>{s.history[1].parentDigest='0'.repeat(64);},(s:RevisionSnapshot)=>{s.history.shift();},(s:RevisionSnapshot)=>{s.history[0].semanticHash.digest='0'.repeat(64);}]){
    const bad=structuredClone(snapshot);change(bad);await assert.rejects(verifyRevisionSnapshot(bad,scope),code(cases.tampered));
  }
});
test('legacy head anchored without inventing missing payloads or changing receipts',async()=>{
  let legacy:RevisionSnapshot=empty;
  for(const [i,value] of [first,second].entries()){
    const request=req(value,i),prepared=prepareRevision(request.text,scope);legacy={...planCommit(legacy,scope,request,prepared,await digestText(prepared.text)).snapshot,history:[]};
  }
  const archive=await revisionArchive(legacy);assert.equal(archive.unavailableGenerations,1);assert.equal(archive.revisions[0].revisionId,second.revision_id);
  const next=await planRevisionCommit(legacy,scope,req(third,2,second.revision_id));await verifyRevisionSnapshot(next.snapshot,scope);assert.equal(next.snapshot.head!.historyStart,2);assert.deepEqual(next.snapshot.receipts.slice(0,2),legacy.receipts);assert.equal((await revisionArchive(next.snapshot)).unavailableGenerations,1);
});
test('orphan history and head downgrade are rejected',async()=>{
  const {snapshot}=await one();await assert.rejects(verifyRevisionSnapshot({...empty,history:snapshot.history},scope),code(cases.tampered));
  const bad=structuredClone(snapshot);bad.head!.version=2;delete bad.head!.historyStart;await assert.rejects(verifyRevisionSnapshot(bad,scope),code(cases.tampered));
});

test('capacity rejects the sixty-fifth revision without losing any of the first sixty-four',async()=>{
  let snapshot=empty;
  for(let i=0;i<64;i++)snapshot=(await planRevisionCommit(snapshot,scope,req({...first,revision_id:'bounded-'+i},i,i===0?null:'bounded-'+(i-1)))).snapshot;
  await verifyRevisionSnapshot(snapshot,scope);
  assert.equal(snapshot.history.length,64);
  await assert.rejects(planRevisionCommit(snapshot,scope,req({...first,revision_id:'overflow'},64,'bounded-63')),code('CAPACITY_EXCEEDED'));
  assert.equal(snapshot.history[0].revisionId,'bounded-0');
});

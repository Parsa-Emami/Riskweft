import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {canonicalize,semanticHash,hashRevisionText} from '../src/canonical.ts';
import {dispatchHashedRequest,validResponse} from '../src/index.ts';
import {prepareRevision,digestText,planCommit,verifySnapshot,type Snapshot} from '../src/storage.ts';
const dir=new URL('../../../tests/fixtures/riskweft/C08/',import.meta.url),names=['positive.json','expected.json','negative.json','README.md'];
const raw=names.map(n=>readFileSync(new URL(n,dir)));
const [positive,expected,negative]=raw.slice(0,3).map(b=>JSON.parse(b.toString()));
const scope={owner:'local-demo',project:'project-c03'},empty:Snapshot={head:null,receipts:[]};
const reference={algorithm:expected.algorithm,digest:createHash('sha256').update(expected.algorithm+'\n'+expected.canonical).digest('hex')};
function equivalent(){const changed=structuredClone(positive);changed.layout={api:{x:999,y:888}};changed.components.reverse();changed.flows.reverse();changed.trust_boundaries.reverse();return Object.fromEntries(Object.entries(changed).reverse());}
async function commit(snapshot:Snapshot,value:unknown,id='op-1',generation=0,legacy=false){
  const request={operationId:id,expectedGeneration:generation,text:JSON.stringify(value)},prepared=prepareRevision(request.text,scope);
  return planCommit(snapshot,scope,request,prepared,await digestText(prepared.text),legacy?undefined:await semanticHash(prepared.revision));
}
test('exact canonical fixture and independent SHA-256 vector',async()=>{
  assert.equal(canonicalize(positive),expected.canonical);assert.deepEqual(await semanticHash(positive),reference);
  console.log(JSON.stringify({scope:'C08 canonical model',fixture_sha256:Object.fromEntries(names.map((n,i)=>['tests/fixtures/riskweft/C08/'+n,createHash('sha256').update(raw[i]).digest('hex')])),semantic_hash:reference}));
});
test('layout, object keys, entity order and revision identity do not change semantic hash',async()=>{
  const changed=equivalent();assert.equal(canonicalize(changed),expected.canonical);assert.deepEqual(await semanticHash({...changed,revision_id:'other-revision'}),reference);assert.deepEqual(await hashRevisionText('  '+JSON.stringify(changed)),reference);
});
for(const c of negative.cases)test('semantic change alters hash: '+c.field+'/'+(c.key??''),async()=>{
  const changed=structuredClone(positive);
  if(c.index===undefined)changed[c.field]=c.value;else changed[c.field][c.index][c.key]=c.value;
  assert.notEqual((await semanticHash(changed)).digest,reference.digest);
});
test('invalid models and malformed text fail closed',async()=>{
  await assert.rejects(semanticHash({...positive,flows:[{id:'bad',source_id:'missing',target_id:'api'}]}));
  await assert.rejects(hashRevisionText('{'));await assert.rejects(hashRevisionText(' '.repeat(1048577)));
});
test('actual hashed Worker response is correlated and strict',async()=>{
  const response=await dispatchHashedRequest({protocol:1,id:8,operation:'inspect',text:JSON.stringify(positive)});
  assert.equal(validResponse(response),true);assert.deepEqual(response!.result.ok&&'projection' in response!.result&&response!.result.semantic_hash,reference);
  const bad=structuredClone(response)!;if(bad.result.ok&&'projection' in bad.result)bad.result.semantic_hash={algorithm:reference.algorithm,digest:'bad'};
  assert.equal(validResponse(bad),false);
});
test('new receipt accepts reordered semantic replay but not changed semantic content or revision ID',async()=>{
  const a=await commit(empty,positive);await verifySnapshot(a.snapshot,scope);
  const replay=await commit(a.snapshot,equivalent());assert.equal(replay.result.replayed,true);assert.deepEqual(replay.snapshot,a.snapshot);
  await assert.rejects(commit(a.snapshot,{...positive,rule_pack_digest:'b'.repeat(64)}));
  await assert.rejects(commit(a.snapshot,{...positive,revision_id:'different'}));
});
test('legacy bytes remain verifiable and mixed ledger preserves old receipts',async()=>{
  const a=await commit(empty,positive,'op-1',0,true);await verifySnapshot(a.snapshot,scope);assert.equal(a.snapshot.head!.semanticHash,undefined);
  const b=await commit(a.snapshot,{...positive,revision_id:'next'},'op-2',1);await verifySnapshot(b.snapshot,scope);
  assert.deepEqual(b.snapshot.receipts[0],a.snapshot.receipts[0]);assert.deepEqual(b.snapshot.head!.semanticHash,reference);
  assert.equal((await commit(b.snapshot,positive,'op-1',0)).result.replayed,true);
});
test('tampered semantic hash in head and ledger rejects even if byte digest remains valid',async()=>{
  const a=await commit(empty,positive);const bad=structuredClone(a.snapshot);
  bad.head!.semanticHash!.digest='0'.repeat(64);bad.receipts[0].semanticHash!.digest='0'.repeat(64);
  await assert.rejects(verifySnapshot(bad,scope),(e:unknown)=>!!e&&typeof e==='object'&&'code' in e&&e.code==='INTEGRITY_MISMATCH');
});

test('version two head rejects removed hash and later legacy receipt downgrade',async()=>{
  const a=await commit(empty,positive);assert.equal(a.snapshot.head!.version,2);
  const bad=structuredClone(a.snapshot);delete bad.head!.semanticHash;delete bad.receipts[0].semanticHash;
  await assert.rejects(verifySnapshot(bad,scope),(e:unknown)=>!!e&&typeof e==='object'&&'code' in e&&e.code==='INTEGRITY_MISMATCH');
  await assert.rejects(commit(a.snapshot,{...positive,revision_id:'legacy-downgrade'},'op-2',1,true));
});

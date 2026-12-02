import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {evaluateThreats,verifyThreatEvidence,dispatchThreatEvaluation,EVIDENCE_ALGORITHM,MITIGATION_ALGORITHM,PROVENANCE_ALGORITHM} from '../src/threats.ts';
import {evaluateArchitecture} from '../src/evaluation.ts';
import {bundledStrideText} from '../src/rules/stride.ts';
const root=new URL('../../../tests/fixtures/riskweft/C17/',import.meta.url),names=['positive.json','negative.json','README.md'],raw=names.map(n=>readFileSync(new URL(n,root))),positive=JSON.parse(raw[0].toString()),negative=JSON.parse(raw[1].toString()),model=positive.revision;
const run=(revision:any=model,pack=bundledStrideText,options={})=>evaluateThreats(JSON.stringify(revision),pack,options);
const good=async(revision:any=model,pack=bundledStrideText)=>{const r=await run(revision,pack);assert.ok(r.ok,JSON.stringify(r));if(!r.ok)throw Error(r.code);return r;};
const sha=(s:string)=>createHash('sha256').update(s).digest('hex');
const hash=(algorithm:string,body:unknown)=>sha(algorithm+'\n'+JSON.stringify(body));
const verify=(result:unknown,revision:any=model)=>verifyThreatEvidence(JSON.stringify(revision),bundledStrideText,JSON.stringify(result));
test('exact C16 evaluation preserved; complete versioned threat chain and independent digest proof',async()=>{
  const result=await good(),{report,provenance}=result;assert.deepEqual({ok:true,report},await evaluateArchitecture(JSON.stringify(model),bundledStrideText));assert.equal(report.evaluation_hash.digest,positive.expected.evaluation_digest);assert.equal(provenance.threats.length,positive.expected.threat_count);
  for(const [i,t] of provenance.threats.entries()){
    const {evidence_hash,...body}=t;assert.equal(evidence_hash.digest,hash(EVIDENCE_ALGORITHM,body));assert.equal(t.id,report.findings[i].id);assert.deepEqual(t.semantic_hash,report.semantic_hash);assert.equal(t.rule_version,report.findings[i].rule_version);assert.equal(t.pack_digest,report.pack_digest);assert.equal(t.revision_id,report.revision_id);assert.equal(t.evaluation_digest,report.evaluation_hash.digest);assert.equal(t.facts.length,positive.expected.facts_per_threat);assert.equal(t.mitigation.id,hash(MITIGATION_ALGORITHM,[t.id,t.mitigation.description]));assert.equal(t.mitigation.threat_id,t.id);assert.equal(t.mitigation.implementation_verified,false);
  }
  const {provenance_hash,...body}=provenance;assert.equal(provenance_hash.digest,hash(PROVENANCE_ALGORITHM,body));assert.deepEqual(await verify(result),result);
  console.log(JSON.stringify({scope:'C17 provenance',fixture_sha256:Object.fromEntries(names.map((n,i)=>['tests/fixtures/riskweft/C17/'+n,sha(raw[i].toString())])),evaluation_digest:report.evaluation_hash.digest,provenance_digest:provenance_hash.digest,threat_ids:provenance.threats.map(t=>t.id),evidence_digests:provenance.threats.map(t=>t.evidence_hash.digest),mitigation_ids:provenance.threats.map(t=>t.mitigation.id),facts_per_threat:20}));
});
test('distinguish absent metadata, explicit null, outside boundary and derived crossing',async()=>{
  const t=(await good()).provenance.threats[0];const get=(subject:string,field:string)=>t.facts.find(f=>f.subject===subject&&f.field===field);
  assert.deepEqual(get('flow','authentication'),{subject:'flow',entity_id:'request',field:'authentication',state:'missing',value:null});assert.equal(get('source','boundary_id')?.state,'declared');assert.equal(get('source','boundary_id')?.value,null);assert.equal(get('source-boundary','id')?.state,'not-applicable');assert.equal(get('target-boundary','id')?.value,'service');assert.equal(get('flow','crossing')?.state,'derived');assert.equal(get('flow','crossing')?.value,true);assert.ok(t.assumptions.some(x=>x.includes('not proof')));
});
test('all declared component, boundary and flow facts are retained even when not rule operands',async()=>{
  const revision={...model,components:model.components.map((c:any)=>c.id==='api'?{...c,name:'API',owner:'Platform'}:c),trust_boundaries:[{id:'service',name:'Service',owner:'Ops'}],flows:model.flows.map((f:any)=>f.id==='request'?{...f,protocol:'https',data_classification:'restricted'}:f)};
  const t=(await good(revision)).provenance.threats[0];for(const [subject,field,value] of [['target','name','API'],['target','owner','Platform'],['target-boundary','name','Service'],['target-boundary','owner','Ops'],['flow','protocol','https'],['flow','data_classification','restricted']])assert.equal(t.facts.find(f=>f.subject===subject&&f.field===field)?.value,value);
});
test('replay, reordered model and layout preserve provenance bytes',async()=>{
  const pack=JSON.parse(bundledStrideText);pack.rules.reverse();for(const rule of pack.rules)rule.conditions.reverse();
  const changed={...model,components:[...model.components].reverse(),flows:[...model.flows].reverse(),layout:{api:{x:999,y:555}}};assert.deepEqual(await good(changed,JSON.stringify(pack)),await good());
});
test('new revision changes evidence but remaining stable threat and mitigation IDs survive',async()=>{
  const first=await good(),next=await good({...model,revision_id:'revision-next',flows:model.flows.map((f:any)=>f.id==='request'?{...f,authentication:'mTLS'}:f)});
  assert.equal(next.provenance.threats.length,2);for(const t of next.provenance.threats){const prior=first.provenance.threats.find(p=>p.id===t.id)!;assert.ok(prior);assert.equal(t.mitigation.id,prior.mitigation.id);assert.notEqual(t.evidence_hash.digest,prior.evidence_hash.digest);}
  assert.notEqual(next.provenance.provenance_hash.digest,first.provenance.provenance_hash.digest);
});
for(const c of negative.cases)test('reject '+c.id,async()=>{const r=await run({...model,...c.patch});assert.ok(!r.ok&&r.code===c.code,JSON.stringify(r));assert.equal(Object.hasOwn(r,'provenance'),false);});
test('reject altered evidence, mitigation, revision, rule version, duplicates and omissions',async()=>{
  const source=await good();for(const mutate of [(r:any)=>r.provenance.threats[0].facts[0].value='changed',(r:any)=>r.provenance.threats[0].mitigation.description='changed',(r:any)=>r.provenance.threats[0].revision_id='other',(r:any)=>r.provenance.threats[0].rule_version=99,(r:any)=>r.provenance.threats.push(r.provenance.threats[0]),(r:any)=>r.provenance.threats.pop()]){
    const altered=structuredClone(source);mutate(altered);const r=await verify(altered);assert.ok(!r.ok&&r.code==='PROVENANCE_MISMATCH');
  }
});
test('reject self-consistent rehashed fraudulent evidence against original source',async()=>{
  const result=await good(),t=result.provenance.threats[0];t.facts[0].value='fabricated';const {evidence_hash,...body}=t;t.evidence_hash={...evidence_hash,digest:hash(EVIDENCE_ALGORITHM,body)};const {provenance_hash,...proof}=result.provenance;result.provenance.provenance_hash={...provenance_hash,digest:hash(PROVENANCE_ALGORITHM,proof)};const r=await verify(result);assert.ok(!r.ok&&r.code==='PROVENANCE_MISMATCH');
});
test('same semantic model but wrong revision cannot reuse old provenance',async()=>{const r=await verify(await good(),{...model,revision_id:'different'});assert.ok(!r.ok&&r.code==='PROVENANCE_MISMATCH');});
test('empty result retains complete evaluation binding',async()=>{const r=await good({...model,flows:[]});assert.equal(r.provenance.threats.length,0);assert.equal(r.provenance.evaluation_digest,r.report.evaluation_hash.digest);});
test('missing provider, cancellation, deadline and malformed evidence fail closed',async()=>{
  const ctrl=new AbortController();ctrl.abort();const cancelled=await run(model,bundledStrideText,{signal:ctrl.signal});assert.ok(!cancelled.ok&&cancelled.code==='CANCELLED');
  const expired=await run(model,bundledStrideText,{deadlineMs:0});assert.ok(!expired.ok&&expired.code==='DEADLINE_EXCEEDED');
  for(const text of ['{',' '.repeat(4194305)])assert.equal((await verifyThreatEvidence(JSON.stringify(model),bundledStrideText,text)).ok,false);
  const original=Object.getOwnPropertyDescriptor(globalThis,'crypto')!;try{Object.defineProperty(globalThis,'crypto',{value:undefined,configurable:true});const r=await run();assert.ok(!r.ok&&r.code==='HASH_UNAVAILABLE',JSON.stringify(r));}finally{Object.defineProperty(globalThis,'crypto',original);}
});
test('actual worker dispatch contract returns complete provenance for correlated request',async()=>{
  const messages:any[]=[];await dispatchThreatEvaluation({protocol:1,id:17,revisionText:JSON.stringify(model),packText:bundledStrideText},m=>messages.push(m));assert.equal(messages.at(-1).id,17);assert.deepEqual(JSON.parse(messages.at(-1).text),await good());
  const rejected:any[]=[];await dispatchThreatEvaluation({protocol:2,id:17,revisionText:JSON.stringify(model),packText:bundledStrideText},m=>rejected.push(m));assert.equal(JSON.parse(rejected[0].text).code,'INVALID_REQUEST');
});

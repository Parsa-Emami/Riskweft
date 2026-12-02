import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {evaluateArchitecture,validEvaluationRequest,dispatchEvaluation,EVALUATION_ALGORITHM,FINDING_ID_ALGORITHM,EVALUATION_LIMITS} from '../src/evaluation.ts';
import {bundledStrideText,inspectStride} from '../src/rules/stride.ts';
import {compileRulePack} from '../src/rules/compiler.ts';
const root=new URL('../../../tests/fixtures/riskweft/C16/',import.meta.url),names=['positive.json','negative.json','README.md'],raw=names.map(n=>readFileSync(new URL(n,root))),positive=JSON.parse(raw[0].toString()),negative=JSON.parse(raw[1].toString()),model=positive.revision;
const run=(revision:any=model,pack=bundledStrideText,options={})=>evaluateArchitecture(JSON.stringify(revision),pack,options);
const good=async(revision:any=model,pack=bundledStrideText)=>{const r=await run(revision,pack);assert.ok(r.ok,JSON.stringify(r));if(!r.ok)throw Error(r.code);return r.report;};
const sha=(text:string)=>createHash('sha256').update(text).digest('hex');
test('reference full evaluation and independently computed stable IDs and report digest',async()=>{
  const r=await good();assert.deepEqual(r.findings.map(f=>[f.flow_id,f.rule_id]),positive.expected.findings);assert.equal(r.counts.evaluated_pairs,positive.expected.evaluated_pairs);assert.equal(r.counts.flows,2);assert.equal(r.counts.rules,8);
  for(const f of r.findings){assert.equal(f.id,sha(FINDING_ID_ALGORITHM+'\n'+JSON.stringify([r.project_id,r.pack_id,f.rule_id,f.rule_version,f.flow_id])));assert.ok(f.facts.every(f=>f.matched));assert.ok(f.mitigation&&f.explanation);}
  const {evaluation_hash,...body}=r;assert.equal(evaluation_hash.digest,sha(EVALUATION_ALGORITHM+'\n'+JSON.stringify(body)));console.log(JSON.stringify({scope:'C16 evaluation',fixture_sha256:Object.fromEntries(names.map((n,i)=>['tests/fixtures/riskweft/C16/'+n,sha(raw[i].toString())])),pack_digest:r.pack_digest,evaluation_digest:evaluation_hash.digest,finding_ids:r.findings.map(f=>f.id),counts:r.counts}));
});
test('replay produces byte-identical complete report',async()=>assert.deepEqual(await good(),await good()));
test('reordered entities, conditions, rules and layout preserve evaluation',async()=>{
  const pack=JSON.parse(bundledStrideText);pack.rules.reverse();for(const rule of pack.rules)rule.conditions.reverse();
  const changed={...model,components:[...model.components].reverse(),flows:[...model.flows].reverse(),trust_boundaries:[...model.trust_boundaries].reverse(),layout:{api:{x:999,y:55}}};
  assert.deepEqual(await good(changed,JSON.stringify(pack)),await good());
});
test('authentication removes spoofing finding but stable IDs of remaining findings survive revision change',async()=>{
  const original=await good(),changed=await good({...model,revision_id:'next-evaluation',flows:model.flows.map((f:any)=>f.id==='request'?{...f,authentication:'mTLS'}:f)});
  assert.equal(changed.findings.some(f=>f.rule_id===negative.authenticated_expected_removed),false);assert.deepEqual(changed.findings.map(f=>f.id),original.findings.filter(f=>f.rule_id!==negative.authenticated_expected_removed).map(f=>f.id));assert.notEqual(changed.semantic_hash.digest,original.semantic_hash.digest);assert.notEqual(changed.evaluation_hash.digest,original.evaluation_hash.digest);
});
test('all-flow findings agree with C15 single-flow predicate preview',async()=>{
  const report=await good();for(const flow of model.flows){const one=await inspectStride(JSON.stringify(model),flow.id);assert.ok(one.ok);if(!one.ok)throw Error(one.code);assert.deepEqual(report.findings.filter(f=>f.flow_id===flow.id).map(f=>f.rule_id),one.outcomes.filter(r=>r.matched).map(r=>r.id));}
});
for(const c of negative.cases)test('reject '+c.id,async()=>{const r=await run({...model,...c.patch});assert.equal(r.ok,false);if(!r.ok)assert.equal(r.code,c.code);assert.equal(Object.hasOwn(r,'report'),false);});
test('empty architecture yields explicit complete zero-finding report',async()=>{const r=await good({...model,components:[],flows:[],trust_boundaries:[],layout:{}});assert.equal(r.status,'complete');assert.equal(r.counts.evaluated_pairs,0);assert.deepEqual(r.findings,[]);});
test('all valid custom declarative packs use their exact bound digest',async()=>{
  const pack=JSON.parse(bundledStrideText);pack.id='custom-pack';pack.rules=[{...pack.rules[0],id:'custom-rule',match:'any',conditions:[{field:'crossing',op:'eq',value:true},{field:'flow.protocol',op:'eq',value:'https'}]}];const text=JSON.stringify(pack),c=await compileRulePack(text);assert.ok(c.ok);if(!c.ok)throw Error(c.code);
  const r=await good({...model,rule_pack_digest:c.compiled.digest},text);assert.equal(r.findings.length,1);assert.equal(r.findings[0].facts.some(f=>!f.matched),true);assert.equal(r.pack_id,'custom-pack');assert.notEqual(r.findings[0].id,(await good()).findings[0].id);
});
test('tampered pack, invalid executable condition and oversized input cannot publish report',async()=>{
  const pack=JSON.parse(bundledStrideText);pack.rules[0].title='changed';const changed=await run(model,JSON.stringify(pack));assert.ok(!changed.ok&&changed.code==='PACK_DIGEST_MISMATCH');
  pack.rules[0].conditions[0].op='eval';const bad=await run(model,JSON.stringify(pack));assert.ok(!bad.ok&&bad.code==='UNKNOWN_OPERATOR');
  const oversize=await evaluateArchitecture(' '.repeat(1048577),bundledStrideText);assert.ok(!oversize.ok&&oversize.code==='INPUT_TOO_LARGE');
});
test('500-flow cyclic high-degree graph fully evaluated with monotonic progress',async()=>{
  const graph={...model,flows:Array.from({length:500},(_,i)=>({id:'loop-'+i,source_id:'api',target_id:i%2?'store':'api'}))};
  const ticks:any[]=[];const r=await run(graph,bundledStrideText,{onProgress:(p:any)=>ticks.push(p)});assert.ok(r.ok,JSON.stringify(r));if(!r.ok)throw Error(r.code);assert.equal(r.report.counts.evaluated_pairs,4000);assert.equal(r.report.findings.length,0);assert.deepEqual(ticks[0],{completed:0,total:500});assert.deepEqual(ticks.at(-1),{completed:500,total:500});assert.ok(ticks.every((t,i)=>i===0||t.completed>=ticks[i-1].completed));
  assert.equal((await run({...graph,flows:[...graph.flows,{id:'extra',source_id:'api',target_id:'api'}]})).ok,false);
});
test('cancel before and during processing, invalid deadline, no partial report',async()=>{
  const controller=new AbortController();const r=await run(model,bundledStrideText,{signal:controller.signal,onProgress:()=>controller.abort()});assert.ok(!r.ok&&r.code==='CANCELLED');assert.equal(Object.hasOwn(r,'report'),false);
  const expired=await run(model,bundledStrideText,{deadlineMs:0});assert.ok(!expired.ok&&expired.code==='DEADLINE_EXCEEDED');
});
test('bounded report with excessive matches returns explicit failure',async()=>{
  const base=JSON.parse(bundledStrideText),pack={...base,id:'bounded-pack',rules:Array.from({length:64},(_,i)=>({...base.rules[0],id:'rule-'+i,conditions:[{field:'crossing',op:'eq',value:true}]}))};
  const text=JSON.stringify(pack),c=await compileRulePack(text);assert.ok(c.ok);if(!c.ok)throw Error(c.code);
  const graph={...model,rule_pack_digest:c.compiled.digest,flows:Array.from({length:65},(_,i)=>({id:'flow-'+i,source_id:'client',target_id:'api'}))};
  const result=await run(graph,text);assert.ok(!result.ok&&['LIMIT_EXCEEDED','DEADLINE_EXCEEDED'].includes(result.code),JSON.stringify(result).slice(0,300));assert.equal(Object.hasOwn(result,'report'),false);
});
test('typed request rejects unknown fields and version and dispatch correlates exact id',async()=>{
  const req={protocol:1,id:9,revisionText:JSON.stringify(model),packText:bundledStrideText};assert.ok(validEvaluationRequest(req));assert.equal(validEvaluationRequest({...req,extra:true}),false);assert.equal(validEvaluationRequest({...req,protocol:2}),false);
  const messages:any[]=[];await dispatchEvaluation(req,m=>messages.push(m));assert.equal(messages.at(-1).id,9);assert.equal(messages.at(-1).type,'result');assert.deepEqual(JSON.parse(messages.at(-1).text).report,await good());
  const rejected:any[]=[];await dispatchEvaluation({...req,protocol:2},m=>rejected.push(m));assert.equal(JSON.parse(rejected[0].text).code,'INVALID_REQUEST');
});

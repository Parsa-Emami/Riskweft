import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {compileBundledStride,inspectStride,bundledStrideText} from '../src/rules/stride.ts';
import {compileRulePack,probeRule,attachRuleDigest} from '../src/rules/compiler.ts';
import {semanticHash} from '../src/canonical.ts';
const dir=new URL('../../../tests/fixtures/riskweft/C15/',import.meta.url),names=['positive.json','negative.json','README.md'],raw=names.map(n=>readFileSync(new URL(n,dir)));
const positive=JSON.parse(raw[0].toString()).cases,negative=JSON.parse(raw[1].toString()).cases;
const compiled=await compileBundledStride();if(!compiled.ok)throw Error(compiled.code);
const digest=compiled.compiled.digest,pack=compiled.compiled.pack;
const bound=(revision:any)=>JSON.stringify({...revision,rule_pack_digest:digest});
const baseline=positive[0].revision;
test('eight distinct bundled rules cover six categories and every rule has positive and negative fixtures',()=>{
  assert.equal(pack.rules.length,8);assert.equal(new Set(pack.rules.map(r=>r.category)).size,6);
  assert.deepEqual(positive.map((c:any)=>c.rule_id).sort(),pack.rules.map(r=>r.id));assert.deepEqual(negative.map((c:any)=>c.rule_id).sort(),pack.rules.map(r=>r.id));
  console.log(JSON.stringify({scope:'C15 stride',fixture_sha256:Object.fromEntries(names.map((n,i)=>['tests/fixtures/riskweft/C15/'+n,createHash('sha256').update(raw[i]).digest('hex')])),pack_digest:digest,rule_ids:pack.rules.map(r=>r.id),categories:6,positive:positive.length,negative:negative.length}));
});
for(const c of [...positive,...negative])test(c.rule_id+' '+(c.matched?'positive':'negative'),async()=>{
  const result=await inspectStride(bound(c.revision),c.flow_id);assert.equal(result.ok,true);if(!result.ok)throw Error(result.code);
  const outcome=result.outcomes.find(r=>r.id===c.rule_id)!;assert.equal(outcome.matched,c.matched,c.reason);assert.ok(outcome.explanation.includes('observed'));assert.ok(outcome.mitigation);assert.equal(outcome.facts.length,pack.rules.find(r=>r.id===c.rule_id)!.conditions.length);
  assert.equal(outcome.matched,outcome.facts.every(f=>f.matched));assert.equal(result.pack_digest,digest);assert.deepEqual(result.semantic_hash,await semanticHash(JSON.parse(bound(c.revision))));
});
test('digest mismatch and missing digest fail closed',async()=>{
  for(const revision of [baseline,{...baseline,rule_pack_digest:'0'.repeat(64)}]){const result=await inspectStride(JSON.stringify(revision),'request');assert.equal(result.ok,false);if(!result.ok)assert.equal(result.code,'PACK_DIGEST_MISMATCH');}
});
test('reordered model and layout changes preserve outcomes and identity',async()=>{
  const original=await inspectStride(bound(baseline),'request');const other=await inspectStride(bound({...baseline,components:[...baseline.components].reverse(),layout:{api:{x:999,y:999}}}),'request');assert.deepEqual(other,original);
});
test('changed model fact changes explained outcome and semantic hash',async()=>{
  const original=await inspectStride(bound(baseline),'request'),other=await inspectStride(bound(negative[0].revision),'request');assert.ok(original.ok&&other.ok);if(!original.ok||!other.ok)throw Error('rejected');
  assert.notEqual(original.semantic_hash.digest,other.semantic_hash.digest);assert.equal(original.outcomes.find(r=>r.id==='RW-REF-SPOOF-001')!.matched,true);assert.equal(other.outcomes.find(r=>r.id==='RW-REF-SPOOF-001')!.matched,false);
});
test('bounded cyclic and high-degree model, over-limit and invalid inputs',async()=>{
  const graph={...baseline,flows:Array.from({length:500},(_,i)=>({id:'loop-'+i,source_id:i%2?'client':'api',target_id:'api'}))};const result=await inspectStride(bound(graph),'loop-0');assert.ok(result.ok);
  for(const input of [bound({...graph,flows:[...graph.flows,{id:'overflow',source_id:'api',target_id:'api'}]}),'{','{"__proto__":{}}',' '.repeat(1048577)])assert.equal((await inspectStride(input,'loop-0')).ok,false);
  const missing=await inspectStride(bound(baseline),'missing');assert.equal(missing.ok,false);if(!missing.ok)assert.equal(missing.code,'UNKNOWN_FLOW');
});
test('deadline and cancellation return no partial results',async()=>{
  const c=new AbortController();c.abort();for(const [options,code] of [[{signal:c.signal},'CANCELLED'],[{deadlineMs:0},'DEADLINE_EXCEEDED']] as const){const result=await inspectStride(bound(baseline),'request',options);assert.equal(result.ok,false);if(!result.ok)assert.equal(result.code,code);assert.equal(Object.hasOwn(result,'outcomes'),false);}
});
test('uncompiled direct probe rejects unsupported operators and empty predicates',()=>{
  const rule=pack.rules[0];for(const bad of [{...rule,conditions:[{field:'crossing',op:'eval',value:'x'}]},{...rule,conditions:[]},{...rule,conditions:[{field:'constructor',op:'eq',value:'x'}]},{...rule,conditions:[{field:'crossing',op:'eq',value:'true'}]}])assert.throws(()=>probeRule(bad as any,baseline,'request'));
});
test('pack content identity is deterministic and reference rule is retained',async()=>{
  const reversed=await compileRulePack(JSON.stringify({...pack,rules:[...pack.rules].reverse().map(r=>({...r,conditions:[...r.conditions].reverse()}))}));assert.deepEqual(reversed,compiled);
  const attached=attachRuleDigest(JSON.stringify(baseline),digest);assert.ok(attached.ok);assert.equal(JSON.parse(bundledStrideText).rules.length,8);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {compileRulePack,attachRuleDigest,probeRule,RULE_HASH_ALGORITHM,RULE_LIMITS} from '../src/rules/compiler.ts';
import {semanticHash} from '../src/canonical.ts';
const dir=new URL('../../../tests/fixtures/riskweft/C14/',import.meta.url),names=['positive.json','negative.json','README.md'],raw=names.map(n=>readFileSync(new URL(n,dir)));
const {revision,pack,expected}=JSON.parse(raw[0].toString()),{cases}=JSON.parse(raw[1].toString()),text=JSON.stringify(pack);
async function compile(value:unknown=pack){const result=await compileRulePack(JSON.stringify(value));assert.equal(result.ok,true);if(!result.ok)throw Error(result.code);return result.compiled;}
async function reject(value:unknown,code:string){const result=await compileRulePack(JSON.stringify(value));assert.equal(result.ok,false);if(!result.ok)assert.equal(result.code,code);}
test('strict compiler produces versioned canonical pack and independently computed digest',async()=>{
  const compiled=await compile();assert.equal(compiled.algorithm,RULE_HASH_ALGORITHM);assert.deepEqual(compiled.pack.rules.map(r=>r.id),expected.ordered_rule_ids);
  assert.equal(compiled.digest,createHash('sha256').update(RULE_HASH_ALGORITHM+'\n'+JSON.stringify(compiled.pack)).digest('hex'));
  console.log(JSON.stringify({scope:'C14 rules',fixture_sha256:Object.fromEntries(names.map((n,i)=>['tests/fixtures/riskweft/C14/'+n,createHash('sha256').update(raw[i]).digest('hex')])),digest:compiled.digest,expected}));
});
for(const c of cases)test('reject '+c.id,async()=>reject({...pack,rules:[{...pack.rules[0],conditions:[c.condition]}]},c.code));
test('reordered rule and predicate collections and object keys produce identical canonical bytes',async()=>{
  const reordered={rules:[...pack.rules].reverse().map((r:any)=>({...r,conditions:[...r.conditions].reverse().map((c:any)=>Object.fromEntries(Object.entries(c).reverse()))})),version:1,id:pack.id,schema_version:1};
  assert.deepEqual(await compile(reordered),await compile());
});
test('rule meaning and rule version changes alter digest',async()=>{
  const before=await compile();const changed=await compile({...pack,rules:[{...pack.rules[0],conditions:[{field:'crossing',op:'eq',value:false}]}]});assert.notEqual(changed.digest,before.digest);
  assert.notEqual((await compile({...pack,version:2})).digest,before.digest);
  assert.notEqual((await compile({...pack,rules:pack.rules.map((r:any)=>({...r,version:2}))})).digest,before.digest);
});
test('duplicate rule IDs, duplicate conditions and empty collections rejected',async()=>{
  await reject({...pack,rules:[pack.rules[0],pack.rules[0]]},'DUPLICATE_RULE_ID');
  await reject({...pack,rules:[{...pack.rules[0],conditions:[pack.rules[0].conditions[0],pack.rules[0].conditions[0]]}]},'DUPLICATE_CONDITION');
  await reject({...pack,rules:[]},'INVALID_PACK');await reject({...pack,rules:[{...pack.rules[0],conditions:[]}]},'INVALID_PACK');
});
test('invalid versions and executable extra fields rejected',async()=>{
  await reject({...pack,schema_version:2},'UNSUPPORTED_VERSION');await reject({...pack,version:0},'INVALID_PACK');await reject({...pack,rules:[{...pack.rules[0],version:0}]},'INVALID_PACK');
  await reject({...pack,script:'globalThis.sentinel=1'},'INVALID_PACK');await reject({...pack,rules:[{...pack.rules[0],target:'script'}]},'INVALID_PACK');
});
test('strict JSON rejects decoded duplicate keys, prototype keys, malformed and deeply nested input',async()=>{
  for(const [input,code] of [['{"schema_version":1,"schema_vers\\u0069on":1}','DUPLICATE_KEY'],['{"__pr\\u006fto__":{}}','UNSAFE_KEY'],['{','INVALID_JSON'],['['.repeat(18)+']'.repeat(18),'LIMIT_EXCEEDED']]){const result=await compileRulePack(input);assert.equal(result.ok,false);if(!result.ok)assert.equal(result.code,code);}
});
test('byte and high-degree condition/rule limits fail closed without partial results',async()=>{
  assert.equal((await compileRulePack(text+' '.repeat(RULE_LIMITS.bytes-Buffer.byteLength(text)))).ok,true);
  const over=await compileRulePack(text+' '.repeat(RULE_LIMITS.bytes-Buffer.byteLength(text)+1));assert.equal(over.ok,false);if(!over.ok)assert.equal(over.code,'LIMIT_EXCEEDED');
  await reject({...pack,rules:Array.from({length:65},(_,i)=>({...pack.rules[0],id:'rule-'+i}))},'LIMIT_EXCEEDED');
  await reject({...pack,rules:[{...pack.rules[0],conditions:Array.from({length:17},(_,i)=>({field:'flow.authentication',op:'eq',value:'a'+i}))}]},'LIMIT_EXCEEDED');
});
test('cycles are not serializable input; cancellation and deadline are explicit',async()=>{
  const cyclic:any={};cyclic.self=cyclic;const result=await compileRulePack(cyclic);assert.equal(result.ok,false);if(!result.ok)assert.equal(result.code,'INVALID_REQUEST');
  const controller=new AbortController();controller.abort();const cancelled=await compileRulePack(text,{signal:controller.signal});assert.equal(cancelled.ok,false);if(!cancelled.ok)assert.equal(cancelled.code,'CANCELLED');
  const timed=await compileRulePack(text,{deadlineMs:0});assert.equal(timed.ok,false);if(!timed.ok)assert.equal(timed.code,'DEADLINE_EXCEEDED');
});
test('single-flow predicate explains reference match and authentication change',async()=>{
  const {pack:compiled}=await compile(),rule=compiled.rules.find(r=>r.id==='RW-REF-SPOOF-001')!;
  const before=probeRule(rule,revision,'request');assert.equal(before.matched,expected.reference_match);assert.equal(before.facts.find(f=>f.field==='flow.authentication')!.actual,undefined);
  const after=probeRule(rule,{...revision,flows:revision.flows.map((f:any)=>f.id==='request'?{...f,authentication:'mTLS'}:f)},'request');assert.equal(after.matched,expected.authenticated_match);assert.equal(after.facts.find(f=>f.field==='flow.authentication')!.matched,false);
  assert.equal(probeRule(rule,revision,'persist').matched,false);
});
test('presence, missing and inequality semantics distinguish absent from null',async()=>{
  const {pack:compiled}=await compile({...pack,rules:[{...pack.rules[0],match:'any',conditions:[{field:'source.boundary_id',op:'eq',value:null},{field:'flow.authentication',op:'neq',value:'mTLS'},{field:'flow.protocol',op:'present'}]}]});
  const result=probeRule(compiled.rules[0],revision,'request');assert.equal(result.matched,true);assert.equal(result.facts.find(f=>f.field==='flow.authentication')!.matched,false);assert.equal(result.facts.find(f=>f.field==='source.boundary_id')!.matched,true);
});
test('bounded cyclic high-degree architecture probe does not traverse graph',async()=>{
  const {pack:compiled}=await compile(),rule=compiled.rules.find(r=>r.id==='RW-REF-SPOOF-001')!;
  const graph={...revision,flows:Array.from({length:500},(_,i)=>({id:'loop-'+i,source_id:i%2?'client':'api',target_id:'api'}))};
  assert.equal(probeRule(rule,graph,'loop-1').matched,true);assert.equal(probeRule(rule,graph,'loop-0').matched,false);assert.throws(()=>probeRule(rule,{...graph,flows:[...graph.flows,{id:'overflow',source_id:'api',target_id:'api'}]},'loop-1'));
});
test('attach digest changes semantic identity only, preserves layout and revision identity',async()=>{
  const compiled=await compile(),result=attachRuleDigest(JSON.stringify(revision),compiled.digest);assert.equal(result.ok,true);if(!result.ok)throw Error(result.code);
  const next=JSON.parse(result.text);assert.deepEqual(next,{...revision,rule_pack_digest:compiled.digest});assert.notEqual((await semanticHash(next)).digest,(await semanticHash(revision)).digest);assert.equal(attachRuleDigest(JSON.stringify(revision),'invalid').ok,false);
});

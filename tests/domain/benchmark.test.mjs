import test from 'node:test';
import assert from 'node:assert/strict';
import {scenario,positive,negative,makeWorkload,validateRecipe,fixtureHashes,summarize} from '../../scripts/benchmark-workload.mjs';
import {readDraft} from '../../packages/domain/src/editor.ts';
import {semanticHash} from '../../packages/domain/src/canonical.ts';
import {evaluateThreats} from '../../packages/domain/src/threats.ts';
import {bundledStrideText,compileBundledStride} from '../../packages/domain/src/rules/stride.ts';
const compiled=await compileBundledStride();assert.equal(compiled.ok,true);const digest=compiled.compiled.digest;
test('C28 target recipe expands deterministically at contract limits; canvas is projection',async()=>{
 const target=makeWorkload(positive,digest),moved=makeWorkload(positive,digest,'layout');
 assert.deepEqual(makeWorkload(positive,digest),target);assert.equal(target.components.length,200);assert.equal(target.flows.length,500);assert.equal(target.trust_boundaries.length,200);assert.ok(readDraft(JSON.stringify(target)).ok);assert.deepEqual(await semanticHash(target),await semanticHash(moved));assert.equal(Object.keys(fixtureHashes()).length,4);
});
test('C28 malformed and excess inputs fail closed before evaluation',async()=>{
 assert.throws(()=>validateRecipe({...positive,...negative.malformed}),/Unsupported/);assert.throws(()=>makeWorkload(positive,''),/digest unavailable/);assert.throws(()=>makeWorkload(positive,digest,'unknown'),/variant/);
 const excess=await evaluateThreats(JSON.stringify(makeWorkload(positive,digest,'over-limit')),bundledStrideText);assert.equal(excess.ok,false);assert.equal(excess.code,negative.expected_over_limit);assert.equal('report'in excess,false);
 const oversized=await evaluateThreats(' '.repeat(negative.oversize_bytes),bundledStrideText);assert.equal(oversized.ok,false);assert.equal(oversized.code,negative.expected_oversize);
});
test('C28 cancellation and explicit deadline return no partial report; percentile is nearest rank',async()=>{
 const text=JSON.stringify(makeWorkload(positive,digest)),abort=new AbortController();const result=await evaluateThreats(text,bundledStrideText,{signal:abort.signal,onProgress:()=>abort.abort()});assert.equal(result.ok,false);assert.equal(result.code,negative.expected_cancel);assert.equal('report'in result,false);
 const timed=await evaluateThreats(text,bundledStrideText,{deadlineMs:0.01});assert.equal(timed.ok,false);assert.equal(timed.code,negative.expected_timeout);
 assert.deepEqual(summarize([5,2,4,1,3]),{samples_ms:[5,2,4,1,3],min_ms:1,p50_ms:3,p95_ms:5,max_ms:5});assert.throws(()=>summarize([]));assert.equal(scenario.samples,10);
});

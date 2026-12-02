import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {validateReviewGate} from '../../scripts/verify-review-gates.mjs';
const policy=JSON.parse(await readFile(new URL('../../plans/review-gates.json',import.meta.url)));
test('future review gates block missing or mismatched evidence and unresolved high findings',()=>{
  const progress={commits:[{id:'C05',status:'verified',source_identity:'sha256:'+'a'.repeat(64)}]};
  assert.throws(()=>validateReviewGate(policy,progress,{}),/review evidence/);
  const record={passed:true,commit_id:'C05',source_identity:'sha256:'+'a'.repeat(64),reviewed_git_commit:'a'.repeat(40),review_scope:'C01-C05 source',reviewer_type:'maintainer review',reviewed_paths:['packages/domain/src/index.ts'],areas:Object.fromEntries(policy.required_areas.map(x=>[x,'observed'])),findings:[],commands:[{command:'npm test',exit_code:0}]};
  const evidence={C05:{passed:true,commit_id:'C05',source_identity:record.source_identity,verified_git_commit:record.reviewed_git_commit}};
  assert.doesNotThrow(()=>validateReviewGate(policy,progress,{C05:record},evidence));
  assert.throws(()=>validateReviewGate(policy,progress,{C05:record},{C05:{...evidence.C05,verified_git_commit:'b'.repeat(40)}}),/different source/);
  assert.throws(()=>validateReviewGate(policy,progress,{C05:{...record,source_identity:'wrong'}}),/review evidence/);
  assert.throws(()=>validateReviewGate(policy,progress,{C05:{...record,findings:[{id:'H1',description:'defect',severity:'high',status:'accepted_residual',residual_risk:'known'}]}},evidence),/findings/);
});

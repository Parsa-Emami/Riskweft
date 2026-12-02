import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {validateReviewGate} from '../../scripts/verify-review-gates.mjs';
const policy=JSON.parse(await readFile(new URL('../../plans/review-gates.json',import.meta.url)));
test('future review gates block missing or mismatched evidence and unresolved high findings',()=>{
  const progress={commits:[{id:'C05',status:'verified',source_identity:'sha256:test'}]};
  assert.throws(()=>validateReviewGate(policy,progress,{}),/review evidence/);
  const record={passed:true,commit_id:'C05',source_identity:'sha256:test',reviewed_git_commit:'a'.repeat(40),review_scope:'C01-C05 source',reviewer_type:'maintainer review',areas:Object.fromEntries(policy.required_areas.map(x=>[x,'observed'])),findings:[],commands:[{command:'npm test',exit_code:0}]};
  assert.doesNotThrow(()=>validateReviewGate(policy,progress,{C05:record}));
  assert.throws(()=>validateReviewGate(policy,progress,{C05:{...record,source_identity:'wrong'}}),/review evidence/);
  assert.throws(()=>validateReviewGate(policy,progress,{C05:{...record,findings:[{id:'H1',description:'defect',severity:'high',status:'accepted_residual',residual_risk:'known'}]}}),/findings/);
});

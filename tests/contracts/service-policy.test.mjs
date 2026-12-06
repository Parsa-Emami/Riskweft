import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,access} from 'node:fs/promises';
import {MAX_OPERATIONS,SESSION_MS} from '../../packages/domain/src/storage.ts';
import {REVIEW_LIMITS} from '../../packages/domain/src/triage.ts';
import {MAX_ARCHIVE_BYTES} from '../../packages/domain/src/project-archive.ts';
import {DIAGNOSTIC_LIMIT} from '../../apps/web/src/lib/diagnostics.mjs';
const root='tests/fixtures/riskweft/C38/';
const read=p=>readFile(p,'utf8'),f=JSON.parse(await read(root+'positive.json')),n=JSON.parse(await read(root+'negative.json'));
test('C38 policy matches actual bounded domain constants and local storage namespace',async()=>{
 assert.equal(f.provenance.license,'Apache-2.0');assert.equal(n.provenance.license,'Apache-2.0');
 assert.deepEqual(f.limits,{operations:MAX_OPERATIONS,session_ms:SESSION_MS,review:REVIEW_LIMITS,archive_bytes:MAX_ARCHIVE_BYTES,diagnostics:DIAGNOSTIC_LIMIT});
 const adapter=await read('apps/web/src/storage/adapter.ts'),sw=await read('apps/web/src/sw.ts'),policy=await read(f.policy_files[0]);
 for(const value of [f.database,f.store,f.cache_prefix])assert.ok(policy.includes(value),value);
 assert.ok(adapter.includes("'"+f.database+"'"));assert.ok(adapter.includes("'"+f.store+"'"));assert.ok(sw.includes("'"+f.cache_prefix+"'"));
 for(const value of [MAX_OPERATIONS,SESSION_MS,REVIEW_LIMITS.decisions,REVIEW_LIMITS.journalBytes,REVIEW_LIMITS.rationaleBytes,MAX_ARCHIVE_BYTES,DIAGNOSTIC_LIMIT])assert.ok(policy.includes(String(value)),String(value));
});
test('C38 maintenance policy preserves actual evidence boundaries and negative checks',async()=>{
 const policy=await read(f.policy_files[0]),maintenance=await read(f.policy_files[1]),pkg=JSON.parse(await read('package.json')),workflow=await read('.github/workflows/runtime.yml');
 for(const text of ['No mandatory paid','reset-v1','not forensic erasure','not authenticated','No paid support','Canvas is a projection'])assert.ok(policy.includes(text),text);
 for(const text of ['No contractual SLA','C40','critical/high','lockfile','SBOM','Ed25519','forward repair','private report form'])assert.ok(maintenance.includes(text),text);
 for(const path of n.required_cumulative)await access(path);
 for(const cmd of ['test:runtime','test:release','test:distribution','test:onboarding','test:policy'])assert.ok(pkg.scripts[cmd],cmd);
 for(const cmd of ['test:runtime','test:release','test:distribution','test:onboarding','test:policy'])assert.ok(workflow.includes('npm run '+cmd),cmd);
});

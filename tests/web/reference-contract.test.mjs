import test from 'node:test';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { readFile, mkdtemp, mkdir, writeFile, symlink, rm, copyFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { validateScenario, validateFixtures, verifyReference } from '../../scripts/verify-reference.mjs';

const repo=new URL('../../',import.meta.url);
const read=async p=>JSON.parse(await readFile(new URL(p,repo),'utf8'));
const scenario=await read('tests/scenarios/clone-to-value.json');
const fixtures=Object.fromEntries(await Promise.all(Object.entries(scenario.fixtures).map(async ([k,p])=>[k,await read(p)])));

test('frozen reference contract passes without executing an engine',async()=>{
  const result=await verifyReference();
  assert.equal(result.steps,9); assert.equal(result.negative_cases,6);
  assert.equal(result.engine_execution,'not_executed');
  assert.equal(Object.keys(result.fixture_sha256).length,5);
  for (const hash of Object.values(result.fixture_sha256)) assert.match(hash,/^[a-f0-9]{64}$/);
});
const mutations=[
  ['missing action',s=>s.steps.pop(),/action/],
  ['blank action',s=>s.steps[0].action='',/action/],
  ['missing expected output',s=>delete s.steps[0].expected_ref,/expected result/],
  ['missing error',s=>delete s.steps[0].on_error,/error/],
  ['missing invariant',s=>s.expected_invariants.pop(),/invariant/],
  ['missing license',s=>delete s.provenance.license,/provenance/],
  ['missing provenance',s=>delete s.provenance,/provenance/],
  ['missing fixture',s=>delete s.fixtures.expected,/fixture/],
  ['traversal',s=>s.fixtures.positive='../outside.json',/path/],
  ['absolute path',s=>s.fixtures.positive='/tmp/outside.json',/path/],
  ['windows path',s=>s.fixtures.positive='C:\\outside.json',/path/],
  ['unsupported version',s=>s.schema_version=2,/version/],
  ['false engine proof',s=>s.engine_execution='passed',/execution/],
  ['nested engine proof',s=>s.steps[0].passed=true,/execution/],
  ['missing restart',s=>s.requires_at_C30.pop(),/C30/]
];
for (const [name,mutate,pattern] of mutations) test('rejects '+name,()=>{
  const s=structuredClone(scenario); mutate(s); assert.throws(()=>validateScenario(s),pattern);
});
const fixtureMutations=[
  ['dangling flow',f=>f.positive.model.flows[0].target_id='unknown',/flow reference/],
  ['duplicate ID',f=>f.positive.model.components[1].id=f.positive.model.components[0].id,/Duplicate/],
  ['missing output',f=>delete f.expected.outputs.evaluate,/expected output/],
  ['missing fact',f=>delete f.expected.outputs.inspect_threat.facts,/output field/],
  ['wrong revision',f=>f.expected.outputs.inspect_threat.revision_id='unknown',/conflict/],
  ['lost review',f=>f.expected.outputs.import_clean_browser.review_preserved=false,/conflict/],
  ['missing fixture license',f=>delete f.invalid.provenance.license,/provenance/],
  ['missing negative case',f=>f.invalid.cases.pop(),/negative case|invalid fixture/],
  ['unsafe negative case',f=>f.invalid.cases[0].state_unchanged=false,/negative case/],
  ['fake engine result',f=>f.expected.passed=true,/execution/]
];
for (const [name,mutate,pattern] of fixtureMutations) test('rejects '+name,()=>{
  const f=structuredClone(fixtures); mutate(f); assert.throws(()=>validateFixtures(scenario,f),pattern);
});
test('rejects symlink fixture even when the target contains valid JSON',async()=>{
  const root=await mkdtemp(join(tmpdir(),'riskweft-reference-'));
  try {
    const paths=['tests/scenarios/clone-to-value.json',...Object.values(scenario.fixtures),'LICENSE','product/project.json'];
    for (const p of paths) { await mkdir(dirname(join(root,p)),{recursive:true}); await copyFile(new URL(p,repo),join(root,p)); }
    const target=join(root,scenario.fixtures.positive), other=join(root,'outside.json');
    await writeFile(other,JSON.stringify(fixtures.positive)); await rm(target); await symlink(other,target);
    await assert.rejects(verifyReference(root),/Symlink/);
  } finally { await rm(root,{recursive:true,force:true}); }
});

test('CLI validates repository and reports fixture hashes without engine claims',()=>{
  const result=spawnSync(process.execPath,['scripts/verify-reference.mjs'],{cwd:repo,encoding:'utf8',timeout:15000});
  assert.equal(result.status,0,result.stderr);
  const output=JSON.parse(result.stdout);
  assert.equal(output.engine_execution,'not_executed');
  assert.equal(output.scope,'specification_only');
  assert.equal(output.steps,9);
  assert.equal(output.negative_cases,6);
  console.log(JSON.stringify({command:'node scripts/verify-reference.mjs',exit_code:result.status,node:process.version,platform:process.platform,architecture:process.arch,output}));
});

test('rejects a negative fixture whose mutation no longer creates the intended error',()=>{
  const f=structuredClone(fixtures);
  f.invalid.cases[0].patch.value=f.positive.model.components[0].id;
  assert.throws(()=>validateFixtures(scenario,f),/Invalid negative case/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {dirname,resolve,relative,isAbsolute} from 'node:path';
import {createHash} from 'node:crypto';
const root=process.cwd(),paths=['README.md','SECURITY.md','OPEN_SOURCE.md','CONTRIBUTING.md','docs/release/USER_GUIDE.md','docs/engineering/CLONE_TO_RUN.md'];
const read=p=>readFileSync(p,'utf8');
test('C34 guide local references resolve within repository',()=>{
 for(const path of paths)for(const match of read(path).matchAll(/(?<!!)\[[^\]\n]+\]\(([^)\s]+)\)/g)){
  const dest=match[1].split('#')[0];if(!dest||/^[a-z]+:/i.test(dest))continue;
  const target=resolve(dirname(path),dest),rel=relative(root,target);
  assert.ok(!isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('../')&&existsSync(target),path+': '+dest);
 }
});
test('C34 public instructions and synthetic fixtures agree with supported commands',()=>{
 const guide=read('docs/release/USER_GUIDE.md'),pkg=JSON.parse(read('package.json')),dir='tests/fixtures/riskweft/C34/',fixture=JSON.parse(read(dir+'positive.json'));
 const block=guide.split('<!-- c34-guide-begin -->')[1]?.split('<!-- c34-guide-end -->')[0];assert.ok(block);
 assert.equal([...block.matchAll(/^\d+\. /gm)].length,10);
 assert.deepEqual(JSON.parse(read(dir+'model.json')),fixture.model);assert.deepEqual(JSON.parse(read(dir+'rule-pack.json')),fixture.pack);
 for(const name of ['setup','start','package:release','test:guide','test:runtime'])assert.ok(pkg.scripts[name],name);
 for(const item of ['model.json','rule-pack.json',fixture.boundary_revision,fixture.fixed_revision,fixture.restore_revision,fixture.authentication,'RESTORE project-c03','unsigned-untrusted'])assert.ok(block.includes(item),item);
 const policy=read('SECURITY.md'),support=JSON.parse(read('docs/evidence/support.json')),reporting=support.private_reporting;
 assert.ok(policy.includes('Private vulnerability reporting was confirmed enabled by the repository owner'));
 assert.ok(policy.includes(reporting.record_url));assert.ok(policy.includes(reporting.intended_url));
 assert.equal(reporting.confirmed,true);assert.equal(reporting.confirmation_method,'repository owner attestation in conversation');assert.equal(reporting.independent_api_verification,false);assert.equal(reporting.test_report_submitted,false);
 assert.ok(policy.includes('Do not open a public issue containing vulnerability details'));
});
test('Synthetic before/after trust-boundary review names tested version, fixture, changed finding, and observed versus expected results',()=>{
 const guide=read('docs/release/USER_GUIDE.md'),dir='tests/fixtures/riskweft/C34/',fixture=JSON.parse(read(dir+'positive.json'));
 const section=guide.split('### Synthetic before/after trust-boundary review')[1]?.split('## 3. Data, privacy and limits')[0];assert.ok(section,'missing before/after section');
 assert.ok(guide.indexOf('### Synthetic before/after trust-boundary review')>guide.indexOf('<!-- c34-guide-end -->'),'before/after section must stay outside the 10-step block');
 const c40=JSON.parse(read('docs/evidence/C40.json')),c34=JSON.parse(read('docs/evidence/C34.json'));
 assert.equal(c34.passed,true);
 const recorded=c34.results.find(row=>row.scope==='C34 automated public guide walkthrough');
 assert.equal(recorded?.passed,true);
 const versions=c34.environment.versions;
 const walkthrough=section.split('The later [v1.0.0 release]')[0];
 assert.ok(walkthrough.includes('[**0.0.1**](https://github.com/Parsa-Emami/Riskweft/blob/'+c34.candidate_head+'/package.json)'));
 assert.ok(walkthrough.includes(c34.tested_pr_merge_commit));
 assert.ok(!walkthrough.includes(c40.verified_git_commit));
 assert.ok(section.includes('[v1.0.0 release](../evidence/C40.json) used `'+c40.verified_git_commit+'`'));
 for(const item of [versions.node.slice(1),versions.npm,versions.playwright.replace('Version ',''),versions.chromium,fixture.expected_rule,fixture.boundary_revision,fixture.fixed_revision,fixture.authentication,'Expected result','Observed result','is not proof of security'])assert.ok(section.includes(item),item);
 for(const name of ['model.json','rule-pack.json','positive.json']){
  const digest=createHash('sha256').update(readFileSync(dir+name)).digest('hex');
  assert.equal(digest,c34.fixture_sha256[dir+name],name+' recorded fixture');
  assert.equal(digest,recorded.fixture_sha256[dir+name],name+' executed fixture');
  assert.ok(section.includes('['+name+'](../../'+dir+name+') | `'+digest+'`'),name+' sha256 '+digest);
 }
 assert.equal(fixture.pack.rules[0].id,fixture.expected_rule);
});

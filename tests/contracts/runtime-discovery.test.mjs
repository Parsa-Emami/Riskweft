import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {discover,tapCounts,browserCounts} from '../../scripts/runtime-discovery.mjs';
const group={name:'domain',dir:'suite',pattern:/\.test\.mjs$/,minimum:{'suite/required.test.mjs':1}};
test('required tests must exist and nested tests are discovered',()=>{
  const root=mkdtempSync(join(tmpdir(),'runtime-discovery-'));
  try{
    mkdirSync(join(root,'suite','nested'),{recursive:true});
    assert.throws(()=>discover(root,group),/Missing required/);
    writeFileSync(join(root,'suite','required.test.mjs'),'');
    writeFileSync(join(root,'suite','nested','another.test.mjs'),'');
    assert.deepEqual(discover(root,group),['suite/nested/another.test.mjs','suite/required.test.mjs']);
  }finally{rmSync(root,{recursive:true,force:true});}
});
const tap='# tests 1\n# pass 1\n# fail 0\n# cancelled 0\n# skipped 0\n# todo 0\n';
test('zero, skipped, missing or duplicate TAP counts fail closed',()=>{
  assert.equal(tapCounts(tap).passed,1);
  for(const invalid of [tap.replace('# tests 1','# tests 0'),tap.replace('# skipped 0','# skipped 1'),tap.replace('# pass 1',''),tap+'# tests 1\n'])assert.throws(()=>tapCounts(invalid));
});
const file='tests/browser/runtime-integration.spec.ts';
const report={suites:[{file:'runtime-integration.spec.ts',specs:[{title:'real',ok:true,tests:[{expectedStatus:'passed',status:'expected',results:[{status:'passed'}]}]}]}],errors:[],stats:{expected:1,unexpected:0,flaky:0,skipped:0}};
test('browser collection requires all files and refuses skipped, retried or absent execution',()=>{
  assert.equal(browserCounts(report,[file],{[file]:1}).passed,1);
  assert.throws(()=>browserCounts(report,[file,'tests/browser/missing.spec.ts'],{}));
  assert.throws(()=>browserCounts(report,[file],{[file]:2}));
  for(const status of ['skipped','failed']){
    const changed=structuredClone(report);changed.suites[0].specs[0].tests[0].results[0].status=status;
    assert.throws(()=>browserCounts(changed,[file],{}));
  }
  const retry=structuredClone(report);retry.suites[0].specs[0].tests[0].results.push({status:'passed'});
  assert.throws(()=>browserCounts(retry,[file],{}));
});

import {readdirSync,lstatSync} from 'node:fs';
import {join} from 'node:path';
export const groups=[
  {name:'domain',dir:'tests/domain',pattern:/\.test\.mjs$/,minimum:{'tests/domain/bootstrap.test.mjs':12,'tests/domain/security.test.mjs':1,'tests/domain/benchmark.test.mjs':3,'tests/domain/diagnostics.test.mjs':2}},
  {name:'contracts',dir:'tests/contracts',pattern:/\.test\.mjs$/,minimum:{'tests/contracts/domain-contracts.test.mjs':20,'tests/contracts/runtime-evidence.test.mjs':5,'tests/contracts/runtime-discovery.test.mjs':3,'tests/contracts/user-guide.test.mjs':2,'tests/contracts/service-policy.test.mjs':2,'tests/contracts/release-gate.test.mjs':2}},
  {name:'storage',dir:'packages/domain/tests',pattern:/\.test\.ts$/,minimum:{'packages/domain/tests/storage.test.ts':7,'packages/domain/tests/model.test.ts':18,'packages/domain/tests/hash.test.ts':15,'packages/domain/tests/revisions.test.ts':7,'packages/domain/tests/import.test.ts':20,'packages/domain/tests/editor.test.ts':19,'packages/domain/tests/diagram.test.ts':14,'packages/domain/tests/table.test.ts':10,'packages/domain/tests/rules.test.ts':19,'packages/domain/tests/stride.test.ts':24,'packages/domain/tests/replay.test.ts':16,'packages/domain/tests/provenance.test.ts':15,'packages/domain/tests/triage.test.ts':11,'packages/domain/tests/controls.test.ts':11,'packages/domain/tests/diff.test.ts':9,'packages/domain/tests/conflicts.test.ts':13,'packages/domain/tests/roundtrip.test.ts':13,'packages/domain/tests/report.test.ts':7,'packages/domain/tests/history.test.ts':4,'packages/domain/tests/portable.test.ts':3}},
  {name:'browser',dir:'tests/browser',pattern:/\.spec\.ts$/,minimum:{'tests/browser/engine.spec.ts':6,'tests/browser/storage.spec.ts':7,'tests/browser/runtime-integration.spec.ts':3,'tests/browser/workspace.spec.ts':2,'tests/browser/model.spec.ts':2,'tests/browser/hash.spec.ts':6,'tests/browser/revisions.spec.ts':7,'tests/browser/import.spec.ts':7,'tests/browser/editor.spec.ts':9,'tests/browser/canvas.spec.ts':10,'tests/browser/keyboard.spec.ts':8,'tests/browser/rules.spec.ts':7,'tests/browser/stride.spec.ts':5,'tests/browser/review03.spec.ts':2,'tests/browser/evaluation.spec.ts':8,'tests/browser/provenance.spec.ts':5,'tests/browser/triage.spec.ts':10,'tests/browser/controls.spec.ts':7,'tests/browser/diff.spec.ts':7,'tests/browser/conflicts.spec.ts':9,'tests/browser/bundle.spec.ts':5,'tests/browser/report.spec.ts':6,'tests/browser/history.spec.ts':6,'tests/browser/offline.spec.ts':5,'tests/browser/portable.spec.ts':2,'tests/browser/security.spec.ts':3,'tests/browser/diagnostics.spec.ts':3,'tests/browser/clone-to-value.spec.ts':2,'tests/browser/network-boundaries.spec.ts':1,'tests/browser/full-workflow-accessibility.spec.ts':4,'tests/browser/user-guide.spec.ts':2,'tests/browser/onboarding.spec.ts':1,'tests/browser/blocker-recovery.spec.ts':1,'tests/browser/privacy-policy.spec.ts':1}}
];
const demand=(ok,message)=>{if(!ok)throw Error(message);};
export function discover(root,group){
  const files=[];
  const scan=dir=>{
    for(const entry of readdirSync(join(root,dir),{withFileTypes:true})){
      const path=dir+'/'+entry.name;
      demand(!lstatSync(join(root,path)).isSymbolicLink(),'Symlink in runtime test directory: '+path);
      if(entry.isDirectory())scan(path);
      else if(entry.isFile()&&group.pattern.test(path))files.push(path);
    }
  };
  scan(group.dir);files.sort();
  demand(files.length>0&&Object.keys(group.minimum).every(path=>files.includes(path)),'Missing required tests: '+group.name);
  return files;
}
export function tapCounts(output,minimum=1){
  const count=key=>{const rows=[...output.matchAll(new RegExp('^# '+key+' (\\d+)\\s*$','gm'))];demand(rows.length===1,'Missing or ambiguous TAP count: '+key);return Number(rows[0][1]);};
  const tests=count('tests'),passed=count('pass'),failed=count('fail'),cancelled=count('cancelled'),skipped=count('skipped'),todo=count('todo');
  demand(tests>=minimum&&passed===tests&&failed===0&&cancelled===0&&skipped===0&&todo===0,'Incomplete or unsuccessful Node test collection.');
  return {tests,passed,failed,cancelled,skipped,todo};
}
export function browserCounts(report,files,minimum){
  const counts=new Map();
  function walk(suite,parent=''){
    const file=suite.file||parent;
    for(const spec of suite.specs??[]){
      const name='tests/browser/'+(spec.file||file).replace(/^tests\/browser\//,'');
      demand(files.includes(name)&&spec.ok===true&&spec.tests?.length===1,'Unexpected browser test or project: '+name);
      const test=spec.tests[0];
      demand(test.expectedStatus==='passed'&&test.status==='expected'&&test.results?.length===1&&test.results[0].status==='passed','Browser test skipped, flaky or failed: '+spec.title);
      counts.set(name,(counts.get(name)??0)+1);
    }
    for(const child of suite.suites??[])walk(child,file);
  }
  demand(Array.isArray(report.suites)&&report.suites.length>0&&Array.isArray(report.errors)&&report.errors.length===0,'No successful browser collection.');
  for(const suite of report.suites)walk(suite);
  for(const file of files)demand((counts.get(file)??0)>=(minimum[file]??1),'Missing browser tests: '+file);
  const total=[...counts.values()].reduce((a,b)=>a+b,0);
  demand(report.stats?.expected===total&&report.stats.unexpected===0&&report.stats.flaky===0&&report.stats.skipped===0,'Browser report count mismatch.');
  return {tests:total,passed:total,files:Object.fromEntries(counts)};
}

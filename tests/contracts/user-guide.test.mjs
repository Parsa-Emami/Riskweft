import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {dirname,resolve,relative,isAbsolute} from 'node:path';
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
 assert.ok(read('SECURITY.md').includes('Availability has not yet been confirmed.'));
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { validateResources, verifyChecksum, probe } from '../../scripts/verify-resources.mjs';
const read=async p=>JSON.parse(await readFile(new URL('../../'+p,import.meta.url),'utf8'));
const values=await Promise.all(['docs/engineering/toolchain-lock.json','package.json','package-lock.json','apps/control-plane/composer.lock'].map(read));
const fixture=await read('tests/fixtures/riskweft/C02/invalid.json');
const options={platform:{os:'linux',arch:'x64',libc:'glibc'}};
test('complete inventories match real package and Composer locks',()=>{
  const result=validateResources(...values,options);
  assert.equal(result.npm_packages,Object.keys(values[2].packages).length-1);
  assert.equal(result.optional_composer_packages,values[3].packages.length+values[3]['packages-dev'].length);
});
for(const c of fixture.cases){
  test('rejects resource mutation '+c.id,()=>{
    if(c.target==='artifact_sha256')return assert.throws(()=>verifyChecksum(Buffer.from(c.value),'0'.repeat(64)),/checksum/);
    if(c.target==='version_probe')return assert.throws(()=>probe('missing-tool',[],'1.0.0',()=>({status:1,stdout:''})),/unavailable/);
    const mutated=structuredClone(values),parts=c.target.split('.'),key=parts.pop();
    let obj=mutated[0];for(const p of parts)obj=obj[p];obj[key]=c.value;
    assert.throws(()=>validateResources(...mutated,options));
  });
}
test('strict mode rejects missing immutable pins',()=>{
  const v=structuredClone(values);v[0].status='locked';v[0].runtime.node.sha256=null;
  assert.throws(()=>validateResources(...v,options),/immutable/);
});
test('rejects host platform mismatch',()=>assert.throws(()=>validateResources(...values,{...options,platform:{os:'win32',arch:'x64',libc:'other'}}),/platform/));
test('rejects altered lock integrity even if inventory is updated',()=>{
  const v=structuredClone(values);const item=v[0].npm_inventory[0];item.integrity='sha512-invalid';v[2].packages[item.path].integrity=item.integrity;
  assert.throws(()=>validateResources(...v,options),/artifact/);
});
test('rejects version probe mismatch',()=>assert.throws(()=>probe('tool',[],'1.0.0',()=>({status:0,stdout:'2.0.0'})),/mismatch/));

test('rejects missing C02 fixture digest or collection state',()=>{
  const v=structuredClone(values);v[0].c02_fixture.sha256=null;
  assert.throws(()=>validateResources(...v,options),/fixture digest/);
  v[0].status='collecting_official_pins';
  assert.throws(()=>validateResources(...v,options),/not finalized/);
});
test('accepts correct SHA-256 and rejects changed bytes',()=>{
  const expected='ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';
  assert.equal(verifyChecksum(Buffer.from('abc'),expected),expected);
  assert.throws(()=>verifyChecksum(Buffer.from('abcd'),expected),/checksum/);
});

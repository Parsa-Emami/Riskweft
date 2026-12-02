import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {sha256,sealEvidence,verifyEvidence} from '../../scripts/runtime-evidence.mjs';
const fixture=JSON.parse(readFileSync(new URL('../fixtures/riskweft/C06/negative.json',import.meta.url)));
const codes=Object.fromEntries(fixture.cases.map(x=>[x.id,x.code]));
const {privateKey,publicKey}=generateKeyPairSync('ed25519');
const trust=publicKey.export({type:'spki',format:'pem'});
const context={commit:'a'.repeat(40),git_tree:'b'.repeat(40),source_identity:'sha256:'+'c'.repeat(64),requiredArtifacts:['domain.tap','browser.json']};
const artifacts=new Map([['domain.tap',Buffer.from('synthetic test artifact')],['browser.json',Buffer.from('synthetic browser artifact')]]);
const manifest={scope:'C06 runtime CI',passed:true,commit:context.commit,git_tree:context.git_tree,source_identity:context.source_identity,artifacts:[...artifacts].map(([name,data])=>({name,bytes:data.length,sha256:sha256(data)}))};
const envelope=sealEvidence(manifest,privateKey);
const rejects=(id,fn)=>assert.throws(fn,e=>e.code===codes[id]);
test('signed byte inventory with independently supplied key and source verifies',()=>assert.equal(verifyEvidence(envelope,trust,context,artifacts).passed,true));
test('one modified byte in actual artifact rejects',()=>{
  const changed=new Map(artifacts);const b=Buffer.from(changed.get('domain.tap'));b[0]^=1;changed.set('domain.tap',b);
  rejects('modified_evidence',()=>verifyEvidence(envelope,trust,context,changed));
});
test('missing artifact and missing required signed entry reject',()=>{
  const missing=new Map(artifacts);missing.delete('browser.json');
  rejects('missing_evidence',()=>verifyEvidence(envelope,trust,context,missing));
  rejects('missing_evidence',()=>verifyEvidence(sealEvidence({...manifest,artifacts:manifest.artifacts.slice(0,1)},privateKey),trust,context,missing));
});
test('untrusted signer cannot self-authorize',()=>{
  const other=generateKeyPairSync('ed25519');
  rejects('wrong_signer',()=>verifyEvidence(sealEvidence(manifest,other.privateKey),trust,context,artifacts));
});
test('signed manifest tampering and stale source reject',()=>{
  rejects('modified_evidence',()=>verifyEvidence({...envelope,manifest:{...manifest,passed:false}},trust,context,artifacts));
  rejects('wrong_source',()=>verifyEvidence(envelope,trust,{...context,commit:'d'.repeat(40)},artifacts));
});

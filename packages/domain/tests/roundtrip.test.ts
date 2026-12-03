import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {exportBundle,importBundle,BUNDLE_ALGORITHM,MAX_BUNDLE_BYTES,importedReviewRows} from '../src/export.ts';
import {evaluateThreats} from '../src/threats.ts';
import {bundledStrideText} from '../src/rules/stride.ts';
import {emptyJournal,bindThreat,planReview} from '../src/triage.ts';
const scope={owner:'local-demo',project:'project-c03'},root=new URL('../../../tests/fixtures/riskweft/C22/',import.meta.url),names=['positive.json','negative.json','README.md'],raw=names.map(n=>readFileSync(new URL(n,root))),f=JSON.parse(raw[0].toString()),n=JSON.parse(raw[1].toString()).cases;
const revision=JSON.stringify(f.revision),proof=await evaluateThreats(revision,bundledStrideText);assert.ok(proof.ok);if(!proof.ok)throw Error(proof.code);
const claim=JSON.stringify(proof),journal=(await planReview(emptyJournal(scope),scope,{operationId:'bundle-review',expectedSequence:0,binding:bindThreat(proof.provenance.threats[0]),state:f.review.state,rationale:f.review.rationale},revision,bundledStrideText,claim,'2026-12-02T12:00:00.000Z')).journal;
const exported=await exportBundle(revision,bundledStrideText,claim,journal,scope);assert.ok(exported.ok);if(!exported.ok)throw Error(exported.code);
const reseal=(transform:(p:any)=>void)=>{const e=JSON.parse(exported.text),p=JSON.parse(e.payload);transform(p);e.payload=JSON.stringify(p);e.integrity.digest=createHash('sha256').update(BUNDLE_ALGORITHM+'\n'+e.payload).digest('hex');return JSON.stringify(e);};
const code=async(text:string,expected:string)=>{const r=await importBundle(text,scope);assert.equal(r.ok,false);if(!r.ok)assert.equal(r.code,expected);};
test('portable roundtrip preserves semantic hash, threats, review bytes and schema',async()=>{const r=await importBundle(exported.text,scope,exported.digest);assert.ok(r.ok);if(!r.ok)throw Error(r.code);assert.equal(r.bundle.schemaVersion,f.expected.schema_version);assert.deepEqual(r.bundle.semanticHash,proof.report.semantic_hash);assert.deepEqual(r.bundle.proof,proof);assert.deepEqual(r.bundle.reviews,journal);assert.equal(r.bundle.authenticity,f.expected.authenticity);assert.equal(r.bundle.reviewHistory,f.expected.reviewHistory);assert.equal(JSON.parse(r.bundle.revisionText).layout,undefined);assert.equal(importedReviewRows(r.bundle).find(row=>row.history.length)?.history[0].id,journal.decisions[0].id);assert.deepEqual(await exportBundle(r.bundle.revisionText,r.bundle.packText,JSON.stringify(r.bundle.proof),r.bundle.reviews,scope),exported);console.log(JSON.stringify({scope:'C22 portable report',fixture_sha256:Object.fromEntries(names.map((name,i)=>[name,createHash('sha256').update(raw[i]).digest('hex')])),bundle_digest:exported.digest}));});
test('single modified byte and appended bytes fail integrity',async()=>{await code(exported.text.replace('riskweft-portable-report-v1-sha256','riskweft-portable-report-v2-sha256'),'INVALID_BUNDLE');await code(exported.text+' ',n.tampered);const e=JSON.parse(exported.text);e.payload=e.payload.replace('revision-c03','revision-x03');await code(JSON.stringify(e),n.tampered);});
test('missing evidence or unsupported signer cannot yield trusted result',async()=>{await code(reseal(p=>delete p.proofText),n.missing);const e=JSON.parse(exported.text);e.signer='unknown';await code(JSON.stringify(e),n.signer);});
test('forged recomputed envelope cannot bypass current evidence verification',async()=>{await code(reseal(p=>{const q=JSON.parse(p.proofText);q.provenance.threats[0].title='Forged';p.proofText=JSON.stringify(q);}),n.forgedProof);});
test('forged review chain fails despite correct outer digest',async()=>{await code(reseal(p=>{const j=JSON.parse(p.reviewText);j.decisions[0].request.rationale='Forged';p.reviewText=JSON.stringify(j);}),n.forgedReview);});
test('wrong project and external fingerprint mismatch fail closed',async()=>{const r=await importBundle(exported.text,{...scope,project:'other'});assert.equal(r.ok,false);if(!r.ok)assert.equal(r.code,n.wrongScope);const bad=await importBundle(exported.text,scope,'0'.repeat(64));assert.equal(bad.ok,false);if(!bad.ok)assert.equal(bad.code,n.tampered);});
test('layout changes leave semantic bundle bytes unchanged',async()=>{const moved=JSON.stringify({...f.revision,layout:{api:{x:999,y:999}}});assert.deepEqual(await exportBundle(moved,bundledStrideText,claim,journal,scope),exported);});
test('schema mismatch, duplicate keys and oversize inputs are rejected',async()=>{await code(reseal(p=>p.schema_version=2),'INVALID_BUNDLE');await code(exported.text.replace('{"format":','{"format":"duplicate","format":'),'INVALID_BUNDLE');await code('x'.repeat(MAX_BUNDLE_BYTES+1),'BUNDLE_TOO_LARGE');});
test('replay is pure and never promotes local declarations or signer trust',async()=>{const first=await importBundle(exported.text,scope),second=await importBundle(exported.text,scope);assert.deepEqual(first,second);assert.ok(first.ok);if(first.ok)assert.equal(first.bundle.authenticity,'unsigned-untrusted');});

test('canonical envelope rejects reordered fields and equivalent escaped bytes',async()=>{
 const e=JSON.parse(exported.text);await code(JSON.stringify({schema_version:e.schema_version,format:e.format,payload:e.payload,integrity:e.integrity}),n.tampered);
 await code(JSON.stringify({...e,integrity:{digest:e.integrity.digest,algorithm:e.integrity.algorithm}}),n.tampered);
 await code(exported.text.replace('riskweft-portable-report','riskweft-portable-repor\\u0074'),n.tampered);
});
test('reordered or noncanonical payload is rejected even after resealing',async()=>{
 const e=JSON.parse(exported.text),p=JSON.parse(e.payload);
 for(const payload of [JSON.stringify({revisionText:p.revisionText,schema_version:p.schema_version,packText:p.packText,proofText:p.proofText,reviewText:p.reviewText,semantic_hash:p.semantic_hash}),JSON.stringify({...p,semantic_hash:{digest:p.semantic_hash.digest,algorithm:p.semantic_hash.algorithm}}),JSON.stringify(p,null,1)]){
  const digest=createHash('sha256').update(BUNDLE_ALGORITHM+'\n'+payload).digest('hex');await code(JSON.stringify({...e,payload,integrity:{algorithm:BUNDLE_ALGORITHM,digest}}),n.tampered);
 }
});
test('self-consistent unsigned rewritten review history remains explicitly untrusted',async()=>{
 const changed=reseal(p=>{const j=JSON.parse(p.reviewText);const {id,...body}=j.decisions[0];body.request.rationale='Unauthenticated rewritten rationale';const digest=createHash('sha256').update('riskweft-review-v1-sha256'+'\n'+JSON.stringify(body)).digest('hex');j.decisions[0]={...body,id:digest};j.headDigest=digest;p.reviewText=JSON.stringify(j);});
 const r=await importBundle(changed,scope);assert.ok(r.ok);if(!r.ok)throw Error(r.code);assert.equal(r.bundle.authenticity,'unsigned-untrusted');assert.equal(r.bundle.reviewHistory,'local-declarations-only');assert.notEqual(r.bundle.digest,exported.digest);const trustedFingerprint=await importBundle(changed,scope,exported.digest);assert.ok(!trustedFingerprint.ok&&trustedFingerprint.code===n.tampered);
});
test('empty journal and zero threats roundtrip without claiming safety or authority',async()=>{
 const model=JSON.stringify({...f.revision,revision_id:'bundle-empty',flows:[]});const p=await evaluateThreats(model,bundledStrideText);assert.ok(p.ok);if(!p.ok)throw Error(p.code);
 const e=await exportBundle(model,bundledStrideText,JSON.stringify(p),emptyJournal(scope),scope);assert.ok(e.ok);if(!e.ok)throw Error(e.code);
 const r=await importBundle(e.text,scope,e.digest);assert.ok(r.ok);if(r.ok){assert.equal(r.bundle.proof.provenance.threats.length,0);assert.equal(r.bundle.reviews.decisions.length,0);assert.equal(r.bundle.authenticity,'unsigned-untrusted');}
});

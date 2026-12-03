import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {planRevisionCommit,revisionArchive,type RevisionSnapshot} from '../src/revisions.ts';
import {exportBundle,MAX_BUNDLE_BYTES} from '../src/export.ts';
import {exportHistoryBundle,importHistoryBundle,HISTORY_ALGORITHM} from '../src/history-bundle.ts';
import {bundledStrideText} from '../src/rules/stride.ts';
import {evaluateThreats} from '../src/threats.ts';
import {emptyJournal,bindThreat,planReview} from '../src/triage.ts';
const scope={owner:'local-demo',project:'project-c03'};
const f=JSON.parse(readFileSync(new URL('../../../tests/fixtures/riskweft/C30/positive.json',import.meta.url),'utf8'));
const a=JSON.stringify(f.first),b=JSON.stringify(f.second);
const first=await planRevisionCommit({head:null,receipts:[],history:[]} as RevisionSnapshot,scope,{operationId:'c30-op1',expectedGeneration:0,text:a});
const second=await planRevisionCommit(first.snapshot,scope,{operationId:'c30-op2',expectedGeneration:1,text:b});
const archive=await revisionArchive(second.snapshot);
const pa=await evaluateThreats(a,bundledStrideText),pb=await evaluateThreats(b,bundledStrideText);
if(!pa.ok||!pb.ok)throw Error('Fixture evaluation failed');
const reviewed=pa.provenance.threats[0];
assert.ok(reviewed);
const journal=(await planReview(emptyJournal(scope),scope,{operationId:'c30-review',expectedSequence:0,binding:bindThreat(reviewed),state:'accepted',rationale:'Synthetic review retained.'},a,bundledStrideText,JSON.stringify(pa),'2026-12-03T00:00:00.000Z')).journal;
const report=await exportBundle(b,bundledStrideText,JSON.stringify(pb),journal,scope);if(!report.ok)throw Error(report.code);
const bundle=await exportHistoryBundle(report.text,archive,scope);if(!bundle.ok)throw Error(bundle.code);
const reseal=(change:(p:any)=>void)=>{const e=JSON.parse(bundle.text),p=JSON.parse(e.payload);change(p);e.payload=JSON.stringify(p);e.integrity.digest=createHash('sha256').update(HISTORY_ALGORITHM+'\n'+e.payload).digest('hex');return JSON.stringify(e);};
test('C30 history transport reproduces revisions, adjacent semantic diff, review and current proof without authority',async()=>{
 const imported=await importHistoryBundle(bundle.text,scope,bundle.digest);assert.ok(imported.ok);if(!imported.ok)throw Error(imported.code);
 const h=imported.history;assert.equal(h.authenticity,'unsigned-untrusted');assert.equal(h.report.reviewHistory,'local-declarations-only');assert.deepEqual(h.revisions,archive.revisions);assert.deepEqual(h.report.reviews,journal);assert.equal(h.diffs.length,1);assert.ok(h.diffs[0].changes.some(c=>c.entity==='flow'&&c.id==='request'&&c.fields.some(x=>x.field==='authentication')));assert.equal(h.report.semanticHash.digest,archive.revisions[1].semanticHash.digest);assert.deepEqual(await importHistoryBundle(bundle.text,scope),imported);
});
test('C30 resealed forged diffs, chain links and bytes fail closed',async()=>{
 for(const bad of [reseal(p=>p.diffs=[]),reseal(p=>p.diffs[0].changes=[]),reseal(p=>p.revisions[1].parentDigest='0'.repeat(64)),reseal(p=>p.revisions[0].text+=' '),reseal(p=>p.revisions.reverse()),reseal(p=>p.reportText='{}')])assert.equal((await importHistoryBundle(bad,scope)).ok,false);
});
test('C30 incomplete archives and wrong evaluated head never export',async()=>{
 assert.equal((await exportHistoryBundle(report.text,{...archive,firstAvailableGeneration:2,unavailableGenerations:1,revisions:archive.revisions.slice(1)},scope)).ok,false);
 const old=await exportBundle(a,bundledStrideText,JSON.stringify(pa),journal,scope);if(!old.ok)throw Error(old.code);
 assert.equal((await exportHistoryBundle(old.text,archive,scope)).ok,false);
 assert.equal((await exportHistoryBundle(report.text,{...archive,head:{...archive.head!,digest:'0'.repeat(64)}},scope)).ok,false);
});
test('C30 digest, project, duplicate keys and oversize inputs reject without partial results',async()=>{
 for(const result of [await importHistoryBundle(bundle.text,scope,'0'.repeat(64)),await importHistoryBundle(bundle.text,{...scope,project:'other'}),await importHistoryBundle(bundle.text.replace('{"format":','{"format":"duplicate","format":'),scope),await importHistoryBundle('x'.repeat(MAX_BUNDLE_BYTES+1),scope)])assert.equal(result.ok,false);
});

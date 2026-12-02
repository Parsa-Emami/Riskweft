import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {compareRevisions,DIFF_ALGORITHM} from '../src/diff.ts';
import type {ArchitectureRevision} from '../src/contracts.ts';
const root=new URL('../../../tests/fixtures/riskweft/C20/',import.meta.url),names=['positive.json','negative.json','README.md'],raw=names.map(n=>readFileSync(new URL(n,root))),f=JSON.parse(raw[0].toString()),n=JSON.parse(raw[1].toString()).cases;
const first:ArchitectureRevision=f.first,second:ArchitectureRevision=f.second;
const compare=(a:ArchitectureRevision,b:ArchitectureRevision)=>compareRevisions(JSON.stringify(a),JSON.stringify(b));
async function result(a=first,b=second){const r=await compare(a,b);assert.ok(r.ok);if(!r.ok)throw Error(r.code);return r.report;}
test('stable rename and flow effects preserve identity and explain field-level changes',async()=>{
 const r=await result();assert.deepEqual(r.summary,f.expected);assert.equal(r.changes.length,3);assert.equal(r.semanticChanged,true);
 const api=r.changes.find(c=>c.id==='api')!;assert.equal(api.kind,'renamed');assert.equal(api.entity,'component');assert.deepEqual(api.fields.find(f=>f.field==='name'),{field:'name',before:{state:'present',value:'Public API'},after:{state:'present',value:'Gateway'}});
 const request=r.changes.find(c=>c.id==='request')!;assert.deepEqual(request.fields.find(f=>f.field==='authentication'),{field:'authentication',before:{state:'present',value:'none'},after:{state:'present',value:'verified-client'}});
 assert.ok(request.fields.some(f=>f.field==='crosses_boundary'&&f.before.state==='present'&&f.before.value===true&&f.after.state==='present'&&f.after.value===false));
 assert.ok(r.changes.find(c=>c.id==='persist')?.fields.some(f=>f.field==='crosses_boundary'&&f.before.state==='present'&&f.before.value===false&&f.after.state==='present'&&f.after.value===true));
 const {digest,...body}=r;assert.equal(digest.algorithm,DIFF_ALGORITHM);assert.equal(digest.digest,createHash('sha256').update(DIFF_ALGORITHM+'\n'+JSON.stringify(body)).digest('hex'));
 console.log(JSON.stringify({scope:'C20 diff',fixture_sha256:Object.fromEntries(names.map((name,i)=>[name,createHash('sha256').update(raw[i]).digest('hex')])),report_digest:digest.digest}));
});
test('deterministic order and digest ignore object key and collection order',async()=>{
 const reorder=(r:ArchitectureRevision)=>({...r,components:[...r.components].reverse().map(c=>Object.fromEntries(Object.entries(c).reverse()) as typeof c),flows:[...r.flows].reverse(),trust_boundaries:[...r.trust_boundaries].reverse()});
 assert.deepEqual(await result(first,second),await result(reorder(first),reorder(second)));
});
test('canvas movement and revision label changes are not semantic',async()=>{
 const changed={...first,revision_id:'layout-only',layout:{api:{x:99,y:100}}};const r=await result(first,changed);assert.equal(r.semanticChanged,false);assert.equal(r.changes.length,0);assert.equal(r.from.semanticHash.digest,r.to.semanticHash.digest);
 const same=await result(first,first);assert.equal(same.semanticChanged,false);
});
test('ID replacement is added and removed, not inferred rename',async()=>{
 const next={...first,revision_id:'identity-change',components:first.components.map(c=>c.id==='api'?{...c,id:'api-new'}:c),flows:first.flows.map(f=>({...f,source_id:f.source_id==='api'?'api-new':f.source_id,target_id:f.target_id==='api'?'api-new':f.target_id}))};
 const r=await result(first,next);assert.ok(r.changes.some(c=>c.id==='api'&&c.kind==='removed'));assert.ok(r.changes.some(c=>c.id==='api-new'&&c.kind==='added'));assert.equal(r.summary.renamed,0);
});
test('empty boundary add/remove retains identity even without optional fields',async()=>{
 const next={...first,revision_id:'new-boundary',trust_boundaries:[...first.trust_boundaries,{id:'empty'}]};const r=await result(first,next);assert.deepEqual(r.changes,[{entity:'boundary',id:'empty',kind:'added',fields:[]}]);assert.equal((await result(next,first)).changes[0].kind,'removed');
});
test('optional absent differs from present and rule-pack digest changes are explicit',async()=>{
 const next={...first,revision_id:'optional-change',components:first.components.map(c=>c.id==='api'?{...c,owner:'Team'}:c),rule_pack_digest:'a'.repeat(64)};const r=await result(first,next);assert.deepEqual(r.changes[0].fields,[{field:'owner',before:{state:'absent'},after:{state:'present',value:'Team'}}]);assert.equal(r.changes.at(-1)?.entity,'rule-pack');
});
test('cross-project and conflicting revision identities fail closed',async()=>{
 assert.deepEqual((await compare(first,{...second,project_id:'other'})),{ok:false,code:n.cross_project,message:'Revisions belong to different projects.'});
 const r=await compare(first,{...second,revision_id:first.revision_id});assert.equal(r.ok,false);if(!r.ok)assert.equal(r.code,n.identity_conflict);
});
test('invalid input, duplicate IDs and dangling references produce no report',async()=>{
 for(const [text,code] of [['{',n.invalid_json],[JSON.stringify({...second,components:[...second.components,second.components[0]]}),n.duplicate_id],[JSON.stringify({...second,flows:[{id:'bad',source_id:'missing',target_id:'api'}]}),n.dangling_flow]]){const r=await compareRevisions(JSON.stringify(first),text);assert.equal(r.ok,false);if(!r.ok){assert.equal(r.code,code);assert.ok(!('report' in r));}}
});
test('comparison is directional and never mutates revision inputs',async()=>{
 const a=JSON.stringify(first),b=JSON.stringify(second);const forward=await result(first,second),reverse=await result(second,first);assert.notEqual(forward.digest.digest,reverse.digest.digest);assert.deepEqual(reverse.changes[0].fields[0].before,forward.changes[0].fields[0].after);assert.equal(JSON.stringify(first),a);assert.equal(JSON.stringify(second),b);
});

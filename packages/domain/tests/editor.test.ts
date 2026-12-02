import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {applyEditorCommand,readDraft} from '../src/editor.ts';
import {semanticHash} from '../src/canonical.ts';
import {planRevisionCommit,verifyRevisionSnapshot} from '../src/revisions.ts';
const dir=new URL('../../../tests/fixtures/riskweft/C11/',import.meta.url),names=['positive.json','negative.json','README.md'],raw=names.map(n=>readFileSync(new URL(n,dir)));
const {revision,command,expected}=JSON.parse(raw[0].toString()),{cases}=JSON.parse(raw[1].toString());
const original=JSON.stringify(revision);
function edit(text:string,command:unknown){const result=applyEditorCommand(text,command);assert.equal(result.ok,true);if(!result.ok)throw Error(result.code);return result;}
test('rename atomically rewrites incoming and outgoing endpoints and relocates unambiguous layout',()=>{
  const result=edit(original,command);assert.deepEqual(result.revision,expected);assert.deepEqual(JSON.parse(original),revision);
  console.log(JSON.stringify({scope:'C11 editor',fixture_sha256:Object.fromEntries(names.map((n,i)=>['tests/fixtures/riskweft/C11/'+n,createHash('sha256').update(raw[i]).digest('hex')])),expected_revision:expected}));
});
for(const c of cases)test('reject '+c.id,()=>{const result=applyEditorCommand(original,c.command);assert.equal(result.ok,false);if(!result.ok)assert.equal(result.code,c.code);assert.deepEqual(JSON.parse(original),revision);});
test('create all supported component kinds with owner name and existing membership',()=>{
  let text=original;
  for(const kind of ['external-actor','process','data-store'])text=edit(text,{type:'component.create',component:{id:'new-'+kind,kind,boundary_id:'service',name:'New '+kind,owner:'team'}}).text;
  assert.equal(JSON.parse(text).components.length,6);
});
test('create, update endpoint and metadata, rename, remove flow and then delete component',()=>{
  let text=edit(original,{type:'flow.create',flow:{id:'extra',source_id:'api',target_id:'store',protocol:'HTTPS',authentication:'mTLS',data_classification:'private'}}).text;
  text=edit(text,{type:'flow.update',id:'extra',flow:{id:'renamed',source_id:'client',target_id:'api',protocol:'HTTP'}}).text;
  const updated=JSON.parse(text).flows.find((f:any)=>f.id==='renamed');assert.deepEqual(updated,{id:'renamed',source_id:'client',target_id:'api',protocol:'HTTP'});
  for(const id of ['request','persist','renamed'])text=edit(text,{type:'flow.delete',id}).text;
  const deleted=edit(text,{type:'component.delete',id:'api'}).revision;
  assert.equal(deleted.components.some(c=>c.id==='api'),false);assert.equal(Object.hasOwn(deleted.layout!,'api'),false);
});
test('rename rewrites self-loops on both ends and preserves shared namespace layout',()=>{
  const shared={...revision,flows:[...revision.flows,{id:'api',source_id:'api',target_id:'api'}]};
  const result=edit(JSON.stringify(shared),command).revision;
  assert.deepEqual(result.flows.at(-1),{id:'api',source_id:'gateway',target_id:'gateway'});assert.deepEqual(result.layout,revision.layout);
});
test('empty model editable, invalid draft and duplicate decoded keys fail closed',()=>{
  const empty={schema_version:1,project_id:'project-c03',revision_id:'empty',components:[],flows:[],trust_boundaries:[]};
  assert.equal(edit(JSON.stringify(empty),{type:'component.create',component:{id:'first',kind:'process',boundary_id:null}}).revision.components.length,1);
  for(const text of ['','{','{"schema_version":1,"schema_version":1}',JSON.stringify({...empty,schema_version:2})]){assert.equal(readDraft(text).ok,false);assert.equal(applyEditorCommand(text,command).ok,false);}
});
test('reject oversized draft and output capacity, malformed command fields and prototype payload',()=>{
  assert.equal(readDraft(' '.repeat(1048577)).ok,false);
  const full={...revision,components:Array.from({length:200},(_,i)=>({id:'c'+i,kind:'process',boundary_id:null})),flows:[]};
  assert.equal(applyEditorCommand(JSON.stringify(full),{type:'component.create',component:{id:'overflow',kind:'process',boundary_id:null}}).ok,false);
  assert.equal(applyEditorCommand(original,JSON.parse('{"type":"component.create","component":{"id":"bad","kind":"process","boundary_id":null,"__proto__":{}}}')).ok,false);
  assert.equal(applyEditorCommand(original,{type:'component.create',component:{id:'bad',kind:'process',boundary_id:null,name:'x'.repeat(129)}}).ok,false);
});
test('revision identity alone leaves hash unchanged; editor semantic changes alter hash',async()=>{
  const before=await semanticHash(revision),renamed=edit(original,{type:'revision.rename',id:'next'});
  assert.deepEqual(await semanticHash(renamed.revision),before);
  assert.notEqual((await semanticHash(edit(original,command).revision)).digest,before.digest);
});

test('edited revision commits through immutable repository with new ID and retains previous bytes',async()=>{
  const scope={owner:'local-demo',project:'project-c03'},empty={head:null,receipts:[],history:[]};
  const first=await planRevisionCommit(empty,scope,{operationId:'op-1',expectedGeneration:0,expectedParentRevisionId:null,text:original});
  const changed=edit(edit(original,command).text,{type:'revision.rename',id:'editor-next'}).text;
  const next=await planRevisionCommit(first.snapshot,scope,{operationId:'op-2',expectedGeneration:1,expectedParentRevisionId:revision.revision_id,text:changed});
  await verifyRevisionSnapshot(next.snapshot,scope);assert.deepEqual(next.snapshot.history[0],first.snapshot.history[0]);assert.equal(next.snapshot.history[1].parentRevisionId,revision.revision_id);
});
test('reject command accessor and non-primitive metadata without evaluating accessor',()=>{
  let invoked=false;
  const component={id:'safe',kind:'process',boundary_id:null,get name(){invoked=true;return 'bad';}};
  assert.equal(applyEditorCommand(original,{type:'component.create',component}).ok,false);assert.equal(invoked,false);
  assert.equal(applyEditorCommand(original,{type:'component.create',component:{id:'safe',kind:'process',boundary_id:null,name:{toJSON:()=> 'bad'}}}).ok,false);
});

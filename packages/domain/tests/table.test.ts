import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {applyEditorCommand} from '../src/editor.ts';
import {projectDiagram,moveDiagramNode} from '../src/diagram.ts';
import {canonicalize,semanticHash} from '../src/canonical.ts';
const dir=new URL('../../../tests/fixtures/riskweft/C13/',import.meta.url),names=['positive.json','negative.json','README.md'],raw=names.map(n=>readFileSync(new URL(n,dir)));
const {revision,command,expected}=JSON.parse(raw[0].toString()),{cases}=JSON.parse(raw[1].toString()),text=JSON.stringify(revision);
function edit(source:string,cmd:unknown){const result=applyEditorCommand(source,cmd);assert.equal(result.ok,true);if(!result.ok)throw Error(result.code);return result;}
test('boundary rename updates members atomically and preserves directional crossing',async()=>{
  const result=edit(text,command);assert.deepEqual(result.revision,expected);assert.deepEqual(projectDiagram(result.revision).boundaries[0].members,['api','store']);assert.deepEqual(projectDiagram(result.revision).edges.filter(e=>e.crossing).map(e=>e.id),['request']);assert.notEqual((await semanticHash(result.revision)).digest,(await semanticHash(revision)).digest);assert.deepEqual(JSON.parse(text),revision);
  console.log(JSON.stringify({scope:'C13 table',fixture_sha256:Object.fromEntries(names.map((n,i)=>['tests/fixtures/riskweft/C13/'+n,createHash('sha256').update(raw[i]).digest('hex')])),expected}));
});
for(const c of cases)test('reject '+c.id,()=>{const result=applyEditorCommand(text,c.command);assert.equal(result.ok,false);if(!result.ok)assert.equal(result.code,c.code);assert.deepEqual(JSON.parse(text),revision);});
test('create empty boundary, move membership explicitly, remove previous boundary',()=>{
  let result=edit(text,{type:'boundary.create',boundary:{id:'next',name:'New',owner:'team'}});
  for(const component of result.revision.components.filter(c=>c.boundary_id==='service'))result=edit(result.text,{type:'component.update',id:component.id,component:{...component,boundary_id:'next'}});
  result=edit(result.text,{type:'boundary.delete',id:'service'});assert.deepEqual(result.revision.trust_boundaries,[{id:'next',name:'New',owner:'team'}]);assert.deepEqual(projectDiagram(result.revision).boundaries[0].members,['api','store']);
});
test('boundary update rejects duplicate target and unsupported metadata',()=>{
  const next=edit(text,{type:'boundary.create',boundary:{id:'next'}});
  assert.equal(applyEditorCommand(next.text,{type:'boundary.update',id:'service',boundary:{id:'next'}}).ok,false);
  assert.equal(applyEditorCommand(text,{type:'boundary.create',boundary:{id:'bad',name:'x'.repeat(129)}}).ok,false);
  assert.equal(applyEditorCommand(text,{type:'boundary.create',boundary:{id:'bad',owner:{}}}).ok,false);
});
test('table layout action uses same canonical guard as pointer layout',async()=>{
  const point=projectDiagram(revision).nodes.find(n=>n.id==='api')!,result=moveDiagramNode(text,'api',{x:point.x+10,y:point.y});
  assert.equal(result.ok,true);if(!result.ok)throw Error(result.code);
  assert.equal(canonicalize(JSON.parse(result.text)),canonicalize(revision));assert.deepEqual(await semanticHash(JSON.parse(result.text)),await semanticHash(revision));
});
test('boundary limit and hostile fields fail closed',()=>{
  const full={...revision,trust_boundaries:[...revision.trust_boundaries,...Array.from({length:199},(_,i)=>({id:'b'+i}))]};
  assert.equal(applyEditorCommand(JSON.stringify(full),{type:'boundary.create',boundary:{id:'overflow'}}).ok,false);
  assert.equal(applyEditorCommand(text,JSON.parse('{"type":"boundary.create","boundary":{"id":"safe","__proto__":{}}}')).ok,false);
});

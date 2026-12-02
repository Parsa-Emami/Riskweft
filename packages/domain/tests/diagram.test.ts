import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {projectDiagram,readDiagram,moveDiagramNode} from '../src/diagram.ts';
import {canonicalize,semanticHash} from '../src/canonical.ts';
const dir=new URL('../../../tests/fixtures/riskweft/C12/',import.meta.url),names=['positive.json','negative.json','README.md'],raw=names.map(n=>readFileSync(new URL(n,dir)));
const {revision,move,expected_layout,expected}=JSON.parse(raw[0].toString()),{cases}=JSON.parse(raw[1].toString());
const text=JSON.stringify(revision);
test('typed diagram derives sorted nodes, directed edges, crossing and boundary membership',()=>{
  const d=projectDiagram(revision);assert.equal(d.version,1);assert.deepEqual(d.nodes.map(n=>n.id),expected.nodes);assert.deepEqual(d.edges.map(e=>e.id),expected.edges);assert.deepEqual(d.edges.filter(e=>e.crossing).map(e=>e.id),expected.crossings);assert.deepEqual(d.boundaries[0].members,expected.members);assert.equal(d.edges.find(e=>e.id==='request')!.source_id,'client');assert.equal(d.edges.find(e=>e.id==='request')!.target_id,'api');
  console.log(JSON.stringify({scope:'C12 diagram',fixture_sha256:Object.fromEntries(names.map((n,i)=>['tests/fixtures/riskweft/C12/'+n,createHash('sha256').update(raw[i]).digest('hex')])),expected}));
});
test('move changes only layout and preserves canonical bytes, hash and revision ID',async()=>{
  const result=moveDiagramNode(text,move.id,move.point);assert.equal(result.ok,true);if(!result.ok)throw Error(result.code);
  const next=JSON.parse(result.text);assert.deepEqual(next,{...revision,layout:expected_layout});assert.equal(canonicalize(next),canonicalize(revision));assert.deepEqual(await semanticHash(next),await semanticHash(revision));assert.deepEqual(JSON.parse(text),revision);
});
for(const c of cases)test('reject '+c.id,()=>{const result=moveDiagramNode(text,c.node,c.point);assert.equal(result.ok,false);if(!result.ok)assert.equal(result.code,c.code);});
test('deterministic layout without coordinates independent of collection ordering',()=>{
  const source={...revision,layout:{}},reordered={...source,components:[...source.components].reverse(),flows:[...source.flows].reverse(),trust_boundaries:[...source.trust_boundaries].reverse()};assert.deepEqual(projectDiagram(source),projectDiagram(reordered));
});
test('preview never mutates source and crossing is semantic rather than geometric',()=>{
  const d=projectDiagram(revision,{id:'client',point:{x:240,y:100}});assert.equal(d.nodes.find(n=>n.id==='client')!.x,240);assert.equal(d.edges.find(e=>e.id==='request')!.crossing,true);assert.equal(revision.layout.client.x,60);
});
test('self-loop, reciprocal and parallel flows have distinct finite paths',()=>{
  const r={...revision,flows:[...revision.flows,{id:'loop',source_id:'api',target_id:'api'},{id:'reverse',source_id:'api',target_id:'client'},{id:'parallel',source_id:'client',target_id:'api'}]};const d=projectDiagram(r);assert.equal(new Set(d.edges.map(e=>e.path)).size,d.edges.length);assert.ok(d.edges.every(e=>!/(NaN|Infinity)/.test(e.path)));assert.match(d.edges.find(e=>e.id==='loop')!.path,/ C /);
});
test('empty model and empty boundary have explicit finite bounds',()=>{
  const empty={...revision,components:[],flows:[],layout:{}};const d=projectDiagram(empty);assert.equal(d.nodes.length,0);assert.equal(d.edges.length,0);assert.deepEqual(d.boundaries[0].members,[]);assert.ok(d.bounds.width>0&&d.bounds.height>0);
});
test('malformed layout, nonfinite coordinates, duplicate keys and dangling refs fail closed',()=>{
  for(const bad of [{...revision,layout:{api:{x:1000001,y:0}}},{...revision,layout:{api:{x:0,y:null}}},{...revision,flows:[{id:'bad',source_id:'missing',target_id:'api'}]}])assert.equal(readDiagram(JSON.stringify(bad)).ok,false);
  assert.equal(readDiagram('{"schema_version":1,"schema_version":1}').ok,false);assert.equal(moveDiagramNode(text,'api',{x:NaN,y:0}).ok,false);assert.equal(moveDiagramNode(text,'api',{x:Infinity,y:0}).ok,false);
});
test('ambiguous typed namespace layout rejects move without changing model',()=>{
  const shared={...revision,flows:[...revision.flows,{id:'api',source_id:'api',target_id:'store'}]};const result=moveDiagramNode(JSON.stringify(shared),'api',{x:1,y:2});assert.equal(result.ok,false);if(!result.ok)assert.equal(result.code,'AMBIGUOUS_LAYOUT');
});
test('bounded layout rejects adding a key to a full coordinate map',()=>{
  const full={...revision,layout:Object.fromEntries(Array.from({length:900},(_,i)=>['p'+i,{x:0,y:0}]))};assert.equal(moveDiagramNode(JSON.stringify(full),'api',{x:1,y:2}).ok,false);
});

test('default positions reserve existing imported coordinates before assigning missing nodes',()=>{
  const source={...revision,layout:{store:{x:60,y:80}}};const diagram=projectDiagram(source);
  assert.deepEqual(diagram.nodes.find(n=>n.id==='store')&&[diagram.nodes.find(n=>n.id==='store')!.x,diagram.nodes.find(n=>n.id==='store')!.y],[60,80]);
  assert.equal(new Set(diagram.nodes.map(n=>n.x+','+n.y)).size,3);
});
test('fit bounds include every finite edge control point even for parallel and reciprocal routes',()=>{
  const source={...revision,flows:Array.from({length:25},(_,i)=>({id:'loop-'+i,source_id:'api',target_id:'api'}))};const d=projectDiagram(source);
  for(const edge of d.edges){const coords=edge.path.match(/-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/gi)!.map(Number);for(let i=0;i<coords.length;i+=2){assert.ok(coords[i]>=d.bounds.x&&coords[i]<=d.bounds.x+d.bounds.width);assert.ok(coords[i+1]>=d.bounds.y&&coords[i+1]<=d.bounds.y+d.bounds.height);}}
});

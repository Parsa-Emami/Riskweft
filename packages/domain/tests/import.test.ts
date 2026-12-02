import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {importModel,validImportResult,MAX_IMPORT_BYTES} from '../src/import.ts';
import {semanticHash} from '../src/canonical.ts';
import {inspectRevision} from '../src/index.ts';
const dir=new URL('../../../tests/fixtures/riskweft/C10/',import.meta.url),names=['positive.json','negative.json','README.md'],raw=names.map(n=>readFileSync(new URL(n,dir)));
const positive=JSON.parse(raw[0].toString()),{cases}=JSON.parse(raw[1].toString());
const encode=(x:unknown)=>new TextEncoder().encode(typeof x==='string'?x:JSON.stringify(x));
const hash=await semanticHash(positive),envelope={format:'riskweft-model',version:1,revision:positive,semantic_hash:hash};
test('raw model and verified envelope return the exact same validated draft',async()=>{
  const raw=await importModel('model.json',encode(positive)),wrapped=await importModel('model.json',encode(envelope));
  assert.deepEqual(raw,{ok:true,text:JSON.stringify(positive),semantic_hash:hash,integrity:'computed'});assert.deepEqual(wrapped,{...raw,integrity:'verified'});assert.equal(validImportResult(wrapped),true);
  console.log(JSON.stringify({scope:'C10 portable import',fixture_sha256:Object.fromEntries(names.map((n,i)=>['tests/fixtures/riskweft/C10/'+n,createHash('sha256').update(readFileSync(new URL(n,dir))).digest('hex')])),semantic_hash:hash}));
});
const inputs:Record<string,[string,Uint8Array]>={
  malformed:['model.json',encode('{')],encoding:['model.json',new Uint8Array([0xc0,0xaf])],oversize:['model.json',new Uint8Array(MAX_IMPORT_BYTES+1)],traversal:['../model.json',encode(positive)],archive:['model.zip',encode(positive)],
  duplicate_key:['model.json',encode('{"schema_version":1,"schema_versio\\u006e":1}')],unsafe_key:['model.json',encode('{"nested":{"\\u005f_proto__":1}}')],depth:['model.json',encode('['.repeat(18)+'0'+']'.repeat(18))],
  unsupported:['model.json',encode({...envelope,version:2})],dangling:['model.json',encode({...positive,flows:[{id:'bad',source_id:'missing',target_id:'api'}]})],duplicate:['model.json',encode({...positive,components:[...positive.components,positive.components[0]]})],
  boundary:['model.json',encode({...positive,components:[{...positive.components[0],boundary_id:'missing'}]})],hash:['model.json',encode({...envelope,semantic_hash:{...hash,digest:'0'.repeat(64)}})],extra:['model.json',encode({...envelope,path:'../other'})]
};
for(const c of cases)test('reject '+c.id,async()=>{assert.deepEqual(await importModel(...inputs[c.id]),{ok:false,code:c.code});});
test('strict parser also rejects ambiguous ordinary inspection JSON',()=>{
  const input=JSON.stringify(positive).replace('"schema_version":1','"schema_version":1,"schema_version":1');assert.equal(inspectRevision(input).ok,false);
});
test('response validation rejects malformed success, unknown code and unsafe draft',()=>{
  assert.equal(validImportResult({ok:false,code:'UNKNOWN'}),false);assert.equal(validImportResult({ok:true,text:'{}',semantic_hash:hash,integrity:'verified'}),false);assert.equal(validImportResult({ok:true,text:JSON.stringify(positive),semantic_hash:{...hash,digest:'bad'},integrity:'verified'}),false);
});

test('legacy inspection error taxonomy survives strict JSON rejection',()=>{
  const hostile=JSON.stringify(positive).replace(/}$/,',"__proto__":{}}');
  const result=inspectRevision(hostile);assert.equal(result.ok,false);if(!result.ok)assert.equal(result.error.code,'INVALID_REVISION');
});
test('portable schema uses the exact active revision shape and rejects mismatched claims',async()=>{
  const schema=JSON.parse(readFileSync(new URL('../../../contracts/portable-model.schema.json',import.meta.url),'utf8'));
  const input=JSON.parse(readFileSync(new URL('../../../contracts/input.schema.json',import.meta.url),'utf8'));
  delete input.$schema;delete input.$id;assert.deepEqual(schema.properties.revision,input);
  assert.deepEqual(await importModel('model.json',encode({...envelope,semantic_hash:{...hash,extra:true}})),{ok:false,code:'INVALID_DOCUMENT'});
});
test('byte size includes whitespace and UTF-8, safe basename is enforced',async()=>{
  const text=JSON.stringify(positive),padding=MAX_IMPORT_BYTES-Buffer.byteLength(text);
  assert.equal((await importModel('model.json',encode(text+' '.repeat(padding)))).ok,true);
  assert.deepEqual(await importModel('model.json',encode(text+' '.repeat(padding+1))),{ok:false,code:'INPUT_TOO_LARGE'});
  for(const name of ['a/b.json','a\\b.json','..json','a%2fb.json','a.json.exe','a.json\n'])assert.deepEqual(await importModel(name,encode(positive)),{ok:false,code:'UNSAFE_FILE'});
});

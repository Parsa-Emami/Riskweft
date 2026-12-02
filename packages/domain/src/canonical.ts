import {parseStrictJson,JsonInputError} from './strict-json.ts';
import {ArchitectureModel,requireValue} from './model.ts';
import {MAX_REVISION_BYTES,type SemanticHash} from './contracts.ts';

export const SEMANTIC_HASH_ALGORITHM='riskweft-semantic-v1-sha256' as const;
type Primitive=string|number|boolean|null;
type Json=Primitive|readonly Json[]|{readonly [key:string]:Json};
const compare=(a:string,b:string)=>a<b?-1:a>b?1:0;
function serialize(value:Json):string{
  if(value===null||typeof value!=='object')return JSON.stringify(value);
  if(Array.isArray(value))return '['+value.map(serialize).join(',')+']';
  const record=value as {readonly [key:string]:Json};
  return '{'+Object.keys(record).sort(compare).map(key=>JSON.stringify(key)+':'+serialize(record[key])).join(',')+'}';
}
function sorted<T extends {id:string}>(records:readonly T[]):T[]{return [...records].sort((a,b)=>compare(a.id,b.id));}
export function canonicalize(value:unknown):string{
  const revision=ArchitectureModel.from(value).revision;
  return serialize({schema_version:revision.schema_version,project_id:revision.project_id,
    components:sorted(revision.components),flows:sorted(revision.flows),trust_boundaries:sorted(revision.trust_boundaries),
    ...(revision.rule_pack_digest===undefined?{}:{rule_pack_digest:revision.rule_pack_digest})});
}
export async function semanticHash(value:unknown):Promise<SemanticHash>{
  const text=canonicalize(value);
  requireValue(!!globalThis.crypto?.subtle,'HASH_UNAVAILABLE','Secure semantic digest provider unavailable.');
  const bytes=new TextEncoder().encode(SEMANTIC_HASH_ALGORITHM+'\n'+text);
  try{
    const hash=await crypto.subtle.digest('SHA-256',bytes);
    return {algorithm:SEMANTIC_HASH_ALGORITHM,digest:Array.from(new Uint8Array(hash),byte=>byte.toString(16).padStart(2,'0')).join('')};
  }catch{requireValue(false,'HASH_UNAVAILABLE','Secure semantic digest failed.');}
}
export async function hashRevisionText(text:string):Promise<SemanticHash>{
  requireValue(typeof text==='string','INVALID_REQUEST','Expected revision JSON text.');
  requireValue(text.length<=MAX_REVISION_BYTES&&new TextEncoder().encode(text).byteLength<=MAX_REVISION_BYTES,'INPUT_TOO_LARGE','Revision exceeds input limit.');
  let value:unknown;
  try{value=parseStrictJson(text);}catch(error){requireValue(false,error instanceof JsonInputError&&error.code==='UNSAFE_KEY'?'INVALID_REVISION':'INVALID_JSON','Invalid revision JSON.');}
  return semanticHash(value);
}
export function equalSemanticHash(a:SemanticHash,b:SemanticHash):boolean{return a.algorithm===b.algorithm&&a.digest===b.digest;}

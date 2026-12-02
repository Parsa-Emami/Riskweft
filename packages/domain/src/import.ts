import {MAX_REVISION_BYTES,validRevision,matchesContract,type SemanticHash} from './contracts.ts';
import {ArchitectureModel,DomainError} from './model.ts';
import {semanticHash,equalSemanticHash,SEMANTIC_HASH_ALGORITHM} from './canonical.ts';
import portableSchema from '../../../contracts/portable-model.schema.json' with {type:'json'};
import {parseStrictJson,JsonInputError} from './strict-json.ts';

export const MAX_IMPORT_BYTES=MAX_REVISION_BYTES;
export const IMPORT_FORMAT='riskweft-model';
export type ImportCode='INVALID_JSON'|'INPUT_TOO_LARGE'|'UNSUPPORTED_VERSION'|'INVALID_REVISION'|'DUPLICATE_ID'|'UNKNOWN_COMPONENT'|'UNKNOWN_BOUNDARY'|'HASH_UNAVAILABLE'|'INVALID_REQUEST'|'UNSAFE_FILE'|'INVALID_ENCODING'|'DUPLICATE_KEY'|'UNSAFE_KEY'|'JSON_DEPTH_EXCEEDED'|'INVALID_DOCUMENT'|'HASH_MISMATCH'|'IMPORT_CANCELLED'|'IMPORT_TIMEOUT'|'IMPORT_FAILED'|'DRAFT_CHANGED';
export type ImportResult={ok:true;text:string;semantic_hash:SemanticHash;integrity:'verified'|'computed'}|{ok:false;code:ImportCode};
const codes=new Set<string>(['INVALID_JSON','INPUT_TOO_LARGE','UNSUPPORTED_VERSION','INVALID_REVISION','DUPLICATE_ID','UNKNOWN_COMPONENT','UNKNOWN_BOUNDARY','HASH_UNAVAILABLE','INVALID_REQUEST','UNSAFE_FILE','INVALID_ENCODING','DUPLICATE_KEY','UNSAFE_KEY','JSON_DEPTH_EXCEEDED','INVALID_DOCUMENT','HASH_MISMATCH','IMPORT_CANCELLED','IMPORT_TIMEOUT','IMPORT_FAILED','DRAFT_CHANGED']);
const object=(x:unknown):x is Record<string,unknown>=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const exact=(x:unknown,keys:string[]):x is Record<string,unknown>=>object(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const validHash=(x:unknown):x is SemanticHash=>exact(x,['algorithm','digest'])&&x.algorithm===SEMANTIC_HASH_ALGORITHM&&typeof x.digest==='string'&&/^[a-f0-9]{64}$/.test(x.digest);
export function fileError(name:string,size:number):ImportCode|null{
  if(typeof name!=='string'||!/^[A-Za-z0-9][A-Za-z0-9._-]{0,122}\.json$/i.test(name)||name.includes('..'))return 'UNSAFE_FILE';
  if(!Number.isSafeInteger(size)||size<0)return 'INVALID_REQUEST';
  return size>MAX_IMPORT_BYTES?'INPUT_TOO_LARGE':null;
}
export async function importModel(name:string,bytes:Uint8Array):Promise<ImportResult>{
  if(!(bytes instanceof Uint8Array))return {ok:false,code:'INVALID_REQUEST'};
  const invalid=fileError(name,bytes.byteLength);if(invalid)return {ok:false,code:invalid};
  let text:string;
  try{text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}catch{return {ok:false,code:'INVALID_ENCODING'};}
  try{
    const document=parseStrictJson(text);
    let revision=document,claimed:SemanticHash|undefined;
    if(object(document)&&Object.hasOwn(document,'format')){
      if(document.format!==IMPORT_FORMAT)return {ok:false,code:'INVALID_DOCUMENT'};
      if(document.version!==1)return {ok:false,code:'UNSUPPORTED_VERSION'};
      if(!exact(document,['format','version','revision','semantic_hash'])||!validHash(document.semantic_hash))return {ok:false,code:'INVALID_DOCUMENT'};
      revision=document.revision;claimed=document.semantic_hash;
    }
    ArchitectureModel.from(revision);
    if(claimed&&!matchesContract(document,portableSchema as unknown as Parameters<typeof matchesContract>[1]))return {ok:false,code:'INVALID_DOCUMENT'};
    if(!validRevision(revision))return {ok:false,code:'INVALID_REVISION'};
    const hash=await semanticHash(revision);
    if(claimed&&!equalSemanticHash(claimed,hash))return {ok:false,code:'HASH_MISMATCH'};
    const normalized=JSON.stringify(revision);
    if(new TextEncoder().encode(normalized).byteLength>MAX_REVISION_BYTES)return {ok:false,code:'INPUT_TOO_LARGE'};
    return {ok:true,text:normalized,semantic_hash:hash,integrity:claimed?'verified':'computed'};
  }catch(error){
    if((error instanceof DomainError||error instanceof JsonInputError)&&codes.has(error.code))return {ok:false,code:error.code as ImportCode};
    return {ok:false,code:'IMPORT_FAILED'};
  }
}
export function validImportResult(value:unknown):value is ImportResult{
  if(!object(value))return false;
  if(value.ok===false)return exact(value,['ok','code'])&&typeof value.code==='string'&&codes.has(value.code);
  if(value.ok!==true||!exact(value,['ok','text','semantic_hash','integrity'])||typeof value.text!=='string'||value.text.length>MAX_REVISION_BYTES||new TextEncoder().encode(value.text).byteLength>MAX_REVISION_BYTES||!validHash(value.semantic_hash)||(value.integrity!=='verified'&&value.integrity!=='computed'))return false;
  try{ArchitectureModel.from(parseStrictJson(value.text));return true;}catch{return false;}
}

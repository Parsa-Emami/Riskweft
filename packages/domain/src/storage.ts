import {semanticHash,equalSemanticHash,SEMANTIC_HASH_ALGORITHM} from './canonical.ts';
import {inspectRevision,validRevision,MAX_REVISION_BYTES,type ArchitectureRevision,type SemanticHash} from './index.ts';

export const MAX_OPERATIONS=64;
export const SESSION_MS=900000;
export type StorageCode='INVALID_REVISION'|'SCOPE_DENIED'|'IDENTITY_REQUIRED'|'IDENTITY_EXPIRED'|'IDENTITY_REPLAYED'|'PROVIDER_UNAVAILABLE'|'INVALID_OPERATION'|'STALE_GENERATION'|'REPLAY_CONFLICT'|'BUSY'|'CAPACITY_EXCEEDED'|'QUOTA_EXCEEDED'|'INTERRUPTED'|'INTEGRITY_MISMATCH'|'STORAGE_UNAVAILABLE'|'PARENT_MISMATCH'|'STORAGE_BLOCKED';
export class StorageError extends Error {
  readonly code:StorageCode;
  constructor(code:StorageCode,message:string){super(message);this.code=code;}
}
export function demand(condition:unknown,code:StorageCode,message:string):asserts condition {
  if(!condition)throw new StorageError(code,message);
}
export const stableId=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(v);
export type Scope={owner:string;project:string};
export type Head={version:1|2|3;historyStart?:number;scope:Scope;generation:number;revisionId:string;text:string;digest:string;semanticHash?:SemanticHash};
export type Receipt={operationId:string;generation:number;revisionId:string;digest:string;semanticHash?:SemanticHash};
export type Snapshot={head:Head|null;receipts:Receipt[]};
export type CommitRequest={operationId:string;expectedGeneration:number;expectedParentRevisionId?:string|null;text:string};
export type CommitResult={receipt:Receipt;replayed:boolean};
export type Session=object;
export interface StoragePort {
  read(session:Session):Promise<Head|null>;
  commit(session:Session,request:CommitRequest):Promise<CommitResult>;
}
const scopesEqual=(a:Scope,b:Scope)=>a.owner===b.owner&&a.project===b.project;
export class LocalAuthority {
  private readonly grants=new WeakMap<Session,{expires:number;revoked:boolean}>();
  private readonly scope:Scope;
  private readonly clock:()=>number;
  constructor(scope:Scope,clock:()=>number=Date.now){
    demand(stableId(scope.owner)&&stableId(scope.project),'SCOPE_DENIED','Invalid local scope.');
    this.scope=Object.freeze({...scope});this.clock=clock;
  }
  issue(profile:'local-demo'|'local-private'):Session {
    demand(profile==='local-demo','PROVIDER_UNAVAILABLE','Private identity provider unavailable.');
    const token=Object.freeze({});this.grants.set(token,{expires:this.clock()+SESSION_MS,revoked:false});return token;
  }
  revoke(token:Session){const grant=this.grants.get(token);if(grant)grant.revoked=true;}
  check(token:Session,scope:Scope){
    const grant=this.grants.get(token);
    demand(grant,'IDENTITY_REQUIRED','Explicit local session required.');
    demand(!grant.revoked,'IDENTITY_REPLAYED','Revoked local session cannot be reused.');
    demand(this.clock()<grant.expires,'IDENTITY_EXPIRED','Local session expired.');
    demand(scopesEqual(this.scope,scope),'SCOPE_DENIED','Local session is outside selected scope.');
  }
}
export async function digestText(text:string):Promise<string>{
  demand(!!globalThis.crypto?.subtle,'STORAGE_UNAVAILABLE','Secure digest provider unavailable.');
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))),v=>v.toString(16).padStart(2,'0')).join('');
}
export function prepareRevision(text:string,scope:Scope):{text:string;revision:ArchitectureRevision}{
  demand(typeof text==='string'&&text.length<=MAX_REVISION_BYTES&&new TextEncoder().encode(text).byteLength<=MAX_REVISION_BYTES,'INVALID_REVISION','Revision exceeds storage input limit.');
  demand(inspectRevision(text).ok,'INVALID_REVISION','Revision rejected by domain contract.');
  const revision:unknown=JSON.parse(text);demand(validRevision(revision),'INVALID_REVISION','Invalid revision contract.');
  demand(revision.project_id===scope.project,'SCOPE_DENIED','Revision outside selected project.');
  const {layout,...semantic}=revision;void layout;
  return {text:JSON.stringify(semantic),revision:semantic};
}
const record=(v:unknown):v is Record<string,unknown>=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const hash=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const exact=(v:Record<string,unknown>,keys:string[])=>Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const validSemanticHash=(value:unknown):value is SemanticHash=>record(value)&&exact(value,['algorithm','digest'])&&value.algorithm===SEMANTIC_HASH_ALGORITHM&&hash(value.digest);
const optionalHash=(value:Record<string,unknown>,keys:string[])=>Object.hasOwn(value,'semanticHash')?exact(value,[...keys,'semanticHash'])&&validSemanticHash(value.semanticHash):exact(value,keys);
export async function verifySnapshot(snapshot:Snapshot,scope:Scope):Promise<void>{
  const {head,receipts}=snapshot;
  demand(Array.isArray(receipts)&&receipts.length<=MAX_OPERATIONS,'INTEGRITY_MISMATCH','Invalid receipt ledger.');
  if(head===null){demand(receipts.length===0,'INTEGRITY_MISMATCH','Orphan receipt ledger.');return;}
  demand(record(head)&&optionalHash(head,['version','scope','generation','revisionId','text','digest',...(head.version===3?['historyStart']:[])])&&(head.version===1&&head.semanticHash===undefined||(head.version===2||head.version===3)&&validSemanticHash(head.semanticHash))&&record(head.scope)&&exact(head.scope,['owner','project'])&&scopesEqual(head.scope,scope)&&Number.isSafeInteger(head.generation)&&head.generation>0&&head.generation===receipts.length&&stableId(head.revisionId)&&hash(head.digest)&&typeof head.text==='string','INTEGRITY_MISMATCH','Invalid stored head.');
  demand(head.version!==3||Number.isSafeInteger(head.historyStart)&&head.historyStart!>=1&&head.historyStart!<=head.generation,'INTEGRITY_MISMATCH','Invalid history anchor.');
  const seen=new Set<string>(),revisions=new Set<string>();
  let hasSemanticReceipt=false;
  for(let i=0;i<receipts.length;i++){
    const row=receipts[i];
    demand(record(row)&&optionalHash(row,['operationId','generation','revisionId','digest'])&&stableId(row.operationId)&&!seen.has(row.operationId)&&stableId(row.revisionId)&&!revisions.has(row.revisionId)&&row.generation===i+1&&hash(row.digest),'INTEGRITY_MISMATCH','Invalid stored receipt.');
    demand(!hasSemanticReceipt||row.semanticHash!==undefined,'INTEGRITY_MISMATCH','Semantic receipt ledger cannot revert to legacy format.');
    hasSemanticReceipt=hasSemanticReceipt||row.semanticHash!==undefined;
    seen.add(row.operationId);revisions.add(row.revisionId);
  }
  const latest=receipts.at(-1);
  demand(latest&&latest.digest===head.digest&&latest.revisionId===head.revisionId,'INTEGRITY_MISMATCH','Head and ledger disagree.');
  demand((latest.semanticHash===undefined)===(head.semanticHash===undefined)&&(!latest.semanticHash||!!head.semanticHash&&equalSemanticHash(latest.semanticHash,head.semanticHash)),'INTEGRITY_MISMATCH','Head and semantic receipt disagree.');
  let prepared;
  try{prepared=prepareRevision(head.text,scope);}catch{throw new StorageError('INTEGRITY_MISMATCH','Stored revision is invalid.');}
  demand(prepared.text===head.text&&prepared.revision.revision_id===head.revisionId&&await digestText(head.text)===head.digest,'INTEGRITY_MISMATCH','Stored revision integrity check failed.');
  if(head.semanticHash)demand(equalSemanticHash(head.semanticHash,await semanticHash(prepared.revision)),'INTEGRITY_MISMATCH','Stored semantic hash mismatch.');
}
export function planCommit(snapshot:Snapshot,scope:Scope,request:CommitRequest,prepared:{text:string;revision:ArchitectureRevision},digest:string,identity?:SemanticHash):{snapshot:Snapshot;result:CommitResult}{
  demand(stableId(request.operationId)&&Number.isSafeInteger(request.expectedGeneration)&&request.expectedGeneration>=0,'INVALID_OPERATION','Invalid operation identity or generation.');
  demand(identity===undefined||validSemanticHash(identity),'INVALID_OPERATION','Invalid semantic identity.');
  const existing=snapshot.receipts.find(row=>row.operationId===request.operationId);
  if(existing){
    demand((existing.semanticHash?!!identity&&equalSemanticHash(existing.semanticHash,identity):existing.digest===digest)&&existing.revisionId===prepared.revision.revision_id&&existing.generation===request.expectedGeneration+1,'REPLAY_CONFLICT','Operation ID belongs to another write.');
    return {snapshot,result:{receipt:existing,replayed:true}};
  }
  demand((!snapshot.head||snapshot.head.version===1)||identity!==undefined,'INVALID_OPERATION','Semantic hash required for new writes.');
  const generation=snapshot.head?.generation??0;
  demand(generation===request.expectedGeneration,'STALE_GENERATION','Stored revision changed; reload before writing.');
  demand(snapshot.receipts.length<MAX_OPERATIONS,'CAPACITY_EXCEEDED','Local ledger full; no data overwritten.');
  demand(!snapshot.receipts.some(row=>row.revisionId===prepared.revision.revision_id),'REPLAY_CONFLICT','Revision ID already committed.');
  const receipt={operationId:request.operationId,generation:generation+1,revisionId:prepared.revision.revision_id,digest,...(identity?{semanticHash:identity}:{})};
  return {snapshot:{head:{version:identity?2:1,scope:{...scope},generation:receipt.generation,revisionId:receipt.revisionId,text:prepared.text,digest,...(identity?{semanticHash:identity}:{})},receipts:[...snapshot.receipts,receipt]},result:{receipt,replayed:false}};
}

import {semanticHash,equalSemanticHash} from './canonical.ts';
import {demand,StorageError,verifySnapshot,prepareRevision,digestText,planCommit,MAX_OPERATIONS,type Scope,type Snapshot,type Head,type CommitRequest,type CommitResult,type Receipt,type StoragePort,type Session} from './storage.ts';
import type {SemanticHash} from './contracts.ts';
export type RevisionRecord={version:1;generation:number;revisionId:string;parentRevisionId:string|null;parentDigest:string|null;text:string;digest:string;semanticHash:SemanticHash};
export type RevisionSnapshot=Snapshot&{history:RevisionRecord[]};
export type RevisionArchive={head:Head|null;firstAvailableGeneration:number|null;unavailableGenerations:number;revisions:RevisionRecord[]};
export interface RevisionStoragePort extends StoragePort {archive(session:Session):Promise<RevisionArchive>}
const exact=(v:unknown,keys:string[]):boolean=>!!v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
function parent(receipts:Receipt[],generation:number){return receipts[generation-2]??null;}
async function fromHead(head:Head,receipts:Receipt[]):Promise<RevisionRecord>{
  const previous=parent(receipts,head.generation);
  return {version:1,generation:head.generation,revisionId:head.revisionId,parentRevisionId:previous?.revisionId??null,parentDigest:previous?.digest??null,text:head.text,digest:head.digest,semanticHash:head.semanticHash??await semanticHash(JSON.parse(head.text))};
}
export async function verifyRevisionSnapshot(snapshot:RevisionSnapshot,scope:Scope):Promise<void>{
  await verifySnapshot(snapshot,scope);
  const {head,receipts,history}=snapshot;
  demand(Array.isArray(history)&&history.length<=MAX_OPERATIONS,'INTEGRITY_MISMATCH','Invalid revision history.');
  if(!head||head.version!==3){demand(history.length===0,'INTEGRITY_MISMATCH','Unexpected history without versioned head.');return;}
  const first=head.historyStart!;
  demand(history.length===head.generation-first+1,'INTEGRITY_MISMATCH','Missing or extra revision history.');
  for(let i=0;i<history.length;i++){
    const row=history[i],generation=first+i,receipt=receipts[generation-1],previous=parent(receipts,generation);
    demand(exact(row,['version','generation','revisionId','parentRevisionId','parentDigest','text','digest','semanticHash'])&&row.version===1&&row.generation===generation&&row.revisionId===receipt.revisionId&&row.digest===receipt.digest&&row.parentRevisionId===(previous?.revisionId??null)&&row.parentDigest===(previous?.digest??null)&&typeof row.text==='string','INTEGRITY_MISMATCH','Revision history or parent linkage mismatch.');
    try{
      const prepared=prepareRevision(row.text,scope);
      demand(prepared.text===row.text&&prepared.revision.revision_id===row.revisionId&&await digestText(row.text)===row.digest,'INTEGRITY_MISMATCH','Historical revision byte integrity mismatch.');
      const identity=await semanticHash(prepared.revision);
      demand(exact(row.semanticHash,['algorithm','digest'])&&equalSemanticHash(row.semanticHash,identity)&&(!receipt.semanticHash||equalSemanticHash(receipt.semanticHash,identity)),'INTEGRITY_MISMATCH','Historical semantic identity mismatch.');
    }catch(error){if(error instanceof StorageError&&error.code==='INTEGRITY_MISMATCH')throw error;throw new StorageError('INTEGRITY_MISMATCH','Historical revision is invalid.');}
  }
  const latest=history.at(-1)!;
  demand(latest.text===head.text&&latest.digest===head.digest&&equalSemanticHash(latest.semanticHash,head.semanticHash!),'INTEGRITY_MISMATCH','Head does not match retained revision.');
}
export async function planRevisionCommit(snapshot:RevisionSnapshot,scope:Scope,request:CommitRequest):Promise<{snapshot:RevisionSnapshot;result:CommitResult;additions:RevisionRecord[]}>{
  await verifyRevisionSnapshot(snapshot,scope);
  const prepared=prepareRevision(request.text,scope),digest=await digestText(prepared.text),identity=await semanticHash(prepared.revision);
  const planned=planCommit(snapshot,scope,request,prepared,digest,identity);
  const expectedParent=parent(snapshot.receipts,planned.result.receipt.generation)?.revisionId??null;
  demand(request.expectedParentRevisionId===undefined||request.expectedParentRevisionId===expectedParent,'PARENT_MISMATCH','Parent revision changed; recover accepted head before committing.');
  if(planned.result.replayed)return {snapshot,result:planned.result,additions:[]};
  const additions:RevisionRecord[]=[];
  if(snapshot.head&&snapshot.head.version!==3)additions.push(await fromHead(snapshot.head,snapshot.receipts));
  additions.push(await fromHead(planned.snapshot.head!,planned.snapshot.receipts));
  const history=[...snapshot.history,...additions];
  const head:Head={...planned.snapshot.head!,version:3,historyStart:history[0].generation};
  return {snapshot:{head,receipts:planned.snapshot.receipts,history},result:planned.result,additions};
}
export async function revisionArchive(snapshot:RevisionSnapshot):Promise<RevisionArchive>{
  const revisions=snapshot.head&&snapshot.head.version!==3?[await fromHead(snapshot.head,snapshot.receipts)]:snapshot.history;
  const firstAvailableGeneration=revisions[0]?.generation??null;
  return {head:snapshot.head,firstAvailableGeneration,unavailableGenerations:firstAvailableGeneration===null?0:firstAvailableGeneration-1,revisions};
}

import {ResetFence,resetKey} from './reset-fence';
import {importProjectArchive,type ProjectArchive} from '../../../../packages/domain/src/project-archive.ts';
import {ScopedDeletion} from './deletion';
import {planRevisionCommit,verifyRevisionSnapshot,revisionArchive,type RevisionSnapshot,type RevisionArchive,type RevisionStoragePort} from '../../../../packages/domain/src/revisions.ts';
import {revisionRange,validateRevisionKeys,appendRevisions} from './revisions.ts';
import {LocalAuthority,StorageError,demand,stableId,type Scope,type Session,type Head,type CommitRequest,type CommitResult} from '../../../../packages/domain/src/storage.ts';
export const DATABASE='riskweft-local-c05';
const STORE='workspace';
export function normalize(error:unknown):StorageError{
  if(error instanceof StorageError)return error;
  if(error instanceof DOMException){
    if(error.name==='QuotaExceededError')return new StorageError('QUOTA_EXCEEDED','Browser quota exceeded; previous state retained.');
    if(error.name==='VersionError'||error.name==='InvalidStateError')return new StorageError('STORAGE_BLOCKED','Storage version or connection unavailable; close other RiskWeft tabs and reload. Do not clear browser data.');
    if(error.name==='AbortError')return new StorageError('INTERRUPTED','Transaction aborted; reload accepted state.');
  }
  return new StorageError('STORAGE_UNAVAILABLE','Browser storage unavailable; no success acknowledged.');
}
export function openDatabase():Promise<IDBDatabase>{
  return new Promise((resolve,reject)=>{
    if(!globalThis.indexedDB){reject(new StorageError('PROVIDER_UNAVAILABLE','IndexedDB unavailable.'));return;}
    let settled=false;
    let request:IDBOpenDBRequest;
    try{request=indexedDB.open(DATABASE,1);}catch(error){reject(normalize(error));return;}
    const fail=(error:unknown)=>{if(!settled){settled=true;clearTimeout(timer);reject(normalize(error));}};
    const timer=setTimeout(()=>fail(new StorageError('STORAGE_BLOCKED','Storage open deadline exceeded; close other RiskWeft tabs and retry. Do not clear browser data.')),5000);
    request.onupgradeneeded=()=>{if(settled){request.transaction?.abort();return;}request.result.createObjectStore(STORE);};
    request.onblocked=()=>fail(new StorageError('STORAGE_BLOCKED','Storage upgrade blocked; close other RiskWeft tabs and retry. Do not clear browser data.'));
    request.onerror=()=>fail(request.error);
    request.onsuccess=()=>{const db=request.result;if(settled){db.close();return;}settled=true;clearTimeout(timer);db.onversionchange=()=>db.close();resolve(db);};
  });
}
const archiveKey=(scope:Scope):IDBValidKey=>[scope.owner,scope.project,'restored-archive-v1'];
type Extra={archive:unknown;review:unknown;controls:unknown};
function snapshotTransaction<T=CommitResult>(db:IDBDatabase,scope:Scope,mode:IDBTransactionMode,checkReset:(value:unknown)=>void,apply?:(current:RevisionSnapshot,store:IDBObjectStore,extra:Extra)=>T,auxiliary:'none'|'keys'|'archive'='none'):Promise<RevisionSnapshot|T>{
  return new Promise((resolve,reject)=>{
    let tx:IDBTransaction;
    try{tx=db.transaction(STORE,mode,mode==='readwrite'?{durability:'strict'}:undefined);}catch(error){reject(normalize(error));return;}
    let result:RevisionSnapshot|T|undefined,failure:unknown,settled=false;
    const fail=(error:unknown)=>{if(settled)return;settled=true;clearTimeout(timer);reject(normalize(error));};
    const timer=setTimeout(()=>{
      // A completed transaction may have lost its acknowledgement. abort() can then
      // throw InvalidStateError. Always settle the caller without claiming rollback.
      failure=new StorageError('INTERRUPTED','Transaction acknowledgement timed out; outcome unknown. Retry the same operation or recover accepted state.');
      try{tx.abort();}catch{}
      fail(failure);
    },5000);
    tx.onerror=event=>{if(settled)return;const target=event.target as IDBRequest;failure=failure??target.error??tx.error;};
    tx.onabort=()=>fail(failure??tx.error??new DOMException('Aborted','AbortError'));
    tx.oncomplete=()=>{if(settled)return;if(failure||result===undefined){fail(failure);return;}settled=true;clearTimeout(timer);resolve(result);};
    try{
      const store=tx.objectStore(STORE),head=store.get([scope.owner,scope.project,'head']),ledger=store.get([scope.owner,scope.project,'ledger']);
      const range=revisionRange(scope),history=store.getAll(range,65),keys=store.getAllKeys(range,65),reset=store.get(resetKey(scope));
      const extraRequests=auxiliary==='none'?[]:[auxiliary==='archive'?store.get(archiveKey(scope)):store.getKey(archiveKey(scope)),store.getKey([scope.owner,scope.project,'triage-v1']),store.getKey([scope.owner,scope.project,'controls-v1'])];
      let finished=0;
      const ready=()=>{
        if(settled||++finished!==5+extraRequests.length)return;
        try{
          checkReset(reset.result);const h=head.result,l=ledger.result;
          demand((h===undefined)===(l===undefined),'INTEGRITY_MISMATCH','Incomplete atomic storage state.');
          demand(h===undefined||(h!==null&&Array.isArray(l)),'INTEGRITY_MISMATCH','Malformed stored records.');
          validateRevisionKeys(scope,keys.result,history.result);
          const snapshot:RevisionSnapshot={head:h===undefined?null:h,receipts:l===undefined?[]:l,history:history.result};
          result=apply?apply(snapshot,store,{archive:extraRequests[0]?.result,review:extraRequests[1]?.result,controls:extraRequests[2]?.result}):snapshot;
        }catch(error){failure=error;try{tx.abort();}catch{fail(error);}}
      };
      head.onsuccess=ready;ledger.onsuccess=ready;history.onsuccess=ready;keys.onsuccess=ready;reset.onsuccess=ready;for(const request of extraRequests)request.onsuccess=ready;
    }catch(error){failure=error;try{tx.abort();}catch{fail(error);}}
  });
}
export async function checkQuota(snapshot:unknown):Promise<void>{
  demand(!!navigator.storage?.estimate,'PROVIDER_UNAVAILABLE','Browser quota estimate unavailable.');
  const {usage,quota}=await navigator.storage.estimate();
  demand(typeof usage==='number'&&Number.isFinite(usage)&&usage>=0&&typeof quota==='number'&&Number.isFinite(quota)&&quota>=0,'STORAGE_UNAVAILABLE','Browser quota estimate unavailable.');
  const stagedBytes=new TextEncoder().encode(JSON.stringify(snapshot)).byteLength;
  demand(quota-usage>=stagedBytes*2+16384,'QUOTA_EXCEEDED','Insufficient browser storage headroom; previous state retained.');
}
export class IndexedDbStorage implements RevisionStoragePort {
  private busy=false;
  private readonly scope:Scope;
  private readonly authority:LocalAuthority;
  private readonly fence=new ResetFence();
  readonly deletion:ScopedDeletion;
  constructor(scope:Scope,authority:LocalAuthority){
    demand(stableId(scope.owner)&&stableId(scope.project),'SCOPE_DENIED','Invalid storage scope.');
    this.scope=Object.freeze({...scope});this.authority=authority;this.deletion=new ScopedDeletion(this.scope,this.authority,this.fence);
  }
  async verifiedSnapshot(session:Session):Promise<RevisionSnapshot>{
    this.authority.check(session,this.scope);
    let db:IDBDatabase|undefined;
    try{
      db=await openDatabase();
      const snapshot=await snapshotTransaction(db,this.scope,'readonly',value=>this.fence.check(session,value)) as RevisionSnapshot;
      await verifyRevisionSnapshot(snapshot,this.scope);
      this.authority.check(session,this.scope);return snapshot;
    }catch(error){throw normalize(error);}finally{db?.close();}
  }
  async archive(session:Session):Promise<RevisionArchive>{return revisionArchive(await this.verifiedSnapshot(session));}
  async read(session:Session):Promise<Head|null>{return (await this.archive(session)).head;}
  // Explicit restore is limited to an empty history and never imports replay authority.
  async restoreEmptyHistory(session:Session,text:string,digest:string):Promise<CommitResult>{
    this.authority.check(session,this.scope);
    demand(!this.busy,'BUSY','One write per adapter allowed.');
    this.busy=true;let db:IDBDatabase|undefined;
    try{
      const checked=await importProjectArchive(text,this.scope,digest),imported=checked.snapshot;
      await verifyRevisionSnapshot(imported,this.scope);
      demand(imported.head?.version===3&&imported.head.historyStart===1,'INTEGRITY_MISMATCH','Complete source history required.');
      const restored:RevisionSnapshot={head:imported.head,history:imported.history,receipts:imported.history.map(r=>({operationId:crypto.randomUUID(),generation:r.generation,revisionId:r.revisionId,digest:r.digest,semanticHash:r.semanticHash}))};
      await verifyRevisionSnapshot(restored,this.scope);
      this.authority.check(session,this.scope);
      db=await openDatabase();
      const before=await snapshotTransaction(db,this.scope,'readonly',value=>this.fence.check(session,value)) as RevisionSnapshot;
      await verifyRevisionSnapshot(before,this.scope);
      demand(before.head===null&&before.receipts.length===0&&before.history.length===0,'STALE_GENERATION','Restore requires an empty local revision history. Existing data is never replaced.');
      await checkQuota({restored,archive:text});
      const marker=crypto.randomUUID();
      return await snapshotTransaction(db,this.scope,'readwrite',value=>this.fence.check(session,value),(current,store,extra)=>{
        this.authority.check(session,this.scope);
        demand(JSON.stringify(current)===JSON.stringify(before),'STALE_GENERATION','Local history changed; restore refused.');
        demand(extra.archive===undefined&&extra.review===undefined&&extra.controls===undefined,'STALE_GENERATION','Restore requires an empty project, including review and control records.');
        appendRevisions(store,this.scope,restored.history);
        store.put(restored.head,[this.scope.owner,this.scope.project,'head']);
        store.put(restored.receipts,[this.scope.owner,this.scope.project,'ledger']);
        store.put(text,archiveKey(this.scope));
        store.put(marker,resetKey(this.scope));
        return {receipt:restored.receipts.at(-1)!,replayed:false};
      },'keys') as CommitResult;
    }catch(error){throw normalize(error);}finally{db?.close();this.busy=false;}
  }
  async readRestoredArchive(session:Session):Promise<ProjectArchive>{
    this.authority.check(session,this.scope);let db:IDBDatabase|undefined;
    try{
      db=await openDatabase();
      const read=await snapshotTransaction(db,this.scope,'readonly',value=>this.fence.check(session,value),(snapshot,_store,extra)=>({snapshot,text:extra.archive}),'archive') as {snapshot:RevisionSnapshot;text:unknown};
      await verifyRevisionSnapshot(read.snapshot,this.scope);
      demand(typeof read.text==='string','INVALID_OPERATION','No saved restored archive.');
      const archive=await importProjectArchive(read.text,this.scope);
      demand(read.snapshot.history.length>=archive.snapshot.history.length&&archive.snapshot.history.every((r,i)=>JSON.stringify(r)===JSON.stringify(read.snapshot.history[i])),'INTEGRITY_MISMATCH','Saved archive does not match the retained revision prefix.');
      this.authority.check(session,this.scope);return archive;
    }catch(error){throw normalize(error);}finally{db?.close();}
  }
  async commit(session:Session,request:CommitRequest):Promise<CommitResult>{
    this.authority.check(session,this.scope);
    demand(!this.busy,'BUSY','One write per adapter allowed.');
    demand(request&&stableId(request.operationId)&&Number.isSafeInteger(request.expectedGeneration)&&request.expectedGeneration>=0,'INVALID_OPERATION','Invalid operation request.');
    this.busy=true;let db:IDBDatabase|undefined;
    try{
      const captured={operationId:request.operationId,expectedGeneration:request.expectedGeneration,text:request.text,expectedParentRevisionId:request.expectedParentRevisionId};
      db=await openDatabase();
      const before=await snapshotTransaction(db,this.scope,'readonly',value=>this.fence.check(session,value)) as RevisionSnapshot;
      const planned=await planRevisionCommit(before,this.scope,captured);this.authority.check(session,this.scope);
      if(!planned.result.replayed)await checkQuota({head:planned.snapshot.head,receipts:planned.snapshot.receipts,additions:planned.additions});
      this.authority.check(session,this.scope);
      return await snapshotTransaction(db,this.scope,'readwrite',value=>this.fence.check(session,value),(current,store)=>{
        this.authority.check(session,this.scope);
        demand(JSON.stringify(current)===JSON.stringify(before),'STALE_GENERATION','Concurrent writer changed storage; reload before retry.');
        const next=planned;
        if(!next.result.replayed){
          appendRevisions(store,this.scope,next.additions);
          store.put(next.snapshot.head,[this.scope.owner,this.scope.project,'head']);
          store.put(next.snapshot.receipts,[this.scope.owner,this.scope.project,'ledger']);
        }
        return next.result;
      }) as CommitResult;
    }catch(error){throw normalize(error);}finally{db?.close();this.busy=false;}
  }
}

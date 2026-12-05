import {ResetFence,resetKey} from './reset-fence';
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
function snapshotTransaction(db:IDBDatabase,scope:Scope,mode:IDBTransactionMode,checkReset:(value:unknown)=>void,apply?:(current:RevisionSnapshot,store:IDBObjectStore)=>CommitResult):Promise<RevisionSnapshot|CommitResult>{
  return new Promise((resolve,reject)=>{
    let tx:IDBTransaction;
    try{tx=db.transaction(STORE,mode,mode==='readwrite'?{durability:'strict'}:undefined);}catch(error){reject(normalize(error));return;}
    let result:RevisionSnapshot|CommitResult|undefined,failure:unknown,settled=false;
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
      let finished=0;
      const ready=()=>{
        if(settled||++finished!==5)return;
        try{
          checkReset(reset.result);const h=head.result,l=ledger.result;
          demand((h===undefined)===(l===undefined),'INTEGRITY_MISMATCH','Incomplete atomic storage state.');
          demand(h===undefined||(h!==null&&Array.isArray(l)),'INTEGRITY_MISMATCH','Malformed stored records.');
          validateRevisionKeys(scope,keys.result,history.result);
          const snapshot:RevisionSnapshot={head:h===undefined?null:h,receipts:l===undefined?[]:l,history:history.result};
          result=apply?apply(snapshot,store):snapshot;
        }catch(error){failure=error;try{tx.abort();}catch{fail(error);}}
      };
      head.onsuccess=ready;ledger.onsuccess=ready;history.onsuccess=ready;keys.onsuccess=ready;reset.onsuccess=ready;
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
  async restoreEmptyHistory(session:Session,source:RevisionSnapshot):Promise<CommitResult>{
    this.authority.check(session,this.scope);
    demand(!this.busy,'BUSY','One write per adapter allowed.');
    this.busy=true;let db:IDBDatabase|undefined;
    try{
      const imported=structuredClone(source);
      await verifyRevisionSnapshot(imported,this.scope);
      demand(imported.head?.version===3&&imported.head.historyStart===1,'INTEGRITY_MISMATCH','Complete source history required.');
      const restored:RevisionSnapshot={head:imported.head,history:imported.history,receipts:imported.history.map(r=>({operationId:crypto.randomUUID(),generation:r.generation,revisionId:r.revisionId,digest:r.digest,semanticHash:r.semanticHash}))};
      await verifyRevisionSnapshot(restored,this.scope);
      this.authority.check(session,this.scope);
      db=await openDatabase();
      const before=await snapshotTransaction(db,this.scope,'readonly',value=>this.fence.check(session,value)) as RevisionSnapshot;
      await verifyRevisionSnapshot(before,this.scope);
      demand(before.head===null&&before.receipts.length===0&&before.history.length===0,'STALE_GENERATION','Restore requires an empty local revision history. Existing data is never replaced.');
      await checkQuota(restored);
      return await snapshotTransaction(db,this.scope,'readwrite',value=>this.fence.check(session,value),(current,store)=>{
        this.authority.check(session,this.scope);
        demand(JSON.stringify(current)===JSON.stringify(before),'STALE_GENERATION','Local history changed; restore refused.');
        appendRevisions(store,this.scope,restored.history);
        store.put(restored.head,[this.scope.owner,this.scope.project,'head']);
        store.put(restored.receipts,[this.scope.owner,this.scope.project,'ledger']);
        return {receipt:restored.receipts.at(-1)!,replayed:false};
      }) as CommitResult;
    }catch(error){throw normalize(error);}finally{db?.close();this.busy=false;}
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

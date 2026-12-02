import {semanticHash} from '../../../../packages/domain/src/canonical.ts';
import {LocalAuthority,StorageError,demand,digestText,prepareRevision,verifySnapshot,planCommit,stableId,type Scope,type Session,type Snapshot,type Head,type CommitRequest,type CommitResult,type StoragePort} from '../../../../packages/domain/src/storage.ts';
export const DATABASE='riskweft-local-c05';
const STORE='workspace';
function normalize(error:unknown):StorageError{
  if(error instanceof StorageError)return error;
  if(error instanceof DOMException){
    if(error.name==='QuotaExceededError')return new StorageError('QUOTA_EXCEEDED','Browser quota exceeded; previous state retained.');
    if(error.name==='AbortError')return new StorageError('INTERRUPTED','Transaction aborted; reload accepted state.');
  }
  return new StorageError('STORAGE_UNAVAILABLE','Browser storage unavailable; no success acknowledged.');
}
function openDatabase():Promise<IDBDatabase>{
  return new Promise((resolve,reject)=>{
    if(!globalThis.indexedDB){reject(new StorageError('PROVIDER_UNAVAILABLE','IndexedDB unavailable.'));return;}
    let settled=false;
    let request:IDBOpenDBRequest;
    try{request=indexedDB.open(DATABASE,1);}catch(error){reject(normalize(error));return;}
    const fail=(error:unknown)=>{if(!settled){settled=true;clearTimeout(timer);reject(normalize(error));}};
    const timer=setTimeout(()=>fail(new StorageError('STORAGE_UNAVAILABLE','Storage open deadline exceeded.')),5000);
    request.onupgradeneeded=()=>{if(settled){request.transaction?.abort();return;}request.result.createObjectStore(STORE);};
    request.onblocked=()=>fail(new StorageError('STORAGE_UNAVAILABLE','Storage upgrade blocked.'));
    request.onerror=()=>fail(request.error);
    request.onsuccess=()=>{const db=request.result;if(settled){db.close();return;}settled=true;clearTimeout(timer);db.onversionchange=()=>db.close();resolve(db);};
  });
}
function snapshotTransaction(db:IDBDatabase,scope:Scope,mode:IDBTransactionMode,apply?:(current:Snapshot,store:IDBObjectStore)=>CommitResult):Promise<Snapshot|CommitResult>{
  return new Promise((resolve,reject)=>{
    let tx:IDBTransaction;
    try{tx=db.transaction(STORE,mode,mode==='readwrite'?{durability:'strict'}:undefined);}catch(error){reject(normalize(error));return;}
    let result:Snapshot|CommitResult|undefined,failure:unknown;
    const timer=setTimeout(()=>{try{tx.abort();failure=new StorageError('INTERRUPTED','Transaction deadline exceeded.');}catch{}},5000);
    tx.onerror=event=>{const target=event.target as IDBRequest;failure=failure??target.error??tx.error;};
    tx.onabort=()=>{clearTimeout(timer);reject(normalize(failure??tx.error??new DOMException('Aborted','AbortError')));};
    tx.oncomplete=()=>{clearTimeout(timer);if(failure||result===undefined)reject(normalize(failure));else resolve(result);};
    try{
      const store=tx.objectStore(STORE),head=store.get([scope.owner,scope.project,'head']),ledger=store.get([scope.owner,scope.project,'ledger']);
      let finished=0;
      const ready=()=>{
        if(++finished!==2)return;
        try{
          const h=head.result,l=ledger.result;
          demand((h===undefined)===(l===undefined),'INTEGRITY_MISMATCH','Incomplete atomic storage state.');
          demand(h===undefined||(h!==null&&Array.isArray(l)),'INTEGRITY_MISMATCH','Malformed stored records.');
          const snapshot:Snapshot={head:h===undefined?null:h,receipts:l===undefined?[]:l};
          result=apply?apply(snapshot,store):snapshot;
        }catch(error){failure=error;try{tx.abort();}catch{}}
      };
      head.onsuccess=ready;ledger.onsuccess=ready;
    }catch(error){failure=error;try{tx.abort();}catch{clearTimeout(timer);reject(normalize(error));}}
  });
}
async function checkQuota(snapshot:Snapshot):Promise<void>{
  demand(!!navigator.storage?.estimate,'PROVIDER_UNAVAILABLE','Browser quota estimate unavailable.');
  const {usage,quota}=await navigator.storage.estimate();
  demand(typeof usage==='number'&&Number.isFinite(usage)&&usage>=0&&typeof quota==='number'&&Number.isFinite(quota)&&quota>=0,'STORAGE_UNAVAILABLE','Browser quota estimate unavailable.');
  const stagedBytes=new TextEncoder().encode(JSON.stringify(snapshot)).byteLength;
  demand(quota-usage>=stagedBytes*2+16384,'QUOTA_EXCEEDED','Insufficient browser storage headroom; previous state retained.');
}
export class IndexedDbStorage implements StoragePort {
  private busy=false;
  private readonly scope:Scope;
  private readonly authority:LocalAuthority;
  constructor(scope:Scope,authority:LocalAuthority){
    demand(stableId(scope.owner)&&stableId(scope.project),'SCOPE_DENIED','Invalid storage scope.');
    this.scope=Object.freeze({...scope});this.authority=authority;
  }
  async read(session:Session):Promise<Head|null>{
    this.authority.check(session,this.scope);
    let db:IDBDatabase|undefined;
    try{
      db=await openDatabase();
      const snapshot=await snapshotTransaction(db,this.scope,'readonly') as Snapshot;
      await verifySnapshot(snapshot,this.scope);this.authority.check(session,this.scope);return snapshot.head;
    }catch(error){throw normalize(error);}finally{db?.close();}
  }
  async commit(session:Session,request:CommitRequest):Promise<CommitResult>{
    this.authority.check(session,this.scope);
    demand(!this.busy,'BUSY','One write per adapter allowed.');
    demand(request&&stableId(request.operationId)&&Number.isSafeInteger(request.expectedGeneration)&&request.expectedGeneration>=0,'INVALID_OPERATION','Invalid operation request.');
    this.busy=true;let db:IDBDatabase|undefined;
    try{
      const captured={operationId:request.operationId,expectedGeneration:request.expectedGeneration,text:request.text};
      const prepared=prepareRevision(captured.text,this.scope),digest=await digestText(prepared.text),identity=await semanticHash(prepared.revision);
      db=await openDatabase();
      const before=await snapshotTransaction(db,this.scope,'readonly') as Snapshot;
      await verifySnapshot(before,this.scope);this.authority.check(session,this.scope);
      const planned=planCommit(before,this.scope,captured,prepared,digest,identity);
      if(!planned.result.replayed)await checkQuota(planned.snapshot);
      this.authority.check(session,this.scope);
      return await snapshotTransaction(db,this.scope,'readwrite',(current,store)=>{
        this.authority.check(session,this.scope);
        demand(JSON.stringify(current)===JSON.stringify(before),'STALE_GENERATION','Concurrent writer changed storage; reload before retry.');
        const next=planned;
        if(!next.result.replayed){
          store.put(next.snapshot.head,[this.scope.owner,this.scope.project,'head']);
          store.put(next.snapshot.receipts,[this.scope.owner,this.scope.project,'ledger']);
        }
        return next.result;
      }) as CommitResult;
    }catch(error){throw normalize(error);}finally{db?.close();this.busy=false;}
  }
}

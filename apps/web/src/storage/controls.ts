import {ResetFence,resetKey} from './reset-fence';
import {LocalAuthority,StorageError,demand,type Scope,type Session} from '../../../../packages/domain/src/storage.ts';
import {emptyControls,verifyControls,planControls,type ControlJournal,type ControlRequest} from '../../../../packages/domain/src/controls.ts';
import {openDatabase,normalize,checkQuota} from './adapter';
export class IndexedDbControls{
  private busy=false;
  private readonly fence=new ResetFence();
  private readonly scope:Scope;
  private readonly authority:LocalAuthority;
  constructor(scope:Scope,authority:LocalAuthority){this.scope=Object.freeze({...scope});this.authority=authority;}
  private transact(db:IDBDatabase,mode:IDBTransactionMode,session:Session,apply?:(current:unknown,store:IDBObjectStore,key:IDBValidKey)=>ControlJournal):Promise<unknown>{
    return new Promise((resolve,reject)=>{
      let tx:IDBTransaction;
      try{tx=db.transaction('workspace',mode,mode==='readwrite'?{durability:'strict'}:undefined);}catch(error){reject(normalize(error));return;}
      let result:unknown,finished=false,failure:unknown;
      const fail=(error:unknown)=>{if(!finished){finished=true;clearTimeout(timer);reject(normalize(error));}};
      const timer=setTimeout(()=>{failure=new StorageError('INTERRUPTED','Control acknowledgement timed out; retry same operation or reload history.');try{tx.abort();}catch{}fail(failure);},5000);
      tx.onerror=event=>{failure=failure??(event.target as IDBRequest).error??tx.error;};
      tx.onabort=()=>fail(failure??tx.error??new DOMException('Aborted','AbortError'));
      tx.oncomplete=()=>{if(finished)return;if(failure){fail(failure);return;}finished=true;clearTimeout(timer);resolve(result);};
      try{
        const store=tx.objectStore('workspace'),key=[this.scope.owner,this.scope.project,'controls-v1'],read=store.get(key),reset=store.get(resetKey(this.scope));let count=0;
        const ready=()=>{if(finished||++count!==2)return;try{this.authority.check(session,this.scope);this.fence.check(session,reset.result);const current=read.result===undefined?emptyControls(this.scope):read.result;result=apply?apply(current,store,key):current;}catch(error){failure=error;try{tx.abort();}catch{fail(error);}}};read.onsuccess=ready;reset.onsuccess=ready;
      }catch(error){failure=error;try{tx.abort();}catch{fail(error);}}
    });
  }
  async read(session:Session):Promise<ControlJournal>{
    this.authority.check(session,this.scope);let db:IDBDatabase|undefined;
    try{db=await openDatabase();const result=await verifyControls(await this.transact(db,'readonly',session),this.scope);this.authority.check(session,this.scope);return result;}catch(error){throw normalize(error);}finally{db?.close();}
  }
  async commit(session:Session,request:ControlRequest,revisionText:string,packText:string,proofText:string,isCurrent:()=>boolean){
    this.authority.check(session,this.scope);demand(!this.busy,'BUSY','One control writer per adapter.');
    this.busy=true;let db:IDBDatabase|undefined;
    try{
      const captured=JSON.parse(JSON.stringify(request)) as ControlRequest;
      db=await openDatabase();const before=await this.transact(db,'readonly',session);
      const planned=await planControls(before,this.scope,captured,revisionText,packText,proofText);
      this.authority.check(session,this.scope);
      if(!planned.replayed)await checkQuota(planned.journal);
      demand(isCurrent(),'INVALID_OPERATION','Draft or rule pack changed during control; retry current evidence.');
      await this.transact(db,'readwrite',session,(current,store,key)=>{
        demand(isCurrent(),'INVALID_OPERATION','Draft or rule pack changed during control.');
        demand(JSON.stringify(current)===JSON.stringify(before),'STALE_GENERATION','Concurrent control changed history; reload before retry.');
        if(!planned.replayed)store.put(planned.journal,key);
        return planned.journal;
      });
      return planned;
    }catch(error){throw normalize(error);}finally{db?.close();this.busy=false;}
  }
}

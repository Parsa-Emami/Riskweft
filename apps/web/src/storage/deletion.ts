import {LocalAuthority,StorageError,demand,type Scope,type Session} from '../../../../packages/domain/src/storage.ts';
import {deletionPhrase} from '../../../../packages/domain/src/history.ts';
import {openDatabase,normalize} from './adapter';
import {ResetFence,resetKey} from './reset-fence';
type Snapshot={keys:IDBValidKey[];values:unknown[]};
export type DeletionPreview={id:string;records:number;revisions:number;reviews:boolean;controls:boolean;archive:boolean;phrase:string};
export class ScopedDeletion{
 private pending=new WeakMap<Session,{id:string;bytes:string}>();
 constructor(private scope:Scope,private authority:LocalAuthority,private fence:ResetFence){}
 private async transaction(session:Session,apply?:(s:Snapshot,store:IDBObjectStore)=>void):Promise<Snapshot>{
  this.authority.check(session,this.scope);const db=await openDatabase();
  try{return await new Promise<Snapshot>((resolve,reject)=>{
   let tx:IDBTransaction;try{tx=db.transaction('workspace',apply?'readwrite':'readonly',apply?{durability:'strict'}:undefined);}catch(e){reject(normalize(e));return;}
   let settled=false,result:Snapshot|undefined,failure:unknown;
   const fail=(e:unknown)=>{if(!settled){settled=true;clearTimeout(timer);reject(normalize(e));}};
   const timer=setTimeout(()=>{const e=new StorageError('INTERRUPTED','Deletion acknowledgement unknown; re-enable and inspect local state before any further deletion.');try{tx.abort();}catch{}fail(e);},5000);
   tx.onerror=e=>{failure=failure??(e.target as IDBRequest).error??tx.error;};
   tx.onabort=()=>fail(failure??tx.error??new DOMException('Aborted','AbortError'));
   tx.oncomplete=()=>{if(!settled){if(failure||!result){fail(failure);return;}settled=true;clearTimeout(timer);resolve(result);}};
   try{
    const store=tx.objectStore('workspace'),range=IDBKeyRange.bound([this.scope.owner,this.scope.project],[this.scope.owner,this.scope.project,[]],true,true),keys=store.getAllKeys(range,71),values=store.getAll(range,71);let n=0;
    const ready=()=>{if(settled||++n!==2)return;try{
     this.authority.check(session,this.scope);
     const k=keys.result,v=values.result;demand(k.length===v.length&&k.length<71,'INTEGRITY_MISMATCH','Scope inventory exceeds supported deletion limit.');
     for(const key of k)demand(Array.isArray(key)&&key[0]===this.scope.owner&&key[1]===this.scope.project&&(key.length===3&&['head','ledger','triage-v1','controls-v1','reset-v1','restored-archive-v1'].includes(String(key[2]))||key.length===4&&key[2]==='revision'&&Number.isSafeInteger(key[3])&&Number(key[3])>0),'INTEGRITY_MISMATCH','Unknown scoped record; deletion refused.');
     const marker=k.findIndex(key=>indexedDB.cmp(key,resetKey(this.scope))===0);this.fence.check(session,marker<0?undefined:v[marker]);
     result={keys:k,values:v};apply?.(result,store);
    }catch(e){failure=e;try{tx.abort();}catch{fail(e);}}};keys.onsuccess=ready;values.onsuccess=ready;
   }catch(e){failure=e;try{tx.abort();}catch{fail(e);}}
  });}finally{db.close();}
 }
 async preview(session:Session):Promise<DeletionPreview>{
  this.authority.check(session,this.scope);this.pending.delete(session);const s=await this.transaction(session);this.authority.check(session,this.scope);
  const id=crypto.randomUUID(),k=s.keys.filter(x=>Array.isArray(x)&&x[2]!=='reset-v1');demand(k.length>0,'INVALID_OPERATION','No persisted project data to delete.');
  this.pending.set(session,{id,bytes:JSON.stringify(s)});
  return {id,records:k.length,revisions:k.filter(x=>Array.isArray(x)&&x[2]==='revision').length,reviews:k.some(x=>Array.isArray(x)&&x[2]==='triage-v1'),controls:k.some(x=>Array.isArray(x)&&x[2]==='controls-v1'),archive:k.some(x=>Array.isArray(x)&&x[2]==='restored-archive-v1'),phrase:deletionPhrase(this.scope)};
 }
 cancel(session:Session,id:string):void{
  this.authority.check(session,this.scope);if(this.pending.get(session)?.id===id)this.pending.delete(session);
 }
 async erase(session:Session,id:string,phrase:string):Promise<void>{
  this.authority.check(session,this.scope);const preview=this.pending.get(session);
  demand(preview&&preview.id===id&&phrase===deletionPhrase(this.scope),'INVALID_OPERATION','Preview deletion and enter the exact confirmation phrase.');
  this.pending.delete(session);
  const marker=crypto.randomUUID();
  await this.transaction(session,(current,store)=>{
   demand(JSON.stringify(current)===preview.bytes,'STALE_GENERATION','Project changed after deletion preview; preview again.');
   for(const key of current.keys)if(indexedDB.cmp(key,resetKey(this.scope))!==0)store.delete(key);
   store.put(marker,resetKey(this.scope));
  });
  this.authority.revoke(session);
 }
}

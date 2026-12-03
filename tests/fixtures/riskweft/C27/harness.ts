import {LocalAuthority,SESSION_MS,type Session,type Scope} from '../../../../packages/domain/src/storage.ts';
import {IndexedDbStorage,openDatabase} from '../../../../apps/web/src/storage/adapter.ts';
import {IndexedDbReviews} from '../../../../apps/web/src/storage/triage.ts';
import {IndexedDbControls} from '../../../../apps/web/src/storage/controls.ts';
async function inventory(){const db=await openDatabase();try{return await new Promise((resolve,reject)=>{const tx=db.transaction('workspace'),store=tx.objectStore('workspace'),k=store.getAllKeys(),v=store.getAll();tx.oncomplete=()=>resolve(JSON.stringify([k.result,v.result]));tx.onabort=()=>reject(tx.error);});}finally{db.close();}}
const resultCode=async(fn:()=>unknown)=>{try{await fn();return 'UNEXPECTED_SUCCESS';}catch(e){return typeof e==='object'&&e!==null&&'code'in e?String(e.code):String(e);}};
export async function run(scope:Scope,revision:unknown){
 let now=100;const authority=new LocalAuthority(scope,()=>now),store=new IndexedDbStorage(scope,authority),reviews=new IndexedDbReviews(scope,authority),controls=new IndexedDbControls(scope,authority),valid=authority.issue('local-demo');
 const request={operationId:'c27-seed',expectedGeneration:0,text:JSON.stringify(revision)};
 await store.commit(valid,request);await reviews.read(valid);await controls.read(valid);const before=await inventory(),preview=await store.deletion.preview(valid);
 const expired=authority.issue('local-demo'),revoked=authority.issue('local-demo');authority.revoke(revoked);now+=SESSION_MS;const current=authority.issue('local-demo');
 const wrongOwner={...scope,owner:'other-owner'},wrongProject={...scope,project:'other-project'};
 const operations=(s:Scope,t:Session)=>{
  const a=new IndexedDbStorage(s,authority),r=new IndexedDbReviews(s,authority),c=new IndexedDbControls(s,authority);
  return {archive:()=>a.archive(t),commit:()=>a.commit(t,request),review_read:()=>r.read(t),review_write:()=>r.commit(t,{} as never,'','','',()=>true),control_read:()=>c.read(t),control_write:()=>c.commit(t,{} as never,'','','',()=>true),deletion_preview:()=>a.deletion.preview(t),deletion_erase:()=>a.deletion.erase(t,preview.id,preview.phrase)};
 };
 let opens=0;const real=IDBFactory.prototype.open;
 IDBFactory.prototype.open=function(...args:Parameters<IDBFactory['open']>){opens++;return real.apply(this,args);};
 const results:Record<string,Record<string,string>>={};const provider:Record<string,string>={};
 try{
  for(const [label,s,t] of [['missing',scope,undefined],['forged',scope,{authorization:'Bearer synthetic',owner:scope.owner}],['expired',scope,expired],['revoked',scope,revoked],['wrong_owner',wrongOwner,current],['wrong_project',wrongProject,current]] as const){
   results[label]={};for(const [name,fn] of Object.entries(operations(s,t as Session)))results[label][name]=await resultCode(fn);
  }
  const privateIdentity=await resultCode(()=>authority.issue('local-private'));
  const expiredDeletion=await resultCode(()=>store.deletion.erase(valid,preview.id,preview.phrase));
  const forgedDeletion=await resultCode(()=>store.deletion.erase({header:'Bearer synthetic'},preview.id,preview.phrase));
  const fresh=await store.deletion.preview(current);store.deletion.cancel(current,fresh.id);
  const cancelled=await resultCode(()=>store.deletion.erase(current,fresh.id,fresh.phrase));
  const wrongConfirmation=await resultCode(()=>store.deletion.erase(current,fresh.id,'DELETE other-project'));
  const deniedOpens=opens-1;
  const nativeProvider=globalThis.indexedDB,descriptor=Object.getOwnPropertyDescriptor(globalThis,'indexedDB');
  Object.defineProperty(globalThis,'indexedDB',{configurable:true,value:undefined});
  try{for(const [name,fn] of Object.entries(operations(scope,current)))if(name!=='deletion_erase')provider[name]=await resultCode(fn);}finally{if(descriptor)Object.defineProperty(globalThis,'indexedDB',descriptor);else{Reflect.deleteProperty(globalThis,'indexedDB');if(globalThis.indexedDB!==nativeProvider)Object.defineProperty(globalThis,'indexedDB',{configurable:true,value:nativeProvider});}}
  if(globalThis.indexedDB!==nativeProvider)throw Error('Native IndexedDB restoration failed');
  return {results,privateIdentity,expiredDeletion,forgedDeletion,cancelled,wrongConfirmation,deniedOpens,provider,unchanged:before===await inventory()};
 }finally{IDBFactory.prototype.open=real;}
}

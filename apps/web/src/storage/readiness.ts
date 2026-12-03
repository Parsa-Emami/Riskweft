import {LocalAuthority,StorageError} from '../../../../packages/domain/src/storage.ts';
import {IndexedDbStorage,checkQuota} from './adapter';
const scope={owner:'local-demo',project:'project-c03'};
export type StorageProbe={storage:string;quota:string};
// Explicit, fresh, short-lived local-demo read capability. Never restore, commit or mutate records.
// Opening a new browser profile may initialize the existing v1 empty object store.
export async function probeStorage():Promise<StorageProbe>{
 const authority=new LocalAuthority(scope),adapter=new IndexedDbStorage(scope,authority),session=authority.issue('local-demo');
 let storage='STORAGE_UNAVAILABLE',quota='STORAGE_UNCHECKED';
 try{
  const archive=await adapter.archive(session);storage=archive.head?'STORAGE_READ_VERIFIED':'STORAGE_EMPTY_VERIFIED';
  try{await checkQuota({});quota='PROVIDER_READY';}catch(e){quota=e instanceof StorageError?e.code:'STORAGE_UNAVAILABLE';}
 }catch(e){storage=e instanceof StorageError?e.code:'STORAGE_UNAVAILABLE';}
 finally{authority.revoke(session);}
 return {storage,quota};
}

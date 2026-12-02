import {demand,type Scope} from '../../../../packages/domain/src/storage.ts';
import type {RevisionRecord} from '../../../../packages/domain/src/revisions.ts';
export const revisionKey=(scope:Scope,generation:number):IDBValidKey=>[scope.owner,scope.project,'revision',generation];
export const revisionRange=(scope:Scope)=>IDBKeyRange.bound([scope.owner,scope.project,'revision'],[scope.owner,scope.project,'revision',[]],true,true);
export function validateRevisionKeys(scope:Scope,keys:IDBValidKey[],rows:RevisionRecord[]){
  demand(keys.length===rows.length,'INTEGRITY_MISMATCH','Revision key inventory mismatch.');
  for(let i=0;i<keys.length;i++)demand(!!rows[i]&&Number.isSafeInteger(rows[i].generation)&&rows[i].generation>0&&indexedDB.cmp(keys[i],revisionKey(scope,rows[i].generation))===0,'INTEGRITY_MISMATCH','Invalid revision storage key.');
}
export function appendRevisions(store:IDBObjectStore,scope:Scope,rows:RevisionRecord[]){
  for(const row of rows)store.add(row,revisionKey(scope,row.generation));
}

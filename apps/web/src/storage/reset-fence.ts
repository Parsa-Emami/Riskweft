import {demand,type Scope,type Session} from '../../../../packages/domain/src/storage.ts';
export const resetKey=(scope:Scope):IDBValidKey=>[scope.owner,scope.project,'reset-v1'];
// Compatible extra record in the existing object store; no IndexedDB schema/version change.
export class ResetFence {
 private readonly grants=new WeakMap<Session,string|null>();
 check(session:Session,value:unknown){
  demand(value===undefined||typeof value==='string'&&/^[a-f0-9-]{36}$/.test(value),'INTEGRITY_MISMATCH','Invalid local reset marker.');
  const marker=value===undefined?null:value as string;
  if(!this.grants.has(session)){this.grants.set(session,marker);return;}
  demand(this.grants.get(session)===marker,'STALE_GENERATION','Local project was deleted or reset; re-enable the local session.');
 }
}

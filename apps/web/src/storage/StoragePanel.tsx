import {History} from '../pages/History';
import {prepareRestore} from '../../../../packages/domain/src/history.ts';
import {useEffect,useRef,useState} from 'react';
import {LocalAuthority,StorageError,type Session} from '../../../../packages/domain/src/storage.ts';
import type {RevisionRecord} from '../../../../packages/domain/src/revisions.ts';
import {semanticHash} from '../../../../packages/domain/src/canonical.ts';
import {IndexedDbStorage} from './adapter';
import {RevisionDiffPanel} from './RevisionDiffPanel';
import {RevisionMergePanel} from './RevisionMergePanel';
const scope={owner:'local-demo',project:'project-c03'};
export function StoragePanel({input,restore,epoch}:{input:string;restore:(text:string)=>void;epoch:()=>number}){
  const [authority]=useState(()=>new LocalAuthority(scope));
  const [adapter]=useState(()=>new IndexedDbStorage(scope,authority));
  const restoreEpoch=useRef(0);
  const token=useRef<Session|null>(null),running=useRef(false),operation=useRef<{id:string;generation:number;text:string;parent:string|null}|null>(null);
  const [revisions,setRevisions]=useState<RevisionRecord[]>([]),[unavailable,setUnavailable]=useState(0),[parent,setParent]=useState<string|null>(null),[selected,setSelected]=useState('');
  const [acceptedHash,setAcceptedHash]=useState<string|null>(null);
  const [enabled,setEnabled]=useState(false),[busy,setBusy]=useState(false),[generation,setGeneration]=useState(0),[message,setMessage]=useState('Local demo session not enabled.');
  useEffect(()=>()=>{if(token.current)authority.revoke(token.current);token.current=null;},[]);
  const run=async(action:()=>Promise<void>)=>{
    if(running.current)return;
    running.current=true;restoreEpoch.current=epoch();setBusy(true);
    try{await action();}catch(error){setMessage(error instanceof StorageError?error.code+': '+error.message:'STORAGE_UNAVAILABLE: Local storage failed.');}finally{running.current=false;setBusy(false);}
  };
  const restoreCurrent=(text:string)=>{if(epoch()!==restoreEpoch.current)return false;restore(text);return true;};
  const load=async(session:Session,show:boolean)=>{
    const archive=await adapter.archive(session),head=archive.head;setRevisions(archive.revisions);setUnavailable(archive.unavailableGenerations);setParent(head?.revisionId??null);setSelected('');setAcceptedHash(head?(head.semanticHash??await semanticHash(JSON.parse(head.text))).digest:null);setGeneration(head?.generation??0);
    const restored=!show||!head||restoreCurrent(head.text);
    setMessage(head?'Recovered '+head.revisionId+' · generation '+head.generation+(restored?'':' · newer draft retained'):'No accepted revision.');
  };
  const enable=()=>void run(async()=>{
    if(token.current)authority.revoke(token.current);
    setEnabled(false);const session=authority.issue('local-demo');token.current=session;operation.current=null;
    await load(session,true);setEnabled(true);
  });
  const save=()=>void run(async()=>{
    if(!token.current)throw new StorageError('IDENTITY_REQUIRED','Enable local demo storage.');
    const prior=operation.current;
    const pending=prior&&prior.text===input&&prior.generation===generation?prior:{id:crypto.randomUUID(),generation,text:input,parent};
    operation.current=pending;
    const result=await adapter.commit(token.current,{operationId:pending.id,expectedGeneration:pending.generation,expectedParentRevisionId:pending.parent,text:pending.text});
    if(result.replayed){
      const archive=await adapter.archive(token.current),head=archive.head;setRevisions(archive.revisions);setUnavailable(archive.unavailableGenerations);setParent(head?.revisionId??null);setSelected('');
      setAcceptedHash(head?(head.semanticHash??await semanticHash(JSON.parse(head.text))).digest:null);
      setGeneration(head?.generation??0);const restored=!head||restoreCurrent(head.text);
      setMessage('Replayed receipt '+result.receipt.revisionId+' · receipt generation '+result.receipt.generation+' · accepted generation '+(head?.generation??0)+(restored?'':' · newer draft retained'));
    }else{
      const archive=await adapter.archive(token.current);setRevisions(archive.revisions);setUnavailable(archive.unavailableGenerations);setParent(archive.head?.revisionId??null);setSelected('');
      if(archive.head?.generation!==result.receipt.generation){const restored=!archive.head||restoreCurrent(archive.head.text);setGeneration(archive.head?.generation??0);setAcceptedHash(archive.head?.semanticHash?.digest??null);setMessage('Committed '+result.receipt.revisionId+'; recovered newer accepted head.'+(restored?'':' Newer draft retained.'));operation.current=null;return;}
      setAcceptedHash(result.receipt.semanticHash?.digest??null);setGeneration(result.receipt.generation);setMessage('Committed '+result.receipt.revisionId+' · generation '+result.receipt.generation);
    }
    operation.current=null;
  });
  const previewDeletion=async()=>{if(running.current||!token.current)throw new StorageError('IDENTITY_REQUIRED','Enable local demo storage.');running.current=true;setBusy(true);try{const p=await adapter.deletion.preview(token.current);setMessage('Deletion preview ready; no persisted data changed.');return p;}catch(e){setMessage(e instanceof StorageError?e.code+': '+e.message:'STORAGE_UNAVAILABLE: Deletion preview failed.');throw e;}finally{running.current=false;setBusy(false);}};
  const cancelDeletion=(id:string)=>{if(!token.current)return;try{adapter.deletion.cancel(token.current,id);setMessage('Deletion preview cancelled; saved data unchanged.');}catch(e){setMessage(e instanceof StorageError?e.code+': '+e.message:'STORAGE_UNAVAILABLE: Cancellation failed.');}};
  const erase=(id:string,phrase:string)=>void run(async()=>{if(!token.current)throw new StorageError('IDENTITY_REQUIRED','Enable local demo storage.');await adapter.deletion.erase(token.current,id,phrase);token.current=null;operation.current=null;setEnabled(false);setRevisions([]);setUnavailable(0);setParent(null);setSelected('');setAcceptedHash(null);setGeneration(0);setMessage('Saved project data deleted. Current in-memory draft retained; reload or re-enable local sessions before further writes.');});
  const stageRestore=(source:string,target:string)=>void run(async()=>{if(!token.current)throw new StorageError('IDENTITY_REQUIRED','Enable local demo storage.');const text=await prepareRestore(await adapter.archive(token.current),scope,source,target,generation);if(!restoreCurrent(text)){setMessage('DRAFT_CHANGED: Newer draft retained; restore not staged.');return;}operation.current=null;setMessage('Restored revision staged under '+target+'. Accepted history unchanged until explicit commit.');});
  return <section aria-label="Local storage" className="preview">
    <h3>Recoverable local storage</h3>
    <p>Explicit local demo scope: project-c03. Saves append immutable revisions and update the accepted head only after an atomic transaction. Layout is not persisted. This is not private or multi-user authentication.</p>
    <p role="status" aria-live="polite" data-testid="storage-status">{message}</p>
    <p>Accepted generation: <output data-testid="storage-generation">{generation}</output></p>
    {acceptedHash&&<p className="muted">Accepted semantic hash: <code data-testid="accepted-semantic-hash">{acceptedHash}</code></p>}
    {enabled&&<div><p data-testid="revision-history-summary">Retained revisions: {revisions.length} · unavailable legacy revisions: {unavailable}</p><label>Retained revision <select aria-label="Retained revision" value={selected} onChange={e=>setSelected(e.target.value)}><option value="">Select revision</option>{revisions.map(row=><option key={row.revisionId} value={row.revisionId}>{row.generation} · {row.revisionId}</option>)}</select></label> <button type="button" disabled={busy||!selected} onClick={()=>void run(async()=>{if(!token.current)throw new StorageError('IDENTITY_REQUIRED','Enable local demo storage.');const archive=await adapter.archive(token.current);const row=archive.revisions.find(r=>r.revisionId===selected);if(!row)throw new StorageError('INTEGRITY_MISMATCH','Selected retained revision unavailable; recover accepted head.');if(!restoreCurrent(row.text)){setMessage('DRAFT_CHANGED: Newer draft retained; accepted head unchanged.');return;}setMessage('Loaded retained revision '+row.revisionId+' as draft; accepted head unchanged. Use a new revision ID to commit.');})}>Load retained revision as draft</button></div>}
    {enabled&&<RevisionDiffPanel revisions={revisions} busy={busy} readArchive={async()=>{if(!token.current)throw new StorageError('IDENTITY_REQUIRED','Enable local demo storage.');return adapter.archive(token.current);}}/>}
    {enabled&&<RevisionMergePanel revisions={revisions} input={input} generation={generation} busy={busy} epoch={epoch} readArchive={async()=>{if(!token.current)throw new StorageError('IDENTITY_REQUIRED','Enable local demo storage.');return adapter.archive(token.current);}} stage={(text,expected)=>{if(!token.current||epoch()!==expected||running.current)return false;restore(text);return true;}}/>}
    {enabled&&<History revisions={revisions} generation={generation} busy={busy} stage={stageRestore} preview={previewDeletion} cancel={cancelDeletion} erase={erase}/>}
    <div className="filters">
      <button type="button" disabled={busy} onClick={enable}>Enable local demo storage</button>
      <button type="button" disabled={busy||!enabled} onClick={save}>Commit revision locally</button>
      <button type="button" disabled={busy||!enabled} onClick={()=>void run(async()=>{if(token.current){await load(token.current,true);operation.current=null;}})}>Recover accepted revision</button>
      <button type="button" disabled={busy||!enabled} onClick={()=>{if(token.current)authority.revoke(token.current);token.current=null;operation.current=null;setEnabled(false);setMessage('Local session revoked.');}}>Revoke local session</button>
    </div>
  </section>;
}

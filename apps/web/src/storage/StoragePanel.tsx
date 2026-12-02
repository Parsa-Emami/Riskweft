import {useEffect,useRef,useState} from 'react';
import {LocalAuthority,StorageError,type Session} from '../../../../packages/domain/src/storage.ts';
import {semanticHash} from '../../../../packages/domain/src/canonical.ts';
import {IndexedDbStorage} from './adapter';
const scope={owner:'local-demo',project:'project-c03'};
export function StoragePanel({input,restore}:{input:string;restore:(text:string)=>void}){
  const [authority]=useState(()=>new LocalAuthority(scope));
  const [adapter]=useState(()=>new IndexedDbStorage(scope,authority));
  const token=useRef<Session|null>(null),running=useRef(false),operation=useRef<{id:string;generation:number;text:string}|null>(null);
  const [acceptedHash,setAcceptedHash]=useState<string|null>(null);
  const [enabled,setEnabled]=useState(false),[busy,setBusy]=useState(false),[generation,setGeneration]=useState(0),[message,setMessage]=useState('Local demo session not enabled.');
  useEffect(()=>()=>{if(token.current)authority.revoke(token.current);token.current=null;},[]);
  const run=async(action:()=>Promise<void>)=>{
    if(running.current)return;
    running.current=true;setBusy(true);
    try{await action();}catch(error){setMessage(error instanceof StorageError?error.code+': '+error.message:'STORAGE_UNAVAILABLE: Local storage failed.');}finally{running.current=false;setBusy(false);}
  };
  const load=async(session:Session,show:boolean)=>{
    const head=await adapter.read(session);setAcceptedHash(head?(head.semanticHash??await semanticHash(JSON.parse(head.text))).digest:null);setGeneration(head?.generation??0);
    if(show&&head)restore(head.text);
    setMessage(head?'Recovered '+head.revisionId+' · generation '+head.generation:'No accepted revision.');
  };
  const enable=()=>void run(async()=>{
    if(token.current)authority.revoke(token.current);
    setEnabled(false);const session=authority.issue('local-demo');token.current=session;operation.current=null;
    await load(session,true);setEnabled(true);
  });
  const save=()=>void run(async()=>{
    if(!token.current)throw new StorageError('IDENTITY_REQUIRED','Enable local demo storage.');
    const prior=operation.current;
    const pending=prior&&prior.text===input&&prior.generation===generation?prior:{id:crypto.randomUUID(),generation,text:input};
    operation.current=pending;
    const result=await adapter.commit(token.current,{operationId:pending.id,expectedGeneration:pending.generation,text:pending.text});
    if(result.replayed){
      const head=await adapter.read(token.current);
      setAcceptedHash(head?(head.semanticHash??await semanticHash(JSON.parse(head.text))).digest:null);
      setGeneration(head?.generation??0);if(head)restore(head.text);
      setMessage('Replayed receipt '+result.receipt.revisionId+' · receipt generation '+result.receipt.generation+' · accepted generation '+(head?.generation??0));
    }else{
      setAcceptedHash(result.receipt.semanticHash?.digest??null);setGeneration(result.receipt.generation);setMessage('Committed '+result.receipt.revisionId+' · generation '+result.receipt.generation);
    }
    operation.current=null;
  });
  return <section aria-label="Local storage" className="preview">
    <h3>Recoverable local storage</h3>
    <p>Explicit local demo scope: project-c03. Saves replace the accepted head only after an atomic transaction. Layout is not persisted. This is not private or multi-user authentication.</p>
    <p role="status" aria-live="polite" data-testid="storage-status">{message}</p>
    <p>Accepted generation: <output data-testid="storage-generation">{generation}</output></p>
    {acceptedHash&&<p className="muted">Accepted semantic hash: <code data-testid="accepted-semantic-hash">{acceptedHash}</code></p>}
    <div className="filters">
      <button type="button" disabled={busy} onClick={enable}>Enable local demo storage</button>
      <button type="button" disabled={busy||!enabled} onClick={save}>Commit revision locally</button>
      <button type="button" disabled={busy||!enabled} onClick={()=>void run(async()=>{if(token.current){await load(token.current,true);operation.current=null;}})}>Recover accepted revision</button>
      <button type="button" disabled={busy||!enabled} onClick={()=>{if(token.current)authority.revoke(token.current);token.current=null;operation.current=null;setEnabled(false);setMessage('Local session revoked.');}}>Revoke local session</button>
    </div>
  </section>;
}

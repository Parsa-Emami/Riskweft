import {useRef,useState,useEffect} from 'react';
import {exportProjectArchive,importProjectArchive,MAX_ARCHIVE_BYTES,type ProjectArchive} from '../../../../packages/domain/src/project-archive.ts';
import {exportBundle} from '../../../../packages/domain/src/export.ts';
import {LocalAuthority,StorageError,demand} from '../../../../packages/domain/src/storage.ts';
import type {Journal} from '../../../../packages/domain/src/triage.ts';
import type {ThreatResult} from '../../../../packages/domain/src/threats.ts';
import {IndexedDbStorage} from '../storage/adapter';
const scope={owner:'local-demo',project:'project-c03'};
type Props={input:string;packText:string|null;proof:Extract<ThreatResult,{ok:true}>|null;enabled:boolean;epoch:()=>number;readReviews:()=>Promise<Journal>};
export function ProjectArchivePanel(props:Props){
 const [file,setFile]=useState<File|null>(null),[expected,setExpected]=useState(''),[result,setResult]=useState<ProjectArchive|null>(null),[busy,setBusy]=useState(false),[confirmation,setConfirmation]=useState(''),[message,setMessage]=useState('Export a verified accepted head with its retained history and report.');
 const latest=useRef(props),running=useRef(false),mounted=useRef(true);latest.current=props;
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
 async function run(action:()=>Promise<void>){
  if(running.current)return;running.current=true;setBusy(true);
  try{await action();}catch(e){if(mounted.current)setMessage(e instanceof StorageError?e.code+': '+e.message:'ARCHIVE_FAILED: No partial archive produced.');}
  finally{running.current=false;if(mounted.current)setBusy(false);}
 }
 const exportFile=()=>void run(async()=>{
  const p=latest.current;if(!p.enabled||!p.packText||!p.proof)return;
  const epoch=p.epoch(),authority=new LocalAuthority(scope),session=authority.issue('local-demo'),storage=new IndexedDbStorage(scope,authority);
  try{
   const first=await storage.verifiedSnapshot(session),reviews=await p.readReviews();
   const report=await exportBundle(p.input,p.packText,JSON.stringify(p.proof),reviews,scope);demand(report.ok,'INVALID_OPERATION','Current report is not exportable.');
   const out=await exportProjectArchive(first,report.text,scope);
   const last=await storage.verifiedSnapshot(session),lastReviews=await p.readReviews();
   demand(JSON.stringify(first)===JSON.stringify(last)&&JSON.stringify(reviews)===JSON.stringify(lastReviews)&&p.epoch()===epoch&&latest.current.proof===p.proof&&latest.current.packText===p.packText&&latest.current.enabled,'STALE_GENERATION','History, review or draft changed during export.');
   if(!mounted.current)return;
   const url=URL.createObjectURL(new Blob([out.text],{type:'application/json'})),a=document.createElement('a');a.href=url;a.download='riskweft-project-archive.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
   setMessage('Unsigned project archive exported. SHA-256: '+out.digest);
  }finally{authority.revoke(session);}
 });
 const inspect=()=>void run(async()=>{
  setResult(null);setConfirmation('');if(!file)return;demand(file.size<=MAX_ARCHIVE_BYTES,'CAPACITY_EXCEEDED','Archive exceeds byte budget.');
  let text:string;try{text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(await file.arrayBuffer());}catch{throw new StorageError('INTEGRITY_MISMATCH','Invalid UTF-8.');}
  const archive=await importProjectArchive(text,scope,expected.trim()||undefined);
  if(mounted.current){setResult(archive);setMessage('Verified unsigned archive; detached inspection only.');}
 });
 const restore=()=>void run(async()=>{
  if(!result||!file||confirmation!=='RESTORE '+scope.project)return;
  demand(file.size<=MAX_ARCHIVE_BYTES,'CAPACITY_EXCEEDED','Archive exceeds byte budget.');
  const text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(await file.arrayBuffer());
  const checked=await importProjectArchive(text,scope,result.digest);
  const authority=new LocalAuthority(scope),session=authority.issue('local-demo'),storage=new IndexedDbStorage(scope,authority);
  try{
    const receipt=await storage.restoreEmptyHistory(session,text,checked.digest);
    if(mounted.current){setConfirmation('');setMessage('Restored '+receipt.receipt.generation+' revisions. Re-enable local storage to recover the accepted head. Review declarations are saved separately as untrusted archive data.');}
  }finally{authority.revoke(session);}
 });
 const loadSaved=()=>void run(async()=>{
  setResult(null);setFile(null);setExpected('');setConfirmation('');
  const authority=new LocalAuthority(scope),session=authority.issue('local-demo'),storage=new IndexedDbStorage(scope,authority);
  try{const archive=await storage.readRestoredArchive(session);if(mounted.current){setResult(archive);setMessage('Saved archive verified; review declarations remain untrusted and detached.');}}
  finally{authority.revoke(session);}
 });
 return <section aria-label="Portable project archive" className="preview revision-diff"><h3>Portable project archive</h3><p>Complete retained immutable revisions, adjacent semantic comparisons, evaluated model, rules and review declarations. Unsigned and untrusted: inspection never imports authority or overwrites storage. Explicit restoration requires an empty project, generates fresh local operation receipts and saves the original unsigned archive separately.</p>
 <div className="filters"><button type="button" disabled={busy||!props.enabled||!props.proof||!props.packText} onClick={exportFile}>Export project archive</button><label>Project archive file<input type="file" accept=".json,application/json" disabled={busy} onChange={e=>{setFile(e.target.files?.[0]??null);setResult(null);}}/></label><label>Expected archive SHA-256 (optional)<input maxLength={64} disabled={busy} value={expected} onChange={e=>{setExpected(e.target.value);setResult(null);}}/></label><button type="button" disabled={busy||!file} onClick={inspect}>Inspect project archive</button><button type="button" disabled={busy} onClick={loadSaved}>Load saved project archive</button></div><p role="status" data-testid="project-archive-status">{message}</p>
 {result&&<div data-testid="project-archive-result"><p data-testid="project-archive-counts">{result.snapshot.history.length} retained revisions · {result.diffs.length} semantic comparisons · {result.report.reviews.decisions.length} retained review decisions</p><p>Archive digest <code data-testid="project-archive-digest">{result.digest}</code></p><p>Head semantic hash <code data-testid="project-archive-head">{result.report.semanticHash.digest}</code></p><ol>{result.snapshot.history.map(r=><li key={r.revisionId}>{r.generation} · {r.revisionId} · <code>{r.semanticHash.digest}</code></li>)}</ol>
 {result.diffs.map(d=><details key={d.digest.digest}><summary>{d.from.revisionId} → {d.to.revisionId}</summary><p>Diff digest <code data-testid="project-archive-diff">{d.digest.digest}</code></p><ul>{d.changes.map(c=><li key={c.entity+':'+c.id}>{c.entity} · {c.id} · {c.kind}<ul>{c.fields.map(f=><li key={f.field}>{f.field}: {f.before.state==='absent'?'Not declared':String(f.before.value)} → {f.after.state==='absent'?'Not declared':String(f.after.value)}</li>)}</ul></li>)}</ul></details>)}
 <div className="filters"><label>Restore confirmation<input value={confirmation} disabled={busy} onChange={e=>setConfirmation(e.target.value)} placeholder={'RESTORE '+scope.project}/></label><button type="button" disabled={busy||!file||confirmation!=='RESTORE '+scope.project} onClick={restore}>Restore archive into empty local history</button></div><p>Review decisions remain detached declarations, not imported local authority. The original archive is persisted separately during restore; no imported decisions become local authority.</p><details><summary>Retained review declarations</summary>{result.report.reviews.decisions.map(d=><p key={d.id}>{d.request.binding.revisionId} · {d.request.state} · {d.request.rationale}</p>)}</details></div>}</section>;
}

import {recoverPortableDraft} from '../../../../packages/domain/src/portable.ts';
import {Report} from './Report';
import {ProjectArchivePanel} from './ProjectArchivePanel';
import {useEffect,useRef,useState} from 'react';
import {exportBundle,importBundle,importedReviewRows,MAX_BUNDLE_BYTES,type ImportedBundle} from '../../../../packages/domain/src/export.ts';
import type {Journal} from '../../../../packages/domain/src/triage.ts';
import type {ThreatResult} from '../../../../packages/domain/src/threats.ts';
import {StorageError} from '../../../../packages/domain/src/storage.ts';
const scope={owner:'local-demo',project:'project-c03'};
type Props={input:string;packText:string|null;proof:Extract<ThreatResult,{ok:true}>|null;epoch:()=>number;enabled:boolean;readReviews:()=>Promise<Journal>};
export function BundlePanel({input,packText,proof,epoch,enabled,readReviews}:Props){
 const [busy,setBusy]=useState(false),[message,setMessage]=useState('Evaluate a model and enable local reviews to export.'),[bundle,setBundle]=useState<ImportedBundle|null>(null),[portable,setPortable]=useState<{text:string;digest:string}|null>(null),[file,setFile]=useState<File|null>(null),[expected,setExpected]=useState(''),[page,setPage]=useState(0),[target,setTarget]=useState('');
 const running=useRef(false),mounted=useRef(true),latest=useRef({input,packText,proof,enabled});latest.current={input,packText,proof,enabled};
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
 const run=async(action:()=>Promise<void>)=>{if(running.current)return;running.current=true;setBusy(true);try{await action();}catch(e){if(mounted.current)setMessage(e instanceof StorageError?e.code+': '+e.message:'BUNDLE_FAILED: Portable report unavailable.');}finally{running.current=false;if(mounted.current)setBusy(false);}};
 const download=()=>void run(async()=>{
  if(!enabled||!proof||!packText)return;const start=epoch(),snap=latest.current;
  const reviews=await readReviews(),r=await exportBundle(input,packText,JSON.stringify(proof),reviews,scope);
  if(!mounted.current)return;if(!latest.current.enabled||epoch()!==start||latest.current.input!==snap.input||latest.current.packText!==snap.packText||latest.current.proof!==snap.proof){setMessage('DRAFT_CHANGED: Evaluate again before export.');return;}
  if(!r.ok){setMessage(r.code+': '+r.message);return;}
  const url=URL.createObjectURL(new Blob([r.text],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='riskweft-report.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);setMessage('Unsigned report exported. SHA-256: '+r.digest);
 });
 const inspect=()=>void run(async()=>{
  setBundle(null);setPortable(null);setPage(0);if(!file)return;
  if(file.size>MAX_BUNDLE_BYTES){setMessage('BUNDLE_TOO_LARGE: Report exceeds byte budget.');return;}
  let text:string;try{text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(await file.arrayBuffer());}catch{setMessage('INVALID_BUNDLE: Invalid UTF-8.');return;}
  const r=await importBundle(text,scope,expected.trim()||undefined);if(!mounted.current)return;
  if(!r.ok){setMessage(r.code+': '+r.message);return;}setBundle(r.bundle);setPortable({text,digest:r.bundle.digest});setMessage('Report integrity checked; unsigned and untrusted. Imported for detached inspection only.');
 });
 const recover=()=>void run(async()=>{
  if(!portable||!bundle)return;
  const captured=portable,r=await recoverPortableDraft(captured.text,scope,target.trim(),captured.digest);
  if(!mounted.current)return;
  if(!r.ok){setMessage(r.code+': '+r.message);return;}
  const url=URL.createObjectURL(new Blob([r.text],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='riskweft-recovered-model.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);setMessage('Recovered model downloaded as an unsigned draft. Import it explicitly; accepted history and review authority unchanged.');
 });
 const rows=bundle?importedReviewRows(bundle):[];
 return <section aria-label="Portable report bundle" className="preview revision-diff"><h3>Portable model and report</h3><p>Unsigned integrity bundle, not a signature or deployment attestation. The displayed SHA-256 fingerprints the canonical payload (algorithm tag plus payload), not the whole downloaded file. Export includes the evaluated semantic model, rule pack, reproduced threats and local review history. Import is read-only and cannot replace the accepted model, draft or local journal.</p><div className="filters"><button type="button" disabled={busy||!enabled||!proof||!packText} onClick={download}>Export portable report</button><label>Report file<input type="file" accept=".json,application/json" disabled={busy} onChange={e=>{setFile(e.target.files?.[0]??null);setBundle(null);setPortable(null);setPage(0);}}/></label><label>Expected report SHA-256 (optional)<input maxLength={64} disabled={busy} value={expected} onChange={e=>{setExpected(e.target.value);setBundle(null);setPortable(null);}}/></label><button type="button" disabled={busy||!file} onClick={inspect}>Inspect portable report</button></div><p role="status" data-testid="bundle-status">{message}</p>
 {bundle&&<div data-testid="bundle-result"><p>Schema {bundle.schemaVersion} · {bundle.authenticity}</p><p>Revision {bundle.proof.report.revision_id}</p><p>Semantic digest <code data-testid="bundle-semantic-digest">{bundle.semanticHash.digest}</code></p><p>Report digest <code>{bundle.digest}</code></p><p data-testid="bundle-counts">{bundle.proof.provenance.threats.length} threats · {bundle.reviews.decisions.length} retained review decisions</p><p>Historical decisions are local declarations; only current threats are reproduced. No imported authority. A matching fingerprint alone does not establish signer trust or freshness.</p><p>To recover the architecture, download a new-ID model draft and use the separate model importer. Review history remains detached and does not become local authority.</p><div className="filters"><label>Recovered draft revision ID<input value={target} maxLength={64} disabled={busy} onChange={e=>setTarget(e.target.value)}/></label><button type="button" disabled={busy||!target.trim()} onClick={recover}>Download recovered model draft</button></div><div className="filters"><button disabled={page===0} onClick={()=>setPage(p=>p-1)}>Previous bundle threats</button><button disabled={(page+1)*20>=rows.length} onClick={()=>setPage(p=>p+1)}>Next bundle threats</button></div>{rows.slice(page*20,(page+1)*20).map(row=><details key={row.binding.threatId}><summary>{row.binding.title} · {row.presence} · {row.state}</summary>{row.threat&&<p>{row.threat.explanation}</p>}{row.history.map(d=><p key={d.id}>{d.request.state} · {d.request.rationale} · {d.request.binding.revisionId}</p>)}</details>)}</div>}
 <ProjectArchivePanel input={input} packText={packText} proof={proof} epoch={epoch} enabled={enabled} readReviews={readReviews}/>
 <Report input={input} packText={packText} proof={proof} epoch={epoch} enabled={enabled} readReviews={readReviews} portable={portable}/>
 </section>;
}

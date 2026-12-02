import {BundlePanel} from './BundlePanel';
import {useEffect,useRef,useState} from 'react';
import {LocalAuthority,StorageError,type Session} from '../../../../packages/domain/src/storage.ts';
import {emptyJournal,reviewRows,canTransition,REVIEW_STATES,type ReviewRequest,type ReviewState,type ReviewRow} from '../../../../packages/domain/src/triage.ts';
import type {ThreatResult} from '../../../../packages/domain/src/threats.ts';
import {IndexedDbReviews} from '../storage/triage';
import {ControlsPanel} from './ControlsPanel';
import {ThreatInspector} from '../engine/ThreatInspector';
const scope={owner:'local-demo',project:'project-c03'};
type Proof=Extract<ThreatResult,{ok:true}>;
type Props={proof:Proof|null;input:string;packText:string|null;epoch:()=>number;selectFlow:(id:string)=>void};
export function Threats({proof,input,packText,epoch,selectFlow}:Props){
  const [authority]=useState(()=>new LocalAuthority(scope)),[adapter]=useState(()=>new IndexedDbReviews(scope,authority));
  const [journal,setJournal]=useState(()=>emptyJournal(scope)),[enabled,setEnabled]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState('Enable local demo reviews to load decisions.');
  const [search,setSearch]=useState(''),[severity,setSeverity]=useState('all'),[filter,setFilter]=useState('all'),[selected,setSelected]=useState(''),[rationale,setRationale]=useState(''),[next,setNext]=useState<ReviewState>('accepted'),[page,setPage]=useState(0);
  const session=useRef<Session|null>(null),running=useRef(false),pending=useRef<ReviewRequest|null>(null),current=useRef({proof,input,packText});
  current.current={proof,input,packText};
  useEffect(()=>()=>{if(session.current)authority.revoke(session.current);session.current=null;},[]);
  const rows=reviewRows(journal,proof?.report.project_id===scope.project?proof.provenance:null);
  const matched=rows.filter(row=>(severity==='all'||row.binding.severity===severity)&&(filter==='all'||row.state===filter||row.presence===filter)&&[row.binding.title,row.binding.flowId,row.binding.ruleId,row.binding.threatId].some(s=>s.toLowerCase().includes(search.toLowerCase())));
  const actualPage=Math.min(page,Math.max(0,Math.ceil(matched.length/20)-1)),row=rows.find(r=>r.binding.threatId===selected);
  const allowed=row?.threat?REVIEW_STATES.filter(s=>canTransition(row.history.at(-1),row.binding,s)):[];
  const chosen=allowed.includes(next)?next:allowed[0];
  const run=async(action:()=>Promise<void>)=>{if(running.current)return;running.current=true;setBusy(true);try{await action();}catch(error){if(error instanceof StorageError&&error.code==='STALE_GENERATION')pending.current=null;if(error instanceof StorageError&&error.code==='INTEGRITY_MISMATCH'){setEnabled(false);setJournal(emptyJournal(scope));}setMessage(error instanceof StorageError?error.code+': '+error.message:'STORAGE_UNAVAILABLE: Review storage failed.');}finally{running.current=false;setBusy(false);}};
  const enable=()=>void run(async()=>{if(session.current)authority.revoke(session.current);setEnabled(false);session.current=authority.issue('local-demo');setJournal(await adapter.read(session.current));setEnabled(true);setMessage('Review history loaded.');});
  const refresh=()=>void run(async()=>{if(!session.current)return;setJournal(await adapter.read(session.current));setMessage('Review history loaded.');});
  const save=()=>void run(async()=>{
    if(!session.current||!proof||!row?.threat||!chosen||packText===null)return;
    const capturedEpoch=epoch(),capturedProof=proof,capturedPack=packText,prior=pending.current;
    const fields={binding:row.binding,state:chosen,rationale:rationale.trim()};
    const request=prior&&JSON.stringify({binding:prior.binding,state:prior.state,rationale:prior.rationale})===JSON.stringify(fields)?prior:{operationId:crypto.randomUUID(),expectedSequence:journal.sequence,...fields};
    pending.current=request;
    const result=await adapter.commit(session.current,request,input,packText,JSON.stringify(proof),()=>epoch()===capturedEpoch&&current.current.proof===capturedProof&&current.current.packText===capturedPack);
    setJournal(await adapter.read(session.current));pending.current=null;setRationale('');setMessage(result.replayed?'Replayed decision receipt.':'Review decision recorded.');
  });
  const choose=(r:ReviewRow)=>{if(running.current)return;setSelected(r.binding.threatId);setRationale('');setNext('accepted');pending.current=null;};
  return <section aria-label="Threat management" className="preview triage-panel">
    <h3>Threat review lifecycle</h3><p>Local demo reviewer only. Decisions are bound to evaluated draft evidence, not proof of deployed security. Reopen a reviewed threat explicitly before changing its state. Historical decisions are retained even when a threat no longer matches.</p>
    <div className="filters"><button type="button" disabled={busy} onClick={enable}>Enable local demo reviews</button><button type="button" disabled={busy||!enabled} onClick={refresh}>Reload review history</button></div>
    <p role="status" aria-label="Threat review status" data-testid="triage-status">{message}</p>
    <p>Review sequence: <output data-testid="review-sequence">{journal.sequence}</output></p>
    {enabled&&<><div className="filters"><label>Search threats <input value={search} onChange={e=>{setSearch(e.target.value);setPage(0);}}/></label><label>Severity filter <select value={severity} onChange={e=>{setSeverity(e.target.value);setPage(0);}}>{['all','info','low','medium','high','critical'].map(s=><option key={s}>{s}</option>)}</select></label><label>Review status filter <select value={filter} onChange={e=>{setFilter(e.target.value);setPage(0);}}>{['all',...REVIEW_STATES,'stale','inactive','unassessed'].map(s=><option key={s}>{s}</option>)}</select></label></div>
    {!proof&&<p>No current evaluation. Stored decisions are unassessed until the architecture is evaluated.</p>}
    <p>{matched.length} threats · {journal.decisions.length} retained decisions</p>
    <div className="filters"><button type="button" disabled={actualPage===0} onClick={()=>setPage(actualPage-1)}>Previous threats</button><button type="button" disabled={(actualPage+1)*20>=matched.length} onClick={()=>setPage(actualPage+1)}>Next threats</button></div>
    {matched.length===0?<p>No matching threats or retained decisions.</p>:<div className="threat-facts" tabIndex={0} role="region" aria-label="Threat review table"><table><caption>Threats and retained review status</caption><thead><tr><th scope="col">Threat</th><th scope="col">Severity</th><th scope="col">Status</th><th scope="col">Evidence</th></tr></thead><tbody>{matched.slice(actualPage*20,(actualPage+1)*20).map(r=><tr key={r.binding.threatId} data-testid="triage-row" data-threat-id={r.binding.threatId}><th scope="row"><button type="button" aria-pressed={selected===r.binding.threatId} disabled={busy} onClick={()=>choose(r)}>{r.binding.title} · {r.binding.flowId}</button></th><td>{r.binding.severity}</td><td>{r.state}</td><td>{r.presence}</td></tr>)}</tbody></table></div>}
    {row&&<section aria-label="Selected threat review" data-testid="selected-threat-review"><h4>{row.binding.title}</h4><p>Current state: {row.state} · {row.presence}</p>
    {row.presence==='stale'&&<p>Evidence changed. Explicitly reopen for the new evidence before deciding.</p>}
    {row.threat&&<><details><summary>Inspect current threat evidence</summary><ThreatInspector threat={row.threat}/></details><button type="button" onClick={()=>selectFlow(row.binding.flowId)}>Locate reviewed flow</button><label>Review decision <select disabled={busy} value={chosen??''} onChange={e=>{setNext(e.target.value as ReviewState);pending.current=null;}}>{allowed.map(s=><option key={s} value={s}>{s==='proposed'?'Reopen as proposed':s}</option>)}</select></label><label>Reviewer rationale <textarea rows={3} maxLength={2048} disabled={busy} value={rationale} onChange={e=>{setRationale(e.target.value);pending.current=null;}}/></label><button type="button" disabled={busy||!chosen||!rationale.trim()} onClick={save}>Record review decision</button></>}
    <h4>Decision history</h4>{row.history.length===0?<p>No recorded decisions.</p>:<ol data-testid="review-timeline">{row.history.map(d=><li key={d.id}><strong>{d.request.state}</strong> · {d.reviewer} · <time dateTime={d.recordedAt}>{d.recordedAt}</time><p>{d.request.rationale}</p><p>Revision {d.request.binding.revisionId} · {d.request.binding.ruleId} v{d.request.binding.ruleVersion}</p><p>Evidence <code>{d.request.binding.evidenceDigest}</code></p><p>Decision <code>{d.id}</code></p></li>)}</ol>}</section>}
    </>}
    <BundlePanel input={input} packText={packText} proof={proof} epoch={epoch} enabled={enabled} readReviews={async()=>{if(!session.current)throw new StorageError('IDENTITY_REQUIRED','Enable local demo reviews.');return adapter.read(session.current);}}/>
    <ControlsPanel proof={proof} input={input} packText={packText} epoch={epoch} selected={selected}/>
  </section>;
}

import {useEffect,useRef,useState} from 'react';
import {compareRevisions,type DiffReport,type Value,type ChangeKind} from '../../../../packages/domain/src/diff.ts';
import {StorageError} from '../../../../packages/domain/src/storage.ts';
import type {RevisionArchive,RevisionRecord} from '../../../../packages/domain/src/revisions.ts';
type Props={revisions:RevisionRecord[];busy:boolean;readArchive:()=>Promise<RevisionArchive>};
const display=(v:Value)=>v.state==='absent'?'Not declared':v.value===null?'null':String(v.value);
export function RevisionDiffPanel({revisions,busy,readArchive}:Props){
 const [from,setFrom]=useState(''),[to,setTo]=useState(''),[report,setReport]=useState<DiffReport|null>(null),[message,setMessage]=useState('Select two retained revisions.'),[working,setWorking]=useState(false),[filter,setFilter]=useState<ChangeKind|'all'>('all');
 const running=useRef(false),mounted=useRef(true);
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
 const validFrom=revisions.some(r=>r.revisionId===from)?from:'',validTo=revisions.some(r=>r.revisionId===to)?to:'';
 const result=report&&report.from.revisionId===validFrom&&report.to.revisionId===validTo&&revisions.find(r=>r.revisionId===validFrom)?.semanticHash.digest===report.from.semanticHash.digest&&revisions.find(r=>r.revisionId===validTo)?.semanticHash.digest===report.to.semanticHash.digest?report:null;
 const run=async()=>{
  if(running.current||busy||!validFrom||!validTo||validFrom===validTo)return;
  running.current=true;setWorking(true);setReport(null);setMessage('Comparing retained revisions.');
  try{
   const archive=await readArchive(),a=archive.revisions.find(r=>r.revisionId===validFrom),b=archive.revisions.find(r=>r.revisionId===validTo);
   if(!a||!b)throw new StorageError('INTEGRITY_MISMATCH','Selected revision unavailable; reload retained history.');
   const diff=await compareRevisions(a.text,b.text);
   if(!mounted.current)return;
   if(!diff.ok){setMessage(diff.code+': '+diff.message);return;}
   if(diff.report.from.semanticHash.digest!==a.semanticHash.digest||diff.report.to.semanticHash.digest!==b.semanticHash.digest){setMessage('INTEGRITY_MISMATCH: Stored revision hash differs from comparison.');return;}
   setReport(diff.report);setFilter('all');setMessage(diff.report.semanticChanged?'Comparison complete.':'No semantic changes.');
  }catch(e){if(mounted.current)setMessage(e instanceof StorageError?e.code+': '+e.message:'DIFF_FAILED: Comparison unavailable.');}
  finally{running.current=false;if(mounted.current)setWorking(false);}
 };
 return <section className="preview revision-diff" aria-label="Revision comparison"><h3>Architecture revision comparison</h3><p>Read-only comparison of validated retained revisions. Stable IDs identify entities; name changes preserve identity. Layout and revision labels do not change semantic content. Derived boundary changes describe affected flows.</p>
 {revisions.length<2&&<p>Commit at least two revisions to compare.</p>}
 <div className="filters"><label>Base revision<select disabled={busy||working} value={validFrom} onChange={e=>{setFrom(e.target.value);setReport(null);setMessage('Select two retained revisions.');}}><option value="">Select base</option>{revisions.map(r=><option key={r.revisionId} value={r.revisionId}>{r.generation} · {r.revisionId}</option>)}</select></label><label>Target revision<select disabled={busy||working} value={validTo} onChange={e=>{setTo(e.target.value);setReport(null);setMessage('Select two retained revisions.');}}><option value="">Select target</option>{revisions.map(r=><option key={r.revisionId} value={r.revisionId}>{r.generation} · {r.revisionId}</option>)}</select></label><button type="button" disabled={busy||working||!validFrom||!validTo||validFrom===validTo} onClick={()=>void run()}>Compare revisions</button></div>
 <p role="status" data-testid="revision-diff-status">{message}</p>
 {result&&<div data-testid="revision-diff-result"><p>{result.from.revisionId} → {result.to.revisionId}</p><p data-testid="revision-diff-summary">{result.summary.added} added · {result.summary.removed} removed · {result.summary.renamed} renamed · {result.summary.modified} modified</p><details><summary>Comparison identity</summary><p>Base semantic hash <code>{result.from.semanticHash.digest}</code></p><p>Target semantic hash <code>{result.to.semanticHash.digest}</code></p><p>Diff digest <code data-testid="revision-diff-digest">{result.digest.digest}</code></p></details>
 <div className="filters"><label>Change type<select value={filter} onChange={e=>setFilter(e.target.value as ChangeKind|'all')}>{['all','added','removed','renamed','modified'].map(k=><option key={k}>{k}</option>)}</select></label></div>
 <div className="threat-facts" role="region" aria-label="Revision changes table" tabIndex={0}><table><caption>Typed semantic changes (before and after)</caption><thead><tr><th scope="col">Entity</th><th scope="col">Change</th><th scope="col">Field</th><th scope="col">Before</th><th scope="col">After</th></tr></thead><tbody>{result.changes.filter(c=>filter==='all'||c.kind===filter).flatMap(c=>c.fields.length?c.fields.map((f,i)=><tr key={c.entity+':'+c.id+':'+f.field} data-testid="revision-change" data-entity={c.entity} data-id={c.id}><th scope="row">{c.entity} · {c.id}</th><td>{c.kind}</td><td>{f.field}</td><td>{display(f.before)}</td><td>{display(f.after)}</td></tr>):[<tr key={c.entity+':'+c.id} data-testid="revision-change" data-entity={c.entity} data-id={c.id}><th scope="row">{c.entity} · {c.id}</th><td>{c.kind}</td><td>Identity</td><td>{c.kind==='added'?'Absent':'Present'}</td><td>{c.kind==='removed'?'Absent':'Present'}</td></tr>])}</tbody></table></div>
 {result.changes.filter(c=>filter==='all'||c.kind===filter).length===0&&<p>No matching semantic changes.</p>}</div>}
 </section>;
}

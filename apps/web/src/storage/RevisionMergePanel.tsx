import {useEffect,useRef,useState} from 'react';
import {mergeRevisions,type MergePreview,type MergeChoice,type MergeResult,type MergeValue} from '../../../../packages/domain/src/merge.ts';
import {StorageError} from '../../../../packages/domain/src/storage.ts';
import type {RevisionArchive,RevisionRecord} from '../../../../packages/domain/src/revisions.ts';
type Props={revisions:RevisionRecord[];input:string;generation:number;busy:boolean;epoch:()=>number;readArchive:()=>Promise<RevisionArchive>;stage:(text:string,expectedEpoch:number)=>boolean};
type Captured={epoch:number;generation:number;base:string;target:string;input:string;headId:string;headDigest:string;preview:MergePreview;outcome:Extract<MergeResult,{ok:true}>['outcome'];validationError:string|null};
const render=(v:MergeValue)=>v.state==='absent'?'Absent':v.value===null?'null':typeof v.value==='string'?v.value:JSON.stringify(v.value);
export function RevisionMergePanel({revisions,input,generation,busy,epoch,readArchive,stage}:Props){
 const [base,setBase]=useState(''),[target,setTarget]=useState(''),[captured,setCaptured]=useState<Captured|null>(null),[choices,setChoices]=useState<Record<string,MergeChoice>>({}),[working,setWorking]=useState(false),[message,setMessage]=useState('Select a retained common base and a new revision ID.');
 const running=useRef(false),mounted=useRef(true),latest=useRef({input,generation,base,target});latest.current={input,generation,base,target};
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
 const valid=captured&&captured.epoch===epoch()&&captured.input===input&&captured.generation===generation&&captured.base===base&&captured.target===target?captured:null;
 const run=async(apply:boolean)=>{
  if(running.current||busy||!base||!target.trim()||(apply&&!valid))return;
  running.current=true;setWorking(true);const start=epoch(),snap={input,generation,base,target},prior=valid;
  const unchanged=()=>mounted.current&&epoch()===start&&Object.entries(snap).every(([k,v])=>latest.current[k as keyof typeof snap]===v);
  try{
   const archive=await readArchive(),row=archive.revisions.find(r=>r.revisionId===base),head=archive.head;
   if(!head||!row||head.generation!==generation)throw new StorageError('STALE_GENERATION','Accepted head changed; recover it before merging.');
   if(archive.revisions.some(r=>r.revisionId===target.trim()))throw new StorageError('INVALID_OPERATION','Target revision ID already exists.');
   if(apply&&(!prior||prior.headId!==head.revisionId||prior.headDigest!==head.digest))throw new StorageError('STALE_GENERATION','Accepted head differs from preview; compare again.');
   const result=await mergeRevisions(row.text,input,head.text,target.trim(),apply?prior!.preview.conflicts.filter(c=>choices[c.id]).map(c=>({conflictId:c.id,choice:choices[c.id]})):[]);
   if(!unchanged()){if(mounted.current){setCaptured(null);setMessage('DRAFT_CHANGED: Draft or selection changed; preview again.');}return;}
   if(!result.ok){setCaptured(null);setMessage(result.code+': '+result.message);return;}
   if(apply){
    if(result.preview.digest.digest!==prior!.preview.digest.digest){setCaptured(null);setMessage('Preview changed; compare again.');return;}
    if(result.outcome!=='merged'||!result.text){setMessage(result.validationError??'Resolve every conflict before staging.');return;}
    if(!stage(result.text,start)){setCaptured(null);setMessage('DRAFT_CHANGED: Newer draft retained.');return;}
    setCaptured(null);setChoices({});setMessage('Merged draft staged. Accepted history unchanged. Commit explicitly after inspection.');return;
   }
   setChoices({});setCaptured({epoch:start,generation,base,target,input,headId:head.revisionId,headDigest:head.digest,preview:result.preview,outcome:result.outcome,validationError:result.validationError});
   setMessage(result.outcome==='conflicts'?'Explicit conflicts require decisions.':result.outcome==='invalid-combination'?'Combined graph invalid: '+result.validationError:'No divergent conflicts. Review before staging.');
  }catch(e){if(mounted.current){setCaptured(null);setMessage(e instanceof StorageError?e.code+': '+e.message:'MERGE_FAILED: Comparison unavailable.');}}
  finally{running.current=false;if(mounted.current)setWorking(false);}
 };
 return <section aria-label="Revision merge" className="preview revision-diff"><h3>Three-way revision merge</h3><p>Choose the retained common base. The current draft is local; the accepted head is incoming. Divergent edits require explicit decisions. This operation stages a new draft only; it never commits automatically. Layout is excluded.</p>
 <div className="filters"><label>Merge common base<select disabled={busy||working} value={base} onChange={e=>{setBase(e.target.value);setCaptured(null);setChoices({});}}><option value="">Select common base</option>{revisions.map(r=><option key={r.revisionId} value={r.revisionId}>{r.generation} · {r.revisionId}</option>)}</select></label><label>Merge target ID<input disabled={busy||working} maxLength={64} value={target} onChange={e=>{setTarget(e.target.value);setCaptured(null);setChoices({});}}/></label><button type="button" disabled={busy||working||!base||!target.trim()} onClick={()=>void run(false)}>Preview merge</button></div><p role="status" data-testid="merge-status">{message}</p>{captured&&!valid&&<p>Preview is stale. Calculate again.</p>}
 {valid&&<><p data-testid="merge-conflict-count">{valid.preview.conflicts.length} conflicts</p><p>Merge preview digest <code>{valid.preview.digest.digest}</code></p>{valid.preview.conflicts.map(c=><fieldset key={c.id} data-testid="merge-conflict"><legend>{c.collection} · {c.entityId} · {c.field}</legend><p>{c.reason}</p><dl><dt>Base</dt><dd>{render(c.base)}</dd><dt>Local</dt><dd>{render(c.local)}</dd><dt>Incoming</dt><dd>{render(c.incoming)}</dd></dl><label>Resolve {c.entityId} {c.field}<select disabled={busy||working} value={choices[c.id]??''} onChange={e=>{const value=e.target.value;setChoices(old=>{const next={...old};if(value)next[c.id]=value as MergeChoice;else delete next[c.id];return next;});}}><option value="">Choose explicitly</option><option value="local">Keep local</option><option value="incoming">Keep incoming</option><option value="base">Keep base</option></select></label></fieldset>)}<button type="button" disabled={busy||working||valid.outcome==='invalid-combination'||valid.preview.conflicts.some(c=>!choices[c.id])} onClick={()=>void run(true)}>Stage merged draft</button></>}
 </section>;
}

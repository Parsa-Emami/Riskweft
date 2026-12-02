import {useEffect,useMemo,useRef,useState} from 'react';
import {readDraft} from '../../../../packages/domain/src/editor.ts';
import {inspectStride,type ContextResult} from '../../../../packages/domain/src/rules/stride.ts';
import {DEADLINE_MS,MAX_REVISION_BYTES} from '../../../../packages/domain/src/contracts.ts';
type Success=Extract<ContextResult,{ok:true}>;
type Job={id:number;epoch:number;flowId:string;text:string;worker:Worker|null;timer:ReturnType<typeof setTimeout>|null};
export function StridePanel({input,epoch}:{input:string;epoch:()=>number}){
  const parsed=useMemo(()=>readDraft(input),[input]),[choice,setChoice]=useState(''),[busy,setBusy]=useState(false),[message,setMessage]=useState('No contextual inspection.'),[report,setReport]=useState<{epoch:number;result:Success}|null>(null);
  const active=useRef<Job|null>(null),sequence=useRef(0);
  const selected=parsed.ok&&parsed.revision.flows.some(f=>f.id===choice)?choice:'';
  const visible=report?.epoch===epoch()&&report.result.flow_id===selected?report.result:null;
  const release=(job:Job)=>{if(active.current!==job)return false;active.current=null;if(job.timer!==null)clearTimeout(job.timer);if(job.worker){job.worker.onmessage=null;job.worker.onerror=null;job.worker.onmessageerror=null;job.worker.terminate();}return true;};
  const finish=(job:Job,next:string)=>{if(release(job)){setBusy(false);setMessage(next);}};
  useEffect(()=>()=>{if(active.current)release(active.current);},[]);
  useEffect(()=>{const job=active.current;if(job&&job.epoch!==epoch())finish(job,'DRAFT_CHANGED: Inspection cancelled.');},[input,epoch]);
  const start=()=>{
    if(active.current||!selected||!parsed.ok)return;
    setReport(null);
    if(input.length>MAX_REVISION_BYTES||new TextEncoder().encode(input).byteLength>MAX_REVISION_BYTES){setMessage('INPUT_TOO_LARGE');return;}
    const job:Job={id:++sequence.current,epoch:epoch(),flowId:selected,text:input,worker:null,timer:null};active.current=job;setBusy(true);setMessage('Inspecting selected flow.');
    job.timer=setTimeout(()=>finish(job,'DEADLINE_EXCEEDED: Inspection stopped.'),DEADLINE_MS);
    try{
      const worker=new Worker(new URL('./stride-worker.ts',import.meta.url),{type:'module',name:'riskweft-stride'});job.worker=worker;
      worker.onerror=event=>{event.preventDefault();finish(job,'WORKER_FAILED: Inspection stopped.');};worker.onmessageerror=()=>finish(job,'WORKER_FAILED: Invalid response.');
      worker.onmessage=async event=>{
        if(active.current!==job)return;
        try{
          const data=event.data;
          if(!data||Object.keys(data).length!==2||data.id!==job.id){finish(job,'WORKER_FAILED: Invalid response.');return;}
          const verified=await inspectStride(job.text,job.flowId);
          if(active.current!==job)return;
          if(epoch()!==job.epoch){finish(job,'DRAFT_CHANGED: Inspection discarded.');return;}
          if(JSON.stringify(data.result)!==JSON.stringify(verified)){finish(job,'WORKER_FAILED: Unverified response.');return;}
          if(!verified.ok){finish(job,verified.code+': '+verified.message);return;}
          if(release(job)){setReport({epoch:job.epoch,result:verified});setBusy(false);setMessage('Selected flow inspected. Model risk indicators only.');}
        }catch{finish(job,'WORKER_FAILED: Inspection rejected.');}
      };
      worker.postMessage({id:job.id,text:job.text,flowId:job.flowId});
    }catch{finish(job,'WORKER_FAILED: Inspection unavailable.');}
  };
  return <section aria-label="Contextual STRIDE preview" className="preview stride-panel">
    <h3>Contextual STRIDE preview</h3><p>Load, compile and attach the bundled STRIDE rule pack above. Inspect one selected flow against all eight bundled rules. Results describe model predicates, not verified vulnerabilities or complete threat evaluation.</p>
    <label>Inspect flow<select value={selected} onChange={event=>{if(active.current)finish(active.current,'CANCELLED: Selection changed.');setChoice(event.target.value);setReport(null);setMessage('Select inspect to refresh.');}}><option value="">Select flow</option>{parsed.ok&&[...parsed.revision.flows].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0).map(f=><option key={f.id} value={f.id}>{f.id}</option>)}</select></label>
    <div className="filters"><button type="button" disabled={busy||!selected} onClick={start}>Inspect STRIDE context</button><button type="button" disabled={!busy} onClick={()=>{if(active.current)finish(active.current,'CANCELLED: Inspection stopped.');}}>Cancel context inspection</button></div>
    <p role="status" aria-live="polite" data-testid="stride-status">{report&&!visible?'Draft or selection changed; inspect again.':message}</p>
    {visible&&<div data-testid="stride-result"><p>Flow {visible.flow_id} · {visible.outcomes.filter(r=>r.matched).length} of {visible.outcomes.length} indicators matched</p><p>Pack digest: <code>{visible.pack_digest}</code></p><p>Semantic digest: <code>{visible.semantic_hash.digest}</code></p>
      {visible.outcomes.map(rule=><details key={rule.id} data-testid={'stride-'+rule.id} data-matched={String(rule.matched)}><summary>{rule.category} · {rule.title} · {rule.matched?'Matched':'Not matched'}</summary><p>{rule.id} · v{rule.version} · {rule.severity}</p><p>{rule.explanation}</p><p>Suggested mitigation: {rule.mitigation}</p></details>)}</div>}
  </section>;
}

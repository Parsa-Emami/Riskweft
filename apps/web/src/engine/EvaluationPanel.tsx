import {useEffect,useMemo,useRef,useState} from 'react';
import {EVALUATION_LIMITS,type EvaluationRequest,type EvaluationReport} from '../../../../packages/domain/src/evaluation.ts';
import type {ThreatResult,Provenance} from '../../../../packages/domain/src/threats.ts';
import {Threats} from '../pages/Threats';
import {ThreatInspector} from './ThreatInspector';
import {MAX_REVISION_BYTES,LIMITS} from '../../../../packages/domain/src/contracts.ts';
import {RULE_LIMITS} from '../../../../packages/domain/src/rules/compiler.ts';
type Props={input:string;epoch:()=>number;packText:string|null;selectFlow:(id:string)=>void};
type Job={id:number;epoch:number;packText:string;workers:Worker[];timer:ReturnType<typeof setTimeout>|null;responses:[string|null,string|null];completed:number;total:number|null};
const PAGE_SIZE=25;
export function EvaluationPanel({input,epoch,packText,selectFlow}:Props){
  const [busy,setBusy]=useState(false),[message,setMessage]=useState('No architecture evaluation.'),[report,setReport]=useState<{epoch:number;packText:string;report:EvaluationReport;provenance:Provenance}|null>(null),[page,setPage]=useState(0),[progress,setProgress]=useState<{completed:number;total:number}|null>(null);
  const active=useRef<Job|null>(null),sequence=useRef(0),currentPack=useRef(packText);
  currentPack.current=packText;
  const visible=report?.epoch===epoch()&&report.packText===packText?report.report:null;
  const provenance=visible?report?.provenance:null;
  const reviewProof=useMemo(()=>visible&&provenance?{ok:true as const,report:visible,provenance}:null,[visible,provenance]);
  const release=(job:Job)=>{if(active.current!==job)return false;active.current=null;if(job.timer!==null)clearTimeout(job.timer);for(const worker of job.workers){worker.onmessage=null;worker.onerror=null;worker.onmessageerror=null;worker.terminate();}return true;};
  const finish=(job:Job,next:string)=>{if(release(job)){setBusy(false);setProgress(null);setMessage(next);}};
  useEffect(()=>()=>{if(active.current)release(active.current);},[]);
  useEffect(()=>{const job=active.current;if(job&&(job.epoch!==epoch()||job.packText!==packText))finish(job,'DRAFT_CHANGED: Evaluation discarded.');},[input,packText,epoch]);
  const start=()=>{
    if(active.current||packText===null)return;
    setReport(null);setPage(0);setProgress(null);
    if(input.length>MAX_REVISION_BYTES||new TextEncoder().encode(input).byteLength>MAX_REVISION_BYTES||packText.length>RULE_LIMITS.bytes||new TextEncoder().encode(packText).byteLength>RULE_LIMITS.bytes){setMessage('LIMIT_EXCEEDED: Input too large.');return;}
    const job:Job={id:++sequence.current,epoch:epoch(),packText,workers:[],timer:null,responses:[null,null],completed:0,total:null};
    const request:EvaluationRequest={protocol:1,id:job.id,revisionText:input,packText};
    active.current=job;setBusy(true);setMessage('Evaluating all flows locally.');
    job.timer=setTimeout(()=>finish(job,'DEADLINE_EXCEEDED: Evaluation stopped; no partial report.'),EVALUATION_LIMITS.deadlineMs);
    const receive=(index:number,event:MessageEvent)=>{
      if(active.current!==job)return;
      try{
        const data=event.data;
        if(!data||data.protocol!==1||data.id!==job.id||job.responses[index]!==null){finish(job,'WORKER_FAILED: Invalid evaluation response.');return;}
        if(data.type==='progress'&&index===0&&Object.keys(data).length===5&&Number.isSafeInteger(data.total)&&data.total>=0&&data.total<=LIMITS.flows&&Number.isSafeInteger(data.completed)&&data.completed>=job.completed&&data.completed<=data.total&&(job.total===null||job.total===data.total)){
          job.completed=data.completed;job.total=data.total;setProgress({completed:data.completed,total:data.total});return;
        }
        if(data.type!=='result'||Object.keys(data).length!==4||typeof data.text!=='string'||data.text.length>EVALUATION_LIMITS.resultBytes){finish(job,'WORKER_FAILED: Invalid evaluation envelope.');return;}
        job.responses[index]=data.text;
        if(job.responses[0]===null||job.responses[1]===null)return;
        if(job.epoch!==epoch()||job.packText!==currentPack.current){finish(job,'DRAFT_CHANGED: Evaluation discarded.');return;}
        if(job.responses[0]!==job.responses[1]){finish(job,'WORKER_FAILED: Independent evaluation mismatch.');return;}
        if(new TextEncoder().encode(data.text).byteLength>EVALUATION_LIMITS.resultBytes){finish(job,'WORKER_FAILED: Oversized evaluation response.');return;}
        const result=JSON.parse(data.text) as ThreatResult;
        if(result.ok===false&&typeof result.code==='string'&&/^[A-Z_]{1,40}$/.test(result.code)&&typeof result.message==='string'){finish(job,result.code+': '+result.message);return;}
        if(result.ok!==true||result.report.version!==1||result.report.status!=='complete'||!Array.isArray(result.report.findings)||result.report.findings.length>EVALUATION_LIMITS.findings||result.report.counts.findings!==result.report.findings.length||result.report.counts.flows!==job.total||job.completed!==job.total||!/^[a-f0-9]{64}$/.test(result.report.evaluation_hash.digest)){finish(job,'WORKER_FAILED: Incomplete or invalid report.');return;}
        const proof=result.provenance;
        if(!proof||proof.version!==1||proof.evaluation_digest!==result.report.evaluation_hash.digest||!Array.isArray(proof.threats)||proof.threats.length!==result.report.findings.length||!/^[a-f0-9]{64}$/.test(proof.provenance_hash.digest)||proof.threats.some((t,i)=>t.id!==result.report.findings[i].id||t.evaluation_digest!==proof.evaluation_digest||t.mitigation.threat_id!==t.id||!/^[a-f0-9]{64}$/.test(t.evidence_hash.digest))){finish(job,'WORKER_FAILED: Invalid threat provenance.');return;}
        if(release(job)){setReport({epoch:job.epoch,packText:job.packText,report:result.report,provenance:proof});setBusy(false);setProgress(null);setMessage('Evaluation complete. Model risk indicators only.');}
      }catch{finish(job,'WORKER_FAILED: Evaluation rejected.');}
    };
    try{
      const primary=new Worker(new URL('../workers/evaluate.ts',import.meta.url),{type:'module',name:'riskweft-evaluation'});job.workers.push(primary);
      const verifier=new Worker(new URL('../workers/verify-evaluation.ts',import.meta.url),{type:'module',name:'riskweft-evaluation-verifier'});job.workers.push(verifier);
      job.workers.forEach((worker,index)=>{worker.onmessage=event=>receive(index,event);worker.onerror=event=>{event.preventDefault();finish(job,'WORKER_FAILED: Evaluation stopped.');};worker.onmessageerror=()=>finish(job,'WORKER_FAILED: Invalid response.');worker.postMessage(request);});
    }catch{finish(job,'WORKER_FAILED: Evaluation unavailable.');}
  };
  return <section aria-label="Architecture evaluation" className="preview evaluation-panel">
    <h3>Architecture threat evaluation</h3><p>Compile a rule pack and attach its digest above, then evaluate every flow. Findings are model risk indicators, not verified vulnerabilities. No draft or accepted history is written by evaluation.</p><p className="muted">Contract ceilings: {LIMITS.components} components, {LIMITS.flows} flows, {LIMITS.boundaries} boundaries, {MAX_REVISION_BYTES/1048576} MiB input, {EVALUATION_LIMITS.resultBytes/1048576} MiB combined result and {EVALUATION_LIMITS.deadlineMs/1000} s evaluation deadline. One evaluation job at a time. Dense models can exceed the result or deadline budget; no partial report is published. These ceilings are not a performance guarantee.</p>
    <div className="filters"><button type="button" disabled={busy||packText===null} onClick={start}>Evaluate architecture</button><button type="button" disabled={!busy} onClick={()=>{if(active.current)finish(active.current,'CANCELLED: Evaluation stopped; no partial report.');}}>Cancel evaluation</button></div>
    {!packText&&<p className="muted">Compile a rule pack to enable evaluation.</p>}
    <p role="status" aria-live="polite" data-testid="evaluation-status">{report&&!visible?'Draft or rule pack changed; evaluate again.':message}</p>
    {busy&&progress&&<p data-testid="evaluation-progress"><progress aria-label="Evaluated flows" max={Math.max(1,progress.total)} value={progress.completed}/> {progress.completed} / {progress.total} flows</p>}
    {visible&&provenance&&<div data-testid="evaluation-result">
      <p data-testid="evaluation-summary">{visible.counts.findings} findings · {visible.counts.flows} flows · {visible.counts.rules} rules · {visible.counts.evaluated_pairs} evaluations</p>
      <p>Revision {visible.revision_id} · Pack {visible.pack_id} v{visible.pack_version}</p>
      <p>Semantic digest: <code data-testid="evaluation-semantic-digest">{visible.semantic_hash.digest}</code></p><p>Pack digest: <code>{visible.pack_digest}</code></p><p>Evaluation digest: <code data-testid="evaluation-digest">{visible.evaluation_hash.digest}</code></p>
      <p>Provenance digest: <code data-testid="provenance-digest">{provenance.provenance_hash.digest}</code></p>
      {visible.findings.length===0?<p>No matching risk indicators; this does not establish safety.</p>:<><p>Showing {page*PAGE_SIZE+1}–{Math.min((page+1)*PAGE_SIZE,visible.findings.length)} of {visible.findings.length}</p>
        <div className="filters"><button type="button" disabled={page===0} onClick={()=>setPage(p=>p-1)}>Previous findings</button><button type="button" disabled={(page+1)*PAGE_SIZE>=visible.findings.length} onClick={()=>setPage(p=>p+1)}>Next findings</button></div>
        {visible.findings.slice(page*PAGE_SIZE,(page+1)*PAGE_SIZE).map((f,index)=><details key={f.id} data-testid="evaluation-finding" data-finding-id={f.id} data-rule-id={f.rule_id}><summary>{f.severity} · {f.category} · {f.flow_id} · {f.title}</summary><p>Finding <code>{f.id}</code></p><p>{f.rule_id} v{f.rule_version} · {f.source_id} → {f.target_id} · {f.crossing?'boundary crossing':'same boundary'}</p><p>{f.explanation}</p><p>Suggested mitigation: {f.mitigation}</p><ThreatInspector threat={provenance.threats[page*PAGE_SIZE+index]}/><button type="button" onClick={()=>selectFlow(f.flow_id)}>Select flow in editor and diagram</button></details>)}</>}
    </div>}
    <Threats proof={reviewProof} input={input} packText={packText} epoch={epoch} selectFlow={selectFlow}/>
  </section>;
}

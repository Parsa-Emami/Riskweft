import {useEffect,useRef,useState} from 'react';
import {compileRulePack,attachRuleDigest,RULE_LIMITS,type CompiledPack} from '../../../../packages/domain/src/rules/compiler.ts';
import {bundledStrideText} from '../../../../packages/domain/src/rules/stride.ts';
import example from '../../../../tests/fixtures/riskweft/C14/positive.json';
type Props={input:string;epoch:number;apply:(text:string,epoch:number)=>boolean;onCompiled:(text:string|null)=>void};
type Job={id:number;text:string;worker:Worker|null;timer:ReturnType<typeof setTimeout>|null};
export function RulePanel({input,epoch,apply,onCompiled}:Props){
  const [text,setText]=useState(JSON.stringify(example.pack,null,2)),[compiled,setCompiled]=useState<CompiledPack|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState('No rule pack compiled.');
  const active=useRef<Job|null>(null),sequence=useRef(0);
  const release=(job:Job)=>{if(active.current!==job)return false;active.current=null;if(job.timer!==null)clearTimeout(job.timer);if(job.worker){job.worker.onmessage=null;job.worker.onerror=null;job.worker.onmessageerror=null;job.worker.terminate();}return true;};
  const finish=(job:Job,message:string)=>{if(release(job)){setBusy(false);setMessage(message);}};
  useEffect(()=>()=>{if(active.current)release(active.current);},[]);
  const start=()=>{
    if(active.current)return;
    setCompiled(null);onCompiled(null);
    if(text.length>RULE_LIMITS.bytes||new TextEncoder().encode(text).byteLength>RULE_LIMITS.bytes){setMessage('LIMIT_EXCEEDED: Rule pack exceeds byte limit.');return;}
    const job:Job={id:++sequence.current,text,worker:null,timer:null};active.current=job;setBusy(true);setMessage('Compiling local rule pack.');
    job.timer=setTimeout(()=>finish(job,'DEADLINE_EXCEEDED: Compilation stopped.'),RULE_LIMITS.deadlineMs);
    try{
      const worker=new Worker(new URL('./rule-worker.ts',import.meta.url),{type:'module',name:'riskweft-rules'});job.worker=worker;
      worker.onerror=event=>{event.preventDefault();finish(job,'WORKER_FAILED: Compilation stopped.');};worker.onmessageerror=()=>finish(job,'WORKER_FAILED: Invalid response.');
      worker.onmessage=async event=>{
        if(active.current!==job)return;
        try{
          const data=event.data;
          if(!data||Object.keys(data).length!==2||data.id!==job.id||!data.result||typeof data.result.ok!=='boolean'){finish(job,'WORKER_FAILED: Invalid response.');return;}
          if(!data.result.ok){const code=typeof data.result.code==='string'&&/^[A-Z_]{1,40}$/.test(data.result.code)?data.result.code:'WORKER_FAILED';finish(job,code+': Rule pack rejected.');return;}
          const verified=await compileRulePack(job.text);
          if(active.current!==job)return;
          if(!verified.ok||JSON.stringify(data.result.compiled)!==JSON.stringify(verified.compiled)){finish(job,'WORKER_FAILED: Unverified compilation result.');return;}
          if(release(job)){setCompiled(verified.compiled);onCompiled(JSON.stringify(verified.compiled.pack));setBusy(false);setMessage('Compiled '+verified.compiled.pack.rules.length+' rules. No threat evaluation performed.');}
        }catch{finish(job,'WORKER_FAILED: Compilation rejected.');}
      };
      worker.postMessage({id:job.id,text:job.text});
    }catch{finish(job,'WORKER_FAILED: Compilation unavailable.');}
  };
  return <section aria-label="Declarative rule packs" className="preview rule-panel">
    <h3>Declarative rule pack compiler</h3><p>Compile bounded JSON locally. Only allowlisted fields and operators are supported; no executable code. Compiling never changes the draft or accepted history. Attach the verified digest explicitly. Evaluate the architecture explicitly using the verified pack below.</p>
    <label htmlFor="rule-pack-input">Rule pack JSON</label><textarea id="rule-pack-input" rows={8} value={text} onChange={event=>{if(active.current)finish(active.current,'CANCELLED: Rule pack changed.');setText(event.target.value);setCompiled(null);onCompiled(null);setMessage('Rule pack changed; compile again.');}}/>
    <div className="filters"><button type="button" onClick={()=>{if(active.current)finish(active.current,'CANCELLED: Rule pack changed.');setText(bundledStrideText);setCompiled(null);onCompiled(null);setMessage('Bundled STRIDE pack loaded; compile again.');}}>Load bundled STRIDE pack</button><button type="button" onClick={start} disabled={busy}>Compile rule pack</button><button type="button" disabled={!busy} onClick={()=>{if(active.current)finish(active.current,'CANCELLED: Compilation stopped.');}}>Cancel rule compilation</button><button type="button" disabled={!compiled||busy} onClick={()=>{if(!compiled)return;const result=attachRuleDigest(input,compiled.digest);if(!result.ok){setMessage(result.code+': '+result.message);return;}setMessage(apply(result.text,epoch)?'Digest attached to draft. Accepted history unchanged.':'DRAFT_CHANGED: Draft unchanged; retry.');}}>Attach compiled digest</button></div>
    <p role="status" aria-live="polite" data-testid="rule-status">{message}</p>
    {compiled&&<><p>Pack {compiled.pack.id} · version {compiled.pack.version} · {compiled.pack.rules.length} rules</p><p data-testid="rule-digest">{compiled.algorithm}: <code>{compiled.digest}</code></p><ul>{compiled.pack.rules.map(rule=><li key={rule.id}>{rule.id} · v{rule.version} · {rule.title}</li>)}</ul></>}
  </section>;
}

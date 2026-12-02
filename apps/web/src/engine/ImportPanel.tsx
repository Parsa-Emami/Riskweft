import {useEffect,useRef,useState} from 'react';
import {fileError,validImportResult,importModel,MAX_IMPORT_BYTES,type ImportCode} from '../../../../packages/domain/src/import.ts';
import {DEADLINE_MS} from '../../../../packages/domain/src/contracts.ts';
type Job={id:number;epoch:number;reader:FileReader|null;worker:Worker|null;timer:ReturnType<typeof setTimeout>|null};
export function ImportPanel({epoch,apply}:{epoch:()=>number;apply:(text:string)=>void}){
  const [busy,setBusy]=useState(false),[message,setMessage]=useState('No model imported.');
  const active=useRef<Job|null>(null),sequence=useRef(0);
  const release=(job:Job)=>{
    if(active.current!==job)return false;
    active.current=null;
    if(job.timer!==null)clearTimeout(job.timer);
    if(job.reader){job.reader.onload=null;job.reader.onerror=null;job.reader.onabort=null;if(job.reader.readyState===FileReader.LOADING)job.reader.abort();}
    if(job.worker){job.worker.onmessage=null;job.worker.onerror=null;job.worker.onmessageerror=null;job.worker.terminate();}
    return true;
  };
  const finish=(job:Job,code:ImportCode)=>{if(release(job)){setBusy(false);setMessage(code+': Previous draft and accepted history unchanged.');}};
  useEffect(()=>()=>{if(active.current)release(active.current);},[]);
  const start=(file:File|undefined)=>{
    if(!file||active.current)return;
    const invalid=fileError(file.name,file.size);
    if(invalid||file.webkitRelativePath){setMessage((invalid??'UNSAFE_FILE')+': Previous draft and accepted history unchanged.');return;}
    const job:Job={id:++sequence.current,epoch:epoch(),reader:null,worker:null,timer:null};
    active.current=job;setBusy(true);setMessage('Validating local model.');
    job.timer=setTimeout(()=>finish(job,'IMPORT_TIMEOUT'),DEADLINE_MS);
    try{
      const reader=new FileReader();job.reader=reader;
      reader.onerror=()=>finish(job,'IMPORT_FAILED');reader.onabort=()=>finish(job,'IMPORT_CANCELLED');
      reader.onload=()=>{
        if(active.current!==job)return;
        if(!(reader.result instanceof ArrayBuffer)){finish(job,'IMPORT_FAILED');return;}
        try{
          const original=new Uint8Array(reader.result.slice(0));
          const worker=new Worker(new URL('./import-worker.ts',import.meta.url),{type:'module',name:'riskweft-import'});
          job.worker=worker;
          worker.onerror=event=>{event.preventDefault();finish(job,'IMPORT_FAILED');};
          worker.onmessageerror=()=>finish(job,'IMPORT_FAILED');
          worker.onmessage=async event=>{
            if(active.current!==job)return;
            const value=event.data;
            if(!value||Object.keys(value).length!==2||value.id!==job.id||!validImportResult(value.result)){finish(job,'IMPORT_FAILED');return;}
            const result=value.result;
            try{
              const verified=await importModel(file.name,original);
              if(active.current!==job)return;
              if(JSON.stringify(verified)!==JSON.stringify(result)){finish(job,result.ok?'HASH_MISMATCH':'IMPORT_FAILED');return;}
              if(!verified.ok){finish(job,verified.code);return;}
              if(epoch()!==job.epoch){finish(job,'DRAFT_CHANGED');return;}
              if(release(job)){apply(verified.text);setBusy(false);setMessage('Imported as draft · semantic hash '+verified.integrity+' · accepted history unchanged.');}
            }catch{finish(job,'IMPORT_FAILED');}
          };
          worker.postMessage({id:job.id,name:file.name,bytes:reader.result},[reader.result]);
        }catch{finish(job,'IMPORT_FAILED');}
      };
      reader.readAsArrayBuffer(file);
    }catch{finish(job,'IMPORT_FAILED');}
  };
  return <section aria-label="Portable model import" className="preview">
    <h3>Import architecture model</h3>
    <p>Choose a local UTF-8 JSON model (maximum {MAX_IMPORT_BYTES/1024} KiB). Validated models replace the draft only; use the separate commit control to accept a revision. No file is uploaded.</p>
    <label>Choose portable model<input aria-label="Choose portable model" type="file" accept=".json,application/json" disabled={busy} onChange={event=>{start(event.target.files?.[0]);event.target.value='';}} /></label>
    <button type="button" disabled={!busy} onClick={()=>{if(active.current)finish(active.current,'IMPORT_CANCELLED');}}>Cancel model import</button>
    <p role="status" aria-live="polite" data-testid="import-status">{message}</p>
  </section>;
}

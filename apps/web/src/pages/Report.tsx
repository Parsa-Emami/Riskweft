import {useEffect,useRef,useState} from 'react';
import {REPORT_FORMAT,MAX_REPORT_BYTES} from '../../../../packages/domain/src/report-document.ts';
import type {PrintableReport} from '../../../../packages/domain/src/report.ts';
import type {Journal} from '../../../../packages/domain/src/triage.ts';
import type {ThreatResult} from '../../../../packages/domain/src/threats.ts';
import {StorageError} from '../../../../packages/domain/src/storage.ts';
type Props={input:string;packText:string|null;proof:Extract<ThreatResult,{ok:true}>|null;epoch:()=>number;enabled:boolean;readReviews:()=>Promise<Journal>;portable:{text:string;digest:string}|null};
type Job={id:number;kind:'live'|'portable';workers:Worker[];responses:[PrintableReport|null,PrintableReport|null];timer:ReturnType<typeof setTimeout>|null;current:()=>boolean};
export function Report({input,packText,proof,epoch,enabled,readReviews,portable}:Props){
 const [busy,setBusy]=useState(false),[message,setMessage]=useState('Evaluate a model or inspect a portable report first.'),[ready,setReady]=useState<{report:PrintableReport;current:()=>boolean}|null>(null);
 const active=useRef<Job|null>(null),sequence=useRef(0),latest=useRef({input,packText,proof,portable,enabled});latest.current={input,packText,proof,portable,enabled};
 const release=(job:Job)=>{if(active.current!==job)return false;active.current=null;if(job.timer!==null)clearTimeout(job.timer);for(const worker of job.workers){worker.onmessage=null;worker.onerror=null;worker.onmessageerror=null;worker.terminate();}return true;};
 const finish=(job:Job,text:string)=>{if(release(job)){setBusy(false);setMessage(text);}};
 useEffect(()=>()=>{if(active.current)release(active.current);},[]);
 // Reject a stale capture even if one worker never responds. Do not wait for its deadline.
 useEffect(()=>{const job=active.current;if(job&&!job.current())finish(job,'SOURCE_CHANGED: Report discarded; generate again.');});
 const start=async(kind:Job['kind'])=>{
  if(active.current||(kind==='live'?(!enabled||!proof||!packText):!portable))return;
  const snapshot=latest.current,startEpoch=epoch();
  const current=()=>kind==='live'?epoch()===startEpoch&&latest.current.input===snapshot.input&&latest.current.packText===snapshot.packText&&latest.current.proof===snapshot.proof&&latest.current.enabled:latest.current.portable?.digest===snapshot.portable?.digest&&latest.current.portable?.text===snapshot.portable?.text;
  const job:Job={id:++sequence.current,kind,workers:[],responses:[null,null],timer:null,current};active.current=job;setReady(null);setBusy(true);setMessage('Preparing printable report.');
  job.timer=setTimeout(()=>finish(job,'REPORT_TIMEOUT: Report stopped; no partial file.'),20000);
  try{
   const reviews=kind==='live'?await readReviews():null;
   if(active.current!==job)return;
   if(!current()){finish(job,'SOURCE_CHANGED: Report discarded; generate again.');return;}
   const primary=new Worker(new URL('../workers/report.ts',import.meta.url),{type:'module',name:'riskweft-report'});job.workers.push(primary);
   const verifier=new Worker(new URL('../workers/verify-report.ts',import.meta.url),{type:'module',name:'riskweft-report-verifier'});job.workers.push(verifier);
   const receive=async(index:number,{data}:MessageEvent)=>{
    if(active.current!==job)return;
    try{
     if(!current()){finish(job,'SOURCE_CHANGED: Report discarded; generate again.');return;}
     if(job.responses[index]!==null||!data||data.id!==job.id||!data.result||typeof data.result.ok!=='boolean'){finish(job,'REPORT_FAILED: Invalid worker response.');return;}
     if(!data.result.ok){const code=typeof data.result.code==='string'&&/^[A-Z_]{1,48}$/.test(data.result.code)?data.result.code:'REPORT_FAILED';finish(job,code+': Report rejected; no partial file.');return;}
     const r=data.result.report as PrintableReport;
     if(!r||r.format!==REPORT_FORMAT||typeof r.html!=='string'||r.html.length>MAX_REPORT_BYTES||new TextEncoder().encode(r.html).byteLength>MAX_REPORT_BYTES||typeof r.digest!=='string'||!/^[a-f0-9]{64}$/.test(r.digest)||typeof r.bundleDigest!=='string'||!/^[a-f0-9]{64}$/.test(r.bundleDigest)||typeof r.revisionId!=='string'||typeof r.semanticDigest!=='string'||!/^[a-f0-9]{64}$/.test(r.semanticDigest)||!Number.isSafeInteger(r.threats)||r.threats<0||!Number.isSafeInteger(r.reviews)||r.reviews<0){finish(job,'REPORT_FAILED: Invalid report result.');return;}
     job.responses[index]=r;
     if(job.responses[0]===null||job.responses[1]===null)return;
     if(JSON.stringify(job.responses[0])!==JSON.stringify(job.responses[1])){finish(job,'REPORT_FAILED: Independent report verification mismatch.');return;}
     const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(r.html)),digest=Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
     if(active.current!==job)return;
     if(!current()||digest!==r.digest||(kind==='portable'?r.bundleDigest!==snapshot.portable!.digest:r.semanticDigest!==snapshot.proof!.report.semantic_hash.digest||r.revisionId!==snapshot.proof!.report.revision_id)){finish(job,'REPORT_FAILED: Report source or digest changed.');return;}
     if(release(job)){setReady({report:r,current});setBusy(false);setMessage('Printable HTML ready. No local data changed.');}
    }catch{finish(job,'REPORT_FAILED: Report could not be verified.');}
   };
   const request=kind==='portable'?{id:job.id,kind,text:portable!.text,expected:portable!.digest}:{id:job.id,kind,revision:input,pack:packText,proof:JSON.stringify(proof),reviews};
   job.workers.forEach((worker,index)=>{worker.onerror=event=>{event.preventDefault();finish(job,'REPORT_UNAVAILABLE: Report worker failed.');};worker.onmessageerror=()=>finish(job,'REPORT_FAILED: Invalid worker response.');worker.onmessage=event=>void receive(index,event);worker.postMessage(request);});
  }catch(e){finish(job,e instanceof StorageError?e.code+': '+e.message:'REPORT_UNAVAILABLE: Report generation unavailable.');}
 };
 const visible=ready&&ready.current()?ready.report:null;
 const download=()=>{if(!visible||!ready?.current())return;try{const url=URL.createObjectURL(new Blob([visible.html],{type:'text/html;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='riskweft-printable-report.html';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);setMessage('Offline HTML downloaded. Open it and use the browser Print command.');}catch{setMessage('REPORT_UNAVAILABLE: Download unavailable.');}};
 return <section aria-label="Printable architecture report" className="preview revision-diff printable-report"><h3>Offline printable HTML report</h3><p>Includes model inventory, reproduced threat evidence, local review history, assumptions and limitations. Output is a standalone HTML file with no external resources or scripts. Two isolated workers must agree on the complete report before download. It does not replace accepted local state.</p><div className="filters"><button type="button" disabled={busy||!enabled||!proof||!packText} onClick={()=>void start('live')}>Prepare current printable report</button><button type="button" disabled={busy||!portable} onClick={()=>void start('portable')}>Prepare imported printable report</button><button type="button" disabled={!busy} onClick={()=>{if(active.current)finish(active.current,'REPORT_CANCELLED: Report stopped; no partial file.');}}>Cancel report</button><button type="button" disabled={busy||!visible} onClick={download}>Download printable HTML</button></div><p role="status" aria-live="polite" data-testid="print-report-status">{ready&&!visible?'SOURCE_CHANGED: Report stale; generate again.':message}</p>
 {visible&&<div data-testid="print-report-result"><dl><dt>Revision</dt><dd>{visible.revisionId}</dd><dt>Semantic digest</dt><dd><code>{visible.semanticDigest}</code></dd><dt>Bundle digest</dt><dd><code>{visible.bundleDigest}</code></dd><dt>HTML SHA-256</dt><dd><code data-testid="print-report-digest">{visible.digest}</code></dd></dl><p>{visible.threats} threats · {visible.reviews} retained review decisions</p></div>}
 </section>;
}

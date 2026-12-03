import {useEffect,useRef,useState} from 'react';
import type {EngineState} from '../engine/client';
import {createDiagnosticLog,diagnosticDocument,safeCode} from '../lib/diagnostics.mjs';
import {probeStorage} from '../storage/readiness';
const initial={web:'WEB_UNAVAILABLE',crypto:'STORAGE_UNCHECKED',storage:'STORAGE_UNCHECKED',quota:'STORAGE_UNCHECKED'};
const phase=(state:EngineState)=>({ready:'ENGINE_READY',inspecting:'ENGINE_BUSY',stopped:'ENGINE_STOPPED',starting:'ENGINE_STARTING',failed:'ENGINE_FAILED'})[state.phase];
async function webProbe(){
 try{const response=await fetch('/readyz',{cache:'no-store',credentials:'omit',redirect:'error',signal:AbortSignal.timeout(3000)});if(!response.ok)return 'WEB_UNAVAILABLE';const result=await response.json();return result?.scope==='web-shell'&&result.status==='ready'&&result.engineReady===false?'WEB_READY':'WEB_UNAVAILABLE';}catch{return 'WEB_UNAVAILABLE';}
}
async function cryptoProbe(){
 try{const result=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode('abc'))),x=>x.toString(16).padStart(2,'0')).join('');return result==='ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'?'PROVIDER_READY':'PROVIDER_UNAVAILABLE';}catch{return 'PROVIDER_UNAVAILABLE';}
}
export function Diagnostics({engine}:{engine:EngineState}){
 const [snapshot,setSnapshot]=useState(initial),[checked,setChecked]=useState(false),[busy,setBusy]=useState(false);
 const log=useRef(createDiagnosticLog()),current=useRef(0),running=useRef(false);
 const engineCode=phase(engine);
 useEffect(()=>{log.current.record(engineCode);},[engineCode]);
 useEffect(()=>()=>{current.current++;running.current=false;},[]);
 async function check(){
  if(running.current)return;running.current=true;const id=++current.current;setBusy(true);setChecked(false);
  let timer:ReturnType<typeof setTimeout>|undefined;
  try{
   const values=await Promise.race([Promise.all([webProbe(),cryptoProbe(),probeStorage()]).then(([web,crypto,local])=>({web,crypto,...local})),new Promise<typeof initial>(resolve=>{timer=setTimeout(()=>resolve({web:'CHECK_TIMEOUT',crypto:'CHECK_TIMEOUT',storage:'CHECK_TIMEOUT',quota:'CHECK_TIMEOUT'}),15000);})]);
   if(current.current!==id)return;
   const clean={web:safeCode(values.web),crypto:safeCode(values.crypto),storage:safeCode(values.storage),quota:safeCode(values.quota)};
   for(const value of Object.values(clean))log.current.record(value);setSnapshot(clean);setChecked(true);
  }catch{if(current.current===id){log.current.record('CHECK_FAILED');setSnapshot({web:'CHECK_FAILED',crypto:'CHECK_FAILED',storage:'CHECK_FAILED',quota:'CHECK_FAILED'});setChecked(true);}}
  finally{if(timer!==undefined)clearTimeout(timer);if(current.current===id){running.current=false;setBusy(false);}}
 }
 const download=()=>{const text=JSON.stringify(diagnosticDocument({...snapshot,engine:engineCode},log.current),null,2);const url=URL.createObjectURL(new Blob([text],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='riskweft-diagnostics.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
 return <section aria-label="Runtime diagnostics" className="preview"><h3>Runtime readiness and diagnostics</h3><p>Web delivery, the current topology worker, cryptography, verified local revision reads and quota estimation are separate. Checks are snapshots, not a write guarantee or private identity authorization. No telemetry or project content is sent.</p><p>Server engine and private identity are disabled. Offline shell readiness is reported separately below. The worker health handshake does not certify every evaluation or release gate.</p><p>Engine: <output data-testid="diagnostic-engine">{engineCode}</output></p><p>Web delivery: <output data-testid="diagnostic-web">{checked?snapshot.web:'NOT_CHECKED'}</output></p><p>Cryptography: <output data-testid="diagnostic-crypto">{checked?snapshot.crypto:'NOT_CHECKED'}</output></p><p>Authoritative revision read: <output data-testid="diagnostic-storage">{checked?snapshot.storage:'NOT_CHECKED'}</output></p><p>Quota probe: <output data-testid="diagnostic-quota">{checked?snapshot.quota:'NOT_CHECKED'}</output></p><p role="status" data-testid="diagnostic-status">{busy?'Checking providers and local revision integrity.':checked?'Readiness snapshot complete. Recheck after changes; saved records were not changed.':'Run an explicit local check. The check may initialize an empty IndexedDB store in a fresh profile.'}</p><div className="filters"><button type="button" disabled={busy} onClick={()=>void check()}>Check runtime readiness</button><button type="button" disabled={busy||!checked} onClick={download}>Download redacted diagnostics</button></div></section>;
}

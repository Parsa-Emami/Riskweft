import {useEffect,useRef,useState} from 'react';
export function Offline(){
 const [status,setStatus]=useState('Offline installation not enabled.'),[busy,setBusy]=useState(false),[installed,setInstalled]=useState(false),[waiting,setWaiting]=useState(false),[prompt,setPrompt]=useState<Event|null>(null);
 const registration=useRef<ServiceWorkerRegistration|null>(null),alive=useRef(true),unwatch=useRef<()=>void>(()=>{}),requestId=useRef(0);
 async function inspect(reg:ServiceWorkerRegistration,repair=false){
  registration.current=reg;if(!alive.current)return;const id=++requestId.current;
  setWaiting(!!reg.waiting);
  const controller=navigator.serviceWorker.controller;
  if(!controller){setInstalled(false);setStatus(reg.installing?'Preparing offline shell.':'Offline shell not yet controlling this page. Reconnect and reload.');return;}
  const channel=new MessageChannel();
  const result=await new Promise<boolean>(resolve=>{const timer=setTimeout(()=>{channel.port1.close();resolve(false);},10000);channel.port1.onmessage=e=>{clearTimeout(timer);channel.port1.close();resolve(e.data?.kind==='riskweft-shell'&&/^[a-f0-9]{64}$/.test(e.data.version)&&e.data.ready===true);};controller.postMessage(repair?'RISKWEFT_SHELL_REPAIR':'RISKWEFT_SHELL_STATUS',[channel.port2]);});
  if(alive.current&&requestId.current===id){setInstalled(result);setStatus(result?'Offline shell ready. Local data remains in IndexedDB.':'OFFLINE_UNAVAILABLE: Installed shell incomplete or unavailable. Reconnect and repair.');}
 }
 function watch(reg:ServiceWorkerRegistration){
  unwatch.current();registration.current=reg;
  const update=()=>{const worker=reg.installing;if(worker)worker.addEventListener('statechange',()=>void inspect(reg));void inspect(reg);};
  reg.addEventListener('updatefound',update);unwatch.current=()=>reg.removeEventListener('updatefound',update);update();
 }
 useEffect(()=>{
  alive.current=true;const service=navigator.serviceWorker;if(!service)return()=>{alive.current=false;};
  const handle=()=>{if(registration.current)void inspect(registration.current);};
  const onPrompt=(e:Event)=>{e.preventDefault();setPrompt(e);};
  window.addEventListener('beforeinstallprompt',onPrompt);service.addEventListener('controllerchange',handle);
  service.getRegistration('/').then(reg=>{if(!reg||!alive.current)return;watch(reg);}).catch(()=>{if(alive.current)setStatus('OFFLINE_UNAVAILABLE: Cannot inspect installed shell.');});
  return()=>{alive.current=false;requestId.current++;unwatch.current();window.removeEventListener('beforeinstallprompt',onPrompt);service.removeEventListener('controllerchange',handle);};
 },[]);
 async function install(){
  if(!window.isSecureContext||!navigator.serviceWorker||!globalThis.caches){setStatus('OFFLINE_UNAVAILABLE: Secure origin, Service Worker and Cache Storage required.');return;}
  setBusy(true);setStatus('Preparing offline shell.');
  try{const reg=await navigator.serviceWorker.register('/sw.js',{scope:'/',updateViaCache:'none'});watch(reg);
   const worker=reg.installing??reg.waiting??reg.active;if(!worker)throw Error('No worker');
   if(worker.state!=='activated'&&worker.state!=='installed')await new Promise<void>((resolve,reject)=>{const timer=setTimeout(()=>{worker.removeEventListener('statechange',change);reject(Error('Install deadline'));},30000);const change=()=>{if(['activated','installed','redundant'].includes(worker.state)){clearTimeout(timer);worker.removeEventListener('statechange',change);worker.state==='redundant'?reject(Error('Install failed')):resolve();}};worker.addEventListener('statechange',change);change();});
   if(worker.state==='redundant')throw Error('Install failed');await inspect(reg,true);
  }catch{if(alive.current)setStatus('OFFLINE_UNAVAILABLE: Shell installation failed. Reconnect and retry; saved revisions are unchanged.');}
  finally{if(alive.current)setBusy(false);}
 }
 return <section aria-label="Offline application" className="panel"><h2>Offline application</h2><p>Install a verified static shell for offline editing. No project records, uploads or API responses are cached. Save your draft explicitly. Browser storage clearing can remove local data.</p><p role="status" data-testid="offline-status">{status}</p><div className="filters"><button disabled={busy} onClick={()=>void install()}>{registration.current?'Repair or check offline shell':'Enable offline shell'}</button><button disabled={!prompt||!installed} onClick={()=>{const p=prompt as (Event&{prompt:()=>Promise<unknown>})|null;setPrompt(null);if(p)void p.prompt().catch(()=>setStatus('OFFLINE_UNAVAILABLE: Browser install prompt unavailable.'));}}>Install application</button><button disabled={!installed||busy} onClick={()=>{void registration.current?.update().then(()=>{if(registration.current)void inspect(registration.current);}).catch(()=>setStatus('OFFLINE_UNAVAILABLE: Update check failed; current shell retained.'));}}>Check offline update</button></div>{waiting&&<p data-testid="offline-update">Update ready. Save work, close all RiskWeft tabs and reopen to activate safely.</p>}<p>Use the browser install menu when available. Installed shell upgrades wait for existing tabs to close; they do not delete revisions.</p></section>;
}

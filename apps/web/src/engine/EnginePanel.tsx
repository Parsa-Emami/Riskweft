import {Diagnostics} from '../pages/Diagnostics';
import { useEffect, useRef, useState } from 'react';
import { EngineClient, type EngineState } from './client';
import { EvaluationPanel } from './EvaluationPanel';
import { StridePanel } from './StridePanel';
import { RulePanel } from './RulePanel';
import { ImportPanel } from './ImportPanel';
import { Canvas } from '../components/Canvas';
import { Editor } from '../pages/Editor';
import { StoragePanel } from '../storage/StoragePanel';
import sample from '../../../../tests/fixtures/riskweft/C03/positive.json';

const initial: EngineState = {phase:'stopped',health:null,projection:null,semanticHash:null,message:'Local worker stopped.',lifecycleError:null};
export function EnginePanel() {
  const [state,setState]=useState<EngineState>(initial);
  const [input,setDraft]=useState(JSON.stringify(sample,null,2));
  const draftEpoch=useRef(0);
  const [evaluationPack,setEvaluationPack]=useState<string|null>(null);
  const [componentSelection,setComponentSelection]=useState(''),[flowSelection,setFlowSelection]=useState('');
  const setInput=(text:string)=>{draftEpoch.current++;setDraft(text);};
  const client=useRef<EngineClient|null>(null);
  const [inspectedInput,setInspectedInput]=useState<string|null>(null);
  const inspect=(text:string)=>{if(state.phase==='ready'){setInspectedInput(text);client.current?.inspect(text);}};
  const applyDraft=(text:string,epoch:number)=>{if(draftEpoch.current!==epoch)return false;setInput(text);inspect(text);return true;};
  useEffect(()=>{
    const engine=new EngineClient(setState);client.current=engine;engine.start();
    return()=>{engine.dispose();client.current=null;};
  },[]);
  return <section className="panel" aria-label="Local engine">
    <div className="eyebrow">Browser-local runtime · C18</div>
    <h2>Architecture topology inspection</h2>
    <p>Run the local TypeScript worker on a bounded version 1 architecture revision with typed components, flows and trust boundaries. Inspection is separate from explicit local storage; this is not a security assessment.</p>
    <p aria-live="polite" data-testid="engine-state">{state.phase}: {state.message}</p>
    {state.lifecycleError&&<p className="muted" data-testid="engine-error-code">{state.lifecycleError.code}</p>}
    {state.health&&<p data-testid="engine-version" className="muted">Engine {state.health.version} · protocol {state.health.protocol} · core not ready</p>}
    <div className="filters"><button type="button" onClick={()=>client.current?.start()} disabled={state.phase==='starting'||state.phase==='inspecting'||state.phase==='ready'}>Start engine</button><button type="button" onClick={()=>client.current?.stop()} disabled={state.phase==='stopped'}>Stop engine</button></div>
    <label htmlFor="engine-input">Bootstrap architecture revision JSON</label>
    <textarea id="engine-input" rows={7} value={input} onChange={event=>setInput(event.target.value)} style={{display:'block',width:'100%',boxSizing:'border-box',marginBlock:'0.75rem'}} />
    <div className="filters"><button type="button" onClick={()=>setInput(JSON.stringify(sample,null,2))}>Load synthetic revision</button><button type="button" onClick={()=>inspect(input)} disabled={state.phase!=='ready'}>Inspect revision</button></div>
    <ImportPanel epoch={()=>draftEpoch.current} apply={text=>{setInput(text);inspect(text);}}/>
    <p><a className="editor-skip" href="#architecture-editor-heading" onClick={event=>{event.preventDefault();document.getElementById('architecture-editor-heading')?.focus();}}>Skip diagram to table editor</a></p>
    <Canvas input={input} epoch={draftEpoch.current} engineReady={state.phase==='ready'} apply={applyDraft} componentSelection={componentSelection} flowSelection={flowSelection} selectComponent={setComponentSelection} selectFlow={setFlowSelection}/>
    <Editor input={input} epoch={draftEpoch.current} engineReady={state.phase==='ready'} apply={applyDraft} componentSelection={componentSelection} flowSelection={flowSelection} selectComponent={setComponentSelection} selectFlow={setFlowSelection}/>
    <RulePanel input={input} epoch={draftEpoch.current} apply={applyDraft} onCompiled={setEvaluationPack}/>
    <StridePanel input={input} epoch={()=>draftEpoch.current}/>
    <EvaluationPanel input={input} epoch={()=>draftEpoch.current} packText={evaluationPack} selectFlow={setFlowSelection}/>
    <Diagnostics engine={state}/>
    <StoragePanel input={input} epoch={()=>draftEpoch.current} restore={text=>{setInput(text);inspect(text);}}/>
    {state.semanticHash&&state.projection&&inspectedInput===input&&<p className="muted" data-testid="semantic-hash">{state.semanticHash.algorithm}: <code>{state.semanticHash.digest}</code></p>}
    {state.projection&&inspectedInput===input&&<div className="preview" aria-label="Topology result" data-testid="topology-result">
      <h3>{state.projection.revision_id}</h3>
      <p>Project: {state.projection.project_id}</p>
      <p>{state.projection.counts.components} components · {state.projection.counts.flows} flows · {state.projection.counts.boundaries} boundaries</p>
      <p>Crossing flows: {state.projection.crossing_flow_ids.join(', ')||'None'}</p>
    </div>}
  </section>;
}

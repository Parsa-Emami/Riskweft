import {useMemo,useState,type FormEvent} from 'react';
import {applyEditorCommand,readDraft,type EditorCommand} from '../../../../packages/domain/src/editor.ts';
import {LIMITS,type ArchitectureComponent,type ArchitectureFlow,type ComponentKind} from '../../../../packages/domain/src/contracts.ts';
type Props={input:string;epoch:number;apply:(text:string,expectedEpoch:number)=>boolean;engineReady:boolean;componentSelection:string;flowSelection:string;selectComponent:(id:string)=>void;selectFlow:(id:string)=>void};
const get=(data:FormData,name:string)=>String(data.get(name)??'');
const optional=(data:FormData,name:string)=>{const value=get(data,name);return value===''?{}:{[name]:value};};
const kinds:ComponentKind[]=['external-actor','process','data-store'];
export function Editor({input,epoch,apply,engineReady,componentSelection,flowSelection,selectComponent:setComponentSelection,selectFlow:setFlowSelection}:Props){
  const parsed=useMemo(()=>readDraft(input),[input]);
  const [notice,setNotice]=useState<{epoch:number;text:string;error:boolean}|null>(null);
  const revision=parsed.ok?parsed.revision:null;
  const component=revision?.components.find(row=>row.id===componentSelection);
  const flow=revision?.flows.find(row=>row.id===flowSelection);
  const currentNotice=notice?.epoch===epoch?notice:null;
  const execute=(command:EditorCommand)=>{
    const result=applyEditorCommand(input,command);
    if(!result.ok){setNotice({epoch,text:result.code+': '+result.message,error:true});return false;}
    if(!apply(result.text,epoch)){setNotice({epoch,text:'DRAFT_CHANGED: Draft changed; retry against the current model.',error:true});return false;}
    setNotice({epoch:epoch+1,text:'Draft updated. Accepted history unchanged.',error:false});return true;
  };
  const submitComponent=(event:FormEvent<HTMLFormElement>)=>{
    event.preventDefault();const data=new FormData(event.currentTarget);
    const next:ArchitectureComponent={id:get(data,'id'),kind:get(data,'kind') as ComponentKind,boundary_id:get(data,'boundary_id')||null,...optional(data,'name'),...optional(data,'owner')};
    if(execute(component?{type:'component.update',id:component.id,component:next}:{type:'component.create',component:next}))setComponentSelection(next.id);
  };
  const submitFlow=(event:FormEvent<HTMLFormElement>)=>{
    event.preventDefault();const data=new FormData(event.currentTarget);
    const next:ArchitectureFlow={id:get(data,'id'),source_id:get(data,'source_id'),target_id:get(data,'target_id'),...optional(data,'protocol'),...optional(data,'authentication'),...optional(data,'data_classification')};
    if(execute(flow?{type:'flow.update',id:flow.id,flow:next}:{type:'flow.create',flow:next}))setFlowSelection(next.id);
  };
  return <section aria-label="Architecture editor" className="preview architecture-editor">
    <h3>Architecture editor</h3>
    <p>Manage the current draft without editing JSON. Changes never write accepted history automatically. Inspect the draft for its semantic hash; assign a new revision ID before committing an already accepted revision.</p>
    {!engineReady&&<p className="muted" role="status" data-testid="editor-engine-status">Topology Worker not ready. Local draft editing is available; inspection and fresh hash require a ready Worker.</p>}
    <p role="status" aria-live="polite" className={currentNotice?.error?'error':'muted'} data-testid="editor-status">{currentNotice?.text??(parsed.ok?'Ready to edit draft.':parsed.code+': '+parsed.message+' Correct or import valid JSON before editing.')}</p>
    {revision&&<>
      <form key={'revision-'+epoch} className="editor-form" onSubmit={event=>{event.preventDefault();execute({type:'revision.rename',id:get(new FormData(event.currentTarget),'revision_id')});}} noValidate>
        <label>Draft revision ID<input name="revision_id" defaultValue={revision.revision_id} maxLength={64}/></label>
        <div className="editor-actions"><button type="submit">Set revision ID</button><button type="button" onClick={()=>{try{execute({type:'revision.rename',id:'revision-'+crypto.randomUUID()});}catch{setNotice({epoch,text:'HASH_UNAVAILABLE: Secure revision ID generation unavailable. Enter an ID manually.',error:true});}}}>Generate new revision ID</button></div>
      </form>
      <div className="editor-grid">
        <section aria-label="Components" className="editor-card">
          <h4>Components <span className="muted">{revision.components.length}/{LIMITS.components}</span></h4>
          <label>Choose component<select value={component?.id??''} onChange={event=>setComponentSelection(event.target.value)}><option value="">New component</option>{revision.components.map(row=><option key={row.id} value={row.id}>{row.id} · {row.name??row.kind}</option>)}</select></label>
          {revision.components.length===0&&<p>No components. Create the first component.</p>}
          <form key={'component-'+epoch+'-'+(component?.id??'')} className="editor-form" onSubmit={submitComponent} noValidate>
            <label>Component ID<input name="id" defaultValue={component?.id??''} maxLength={64}/></label>
            <label>Component kind<select name="kind" defaultValue={component?.kind??'process'}>{kinds.map(kind=><option key={kind} value={kind}>{kind}</option>)}</select></label>
            <label>Component name<input name="name" defaultValue={component?.name??''} maxLength={128}/></label>
            <label>Component owner<input name="owner" defaultValue={component?.owner??''} maxLength={128}/></label>
            <label>Trust boundary<select name="boundary_id" defaultValue={component?.boundary_id??''}><option value="">Outside all boundaries</option>{revision.trust_boundaries.map(row=><option key={row.id} value={row.id}>{row.id} · {row.name??row.id}</option>)}</select></label>
            <div className="editor-actions"><button type="submit">{component?'Update component':'Create component'}</button>{component&&<><button type="button" onClick={()=>setComponentSelection('')}>New component</button><button type="button" className="editor-secondary" onClick={()=>{if(execute({type:'component.delete',id:component.id}))setComponentSelection('');}}>Delete component</button></>}</div>
          </form>
          {component&&<p className="muted">Dependent flows: {revision.flows.filter(row=>row.source_id===component.id||row.target_id===component.id).map(row=>row.id).join(', ')||'None'}. Reassign or delete them before deleting the component.</p>}
          <div className="editor-table" tabIndex={0} role="region" aria-label="Component table"><table><caption>Current components</caption><thead><tr><th scope="col">ID</th><th scope="col">Kind</th><th scope="col">Boundary</th></tr></thead><tbody>{revision.components.map(row=><tr key={row.id}><td>{row.id}</td><td>{row.kind}</td><td>{row.boundary_id??'Outside'}</td></tr>)}</tbody></table></div>
        </section>
        <section aria-label="Data flows" className="editor-card">
          <h4>Data flows <span className="muted">{revision.flows.length}/{LIMITS.flows}</span></h4>
          <label>Choose flow<select value={flow?.id??''} onChange={event=>setFlowSelection(event.target.value)}><option value="">New flow</option>{revision.flows.map(row=><option key={row.id} value={row.id}>{row.id}</option>)}</select></label>
          {revision.flows.length===0&&<p>No data flows. Connect existing components.</p>}
          {revision.components.length===0&&<p className="muted">Create a component before creating a flow.</p>}
          <form key={'flow-'+epoch+'-'+(flow?.id??'')} className="editor-form" onSubmit={submitFlow} noValidate>
            <label>Flow ID<input name="id" defaultValue={flow?.id??''} maxLength={64}/></label>
            <label>Source component<select name="source_id" defaultValue={flow?.source_id??''}><option value="">Select source</option>{revision.components.map(row=><option key={row.id} value={row.id}>{row.id}</option>)}</select></label>
            <label>Target component<select name="target_id" defaultValue={flow?.target_id??''}><option value="">Select target</option>{revision.components.map(row=><option key={row.id} value={row.id}>{row.id}</option>)}</select></label>
            <label>Flow protocol<input name="protocol" defaultValue={flow?.protocol??''} maxLength={64}/></label>
            <label>Flow authentication<input name="authentication" defaultValue={flow?.authentication??''} maxLength={128}/></label>
            <label>Flow data classification<input name="data_classification" defaultValue={flow?.data_classification??''} maxLength={128}/></label>
            <div className="editor-actions"><button type="submit" disabled={!revision.components.length}>{flow?'Update flow':'Create flow'}</button>{flow&&<><button type="button" onClick={()=>setFlowSelection('')}>New flow</button><button type="button" className="editor-secondary" onClick={()=>{if(execute({type:'flow.delete',id:flow.id}))setFlowSelection('');}}>Delete flow</button></>}</div>
          </form>
          <div className="editor-table" tabIndex={0} role="region" aria-label="Flow table"><table><caption>Current data flows</caption><thead><tr><th scope="col">ID</th><th scope="col">Source</th><th scope="col">Target</th></tr></thead><tbody>{revision.flows.map(row=><tr key={row.id}><td>{row.id}</td><td>{row.source_id}</td><td>{row.target_id}</td></tr>)}</tbody></table></div>
        </section>
      </div>
    </>}
  </section>;
}

import {useMemo,useState,useRef,useId,type FormEvent,type KeyboardEvent} from 'react';
import {applyEditorCommand,readDraft,type EditorCommand} from '../../../../packages/domain/src/editor.ts';
import {EntityTable} from '../components/EntityTable';
import {projectDiagram,moveDiagramNode} from '../../../../packages/domain/src/diagram.ts';
import {LIMITS,type ArchitectureComponent,type ArchitectureFlow,type ComponentKind,type TrustBoundary} from '../../../../packages/domain/src/contracts.ts';
type Props={input:string;epoch:number;apply:(text:string,expectedEpoch:number)=>boolean;engineReady:boolean;componentSelection:string;flowSelection:string;selectComponent:(id:string)=>void;selectFlow:(id:string)=>void};
const get=(data:FormData,name:string)=>String(data.get(name)??'');
const optional=(data:FormData,name:string)=>{const value=get(data,name);return value===''?{}:{[name]:value};};
const kinds:ComponentKind[]=['external-actor','process','data-store'];
export function Editor({input,epoch,apply,engineReady,componentSelection,flowSelection,selectComponent:setComponentSelection,selectFlow:setFlowSelection}:Props){
  const parsed=useMemo(()=>readDraft(input),[input]);
  const componentChoice=useRef<HTMLSelectElement>(null),flowChoice=useRef<HTMLSelectElement>(null),boundaryChoice=useRef<HTMLSelectElement>(null),revisionChoice=useRef<HTMLInputElement>(null);
  const [boundarySelection,setBoundarySelection]=useState('');
  const errorId=useId(),helpId=useId();
  const [notice,setNotice]=useState<{epoch:number;text:string;error:boolean;group?:string;field?:string}|null>(null);
  const revision=parsed.ok?parsed.revision:null;
  const component=revision?.components.find(row=>row.id===componentSelection);
  const flow=revision?.flows.find(row=>row.id===flowSelection);
  const boundary=revision?.trust_boundaries.find(row=>row.id===boundarySelection);
  const diagram=useMemo(()=>revision?projectDiagram(revision):null,[revision]);
  const position=diagram?.nodes.find(row=>row.id===componentSelection);
  const currentNotice=notice?.epoch===epoch?notice:null;
  const invalid=(group:string,field:string)=>currentNotice?.error&&currentNotice.group===group&&currentNotice.field===field?true:undefined;
  const described=(group:string)=>currentNotice?.error&&currentNotice.group===group?errorId:undefined;
  const escapeTo=(event:KeyboardEvent<HTMLElement>,target:HTMLElement|null)=>{if(event.key==='Escape'){event.preventDefault();target?.focus();}};
  const choose=(id:string,select:(id:string)=>void,target:HTMLElement|null)=>{select(id);target?.focus();};
  const execute=(command:EditorCommand)=>{
    const group=command.type.split('.')[0];
    const result=applyEditorCommand(input,command);
    if(!result.ok){setNotice({epoch,text:result.code+': '+result.message,error:true,group,field:result.code==='DUPLICATE_ID'||result.code==='INVALID_COMMAND'?'id':undefined});return false;}
    if(!apply(result.text,epoch)){setNotice({epoch,text:'DRAFT_CHANGED: Draft changed; retry against the current model.',error:true,group});return false;}
    setNotice({epoch:epoch+1,text:'Draft updated. Accepted history unchanged.',error:false});return true;
  };
  const submitComponent=(event:FormEvent<HTMLFormElement>)=>{
    event.preventDefault();const data=new FormData(event.currentTarget);
    const next:ArchitectureComponent={id:get(data,'id'),kind:get(data,'kind') as ComponentKind,boundary_id:get(data,'boundary_id')||null,...optional(data,'name'),...optional(data,'owner')};
    if(execute(component?{type:'component.update',id:component.id,component:next}:{type:'component.create',component:next})){setComponentSelection(next.id);componentChoice.current?.focus();}
  };
  const submitFlow=(event:FormEvent<HTMLFormElement>)=>{
    event.preventDefault();const data=new FormData(event.currentTarget);
    const next:ArchitectureFlow={id:get(data,'id'),source_id:get(data,'source_id'),target_id:get(data,'target_id'),...optional(data,'protocol'),...optional(data,'authentication'),...optional(data,'data_classification')};
    if(execute(flow?{type:'flow.update',id:flow.id,flow:next}:{type:'flow.create',flow:next})){setFlowSelection(next.id);flowChoice.current?.focus();}
  };
  const submitBoundary=(event:FormEvent<HTMLFormElement>)=>{
    event.preventDefault();const data=new FormData(event.currentTarget);
    const next:TrustBoundary={id:get(data,'id'),...optional(data,'name'),...optional(data,'owner')};
    if(execute(boundary?{type:'boundary.update',id:boundary.id,boundary:next}:{type:'boundary.create',boundary:next})){setBoundarySelection(next.id);boundaryChoice.current?.focus();}
  };
  const move=(dx:number,dy:number)=>{
    if(!position)return;
    const result=moveDiagramNode(input,position.id,{x:position.x+dx,y:position.y+dy});
    if(!result.ok){setNotice({epoch,text:result.code+': '+result.message,error:true,group:'layout'});return;}
    if(!apply(result.text,epoch)){setNotice({epoch,text:'DRAFT_CHANGED: Newer draft retained.',error:true,group:'layout'});return;}
    setNotice({epoch:epoch+1,text:'Layout updated. Semantic model and accepted history unchanged.',error:false});
  };
  return <section aria-label="Architecture editor" className="preview architecture-editor">
    <h3 id="architecture-editor-heading" tabIndex={-1}>Architecture editor</h3>
    <p id={helpId} className="muted">Use Tab and Shift+Tab to navigate. Enter, Space or F2 on a table Edit button selects its row and moves focus to the selector; Tab enters the form. Escape in a form returns to its selector without submitting. Layout buttons do not change semantic facts.</p>
    <p>Manage the current draft without editing JSON. Changes never write accepted history automatically. Inspect the draft for its semantic hash; assign a new revision ID before committing an already accepted revision.</p>
    {!engineReady&&<p className="muted" role="status" data-testid="editor-engine-status">Topology Worker not ready. Local draft editing is available; inspection and fresh hash require a ready Worker.</p>}
    <p id={errorId} role={currentNotice?.error||!parsed.ok?'alert':'status'} aria-live={currentNotice?.error||!parsed.ok?'assertive':'polite'} aria-atomic="true" className={currentNotice?.error||!parsed.ok?'error':'muted'} data-testid="editor-status">{currentNotice?.text??(parsed.ok?'Ready to edit draft.':parsed.code+': '+parsed.message+' Correct or import valid JSON before editing.')}</p>
    {revision&&<>
      <form key={'revision-'+epoch} className="editor-form" onSubmit={event=>{event.preventDefault();if(execute({type:'revision.rename',id:get(new FormData(event.currentTarget),'revision_id')}))document.getElementById('architecture-editor-heading')?.focus();}} noValidate>
        <label>Draft revision ID<input ref={revisionChoice} aria-invalid={invalid('revision','id')} aria-describedby={described('revision')} name="revision_id" defaultValue={revision.revision_id} maxLength={64}/></label>
        <div className="editor-actions"><button type="submit">Set revision ID</button><button type="button" onClick={()=>{try{if(execute({type:'revision.rename',id:'revision-'+crypto.randomUUID()}))document.getElementById('architecture-editor-heading')?.focus();}catch{setNotice({epoch,text:'HASH_UNAVAILABLE: Secure revision ID generation unavailable. Enter an ID manually.',error:true});}}}>Generate new revision ID</button></div>
      </form>
      <div className="editor-grid">
        <section aria-label="Components" className="editor-card">
          <h4>Components <span className="muted">{revision.components.length}/{LIMITS.components}</span></h4>
          <EntityTable label="Component table" caption="Current components" columns={['Kind','Boundary']} rows={revision.components.map(row=>({id:row.id,cells:[row.kind,row.boundary_id??'Outside']}))} selected={component?.id??''} entity="component" onSelect={id=>choose(id,setComponentSelection,componentChoice.current)}/>
          <label>Choose component<select ref={componentChoice} aria-describedby={helpId} value={component?.id??''} onChange={event=>setComponentSelection(event.target.value)}><option value="">New component</option>{revision.components.map(row=><option key={row.id} value={row.id}>{row.id} · {row.name??row.kind}</option>)}</select></label>
          {revision.components.length===0&&<p>No components. Create the first component.</p>}
          <form key={'component-'+epoch+'-'+(component?.id??'')} className="editor-form" aria-label="Component form" aria-describedby={described('component')} onKeyDown={event=>escapeTo(event,componentChoice.current)} onSubmit={submitComponent} noValidate>
            <label>Component ID<input aria-invalid={invalid('component','id')} aria-describedby={described('component')} name="id" defaultValue={component?.id??''} maxLength={64}/></label>
            <label>Component kind<select name="kind" defaultValue={component?.kind??'process'}>{kinds.map(kind=><option key={kind} value={kind}>{kind}</option>)}</select></label>
            <label>Component name<input name="name" defaultValue={component?.name??''} maxLength={128}/></label>
            <label>Component owner<input name="owner" defaultValue={component?.owner??''} maxLength={128}/></label>
            <label>Trust boundary<select name="boundary_id" defaultValue={component?.boundary_id??''}><option value="">Outside all boundaries</option>{revision.trust_boundaries.map(row=><option key={row.id} value={row.id}>{row.id} · {row.name??row.id}</option>)}</select></label>
            <div className="editor-actions"><button type="submit">{component?'Update component':'Create component'}</button>{component&&<><button type="button" onClick={()=>choose('',setComponentSelection,componentChoice.current)}>New component</button><button type="button" className="editor-secondary" onClick={()=>{if(execute({type:'component.delete',id:component.id}))choose('',setComponentSelection,componentChoice.current);}}>Delete component</button></>}</div>
          </form>
          {component&&<p className="muted">Dependent flows: {revision.flows.filter(row=>row.source_id===component.id||row.target_id===component.id).map(row=>row.id).join(', ')||'None'}. Reassign or delete them before deleting the component.</p>}
          {position&&<fieldset className="table-layout" aria-describedby={described('layout')}><legend>Component layout</legend><p className="muted">Current position: {position.x}, {position.y}</p><div className="editor-actions"><button type="button" onClick={()=>move(-10,0)}>Move component left</button><button type="button" onClick={()=>move(10,0)}>Move component right</button><button type="button" onClick={()=>move(0,-10)}>Move component up</button><button type="button" onClick={()=>move(0,10)}>Move component down</button></div></fieldset>}
        </section>
        <section aria-label="Data flows" className="editor-card">
          <h4>Data flows <span className="muted">{revision.flows.length}/{LIMITS.flows}</span></h4>
          <EntityTable label="Flow table" caption="Current data flows" columns={['Source','Target']} rows={revision.flows.map(row=>({id:row.id,cells:[row.source_id,row.target_id]}))} selected={flow?.id??''} entity="flow" onSelect={id=>choose(id,setFlowSelection,flowChoice.current)}/>
          <label>Choose flow<select ref={flowChoice} aria-describedby={helpId} value={flow?.id??''} onChange={event=>setFlowSelection(event.target.value)}><option value="">New flow</option>{revision.flows.map(row=><option key={row.id} value={row.id}>{row.id}</option>)}</select></label>
          {revision.flows.length===0&&<p>No data flows. Connect existing components.</p>}
          {revision.components.length===0&&<p className="muted">Create a component before creating a flow.</p>}
          <form key={'flow-'+epoch+'-'+(flow?.id??'')} className="editor-form" aria-label="Flow form" aria-describedby={described('flow')} onKeyDown={event=>escapeTo(event,flowChoice.current)} onSubmit={submitFlow} noValidate>
            <label>Flow ID<input aria-invalid={invalid('flow','id')} aria-describedby={described('flow')} name="id" defaultValue={flow?.id??''} maxLength={64}/></label>
            <label>Source component<select name="source_id" defaultValue={flow?.source_id??''}><option value="">Select source</option>{revision.components.map(row=><option key={row.id} value={row.id}>{row.id}</option>)}</select></label>
            <label>Target component<select name="target_id" defaultValue={flow?.target_id??''}><option value="">Select target</option>{revision.components.map(row=><option key={row.id} value={row.id}>{row.id}</option>)}</select></label>
            <label>Flow protocol<input name="protocol" defaultValue={flow?.protocol??''} maxLength={64}/></label>
            <label>Flow authentication<input name="authentication" defaultValue={flow?.authentication??''} maxLength={128}/></label>
            <label>Flow data classification<input name="data_classification" defaultValue={flow?.data_classification??''} maxLength={128}/></label>
            <div className="editor-actions"><button type="submit" disabled={!revision.components.length}>{flow?'Update flow':'Create flow'}</button>{flow&&<><button type="button" onClick={()=>choose('',setFlowSelection,flowChoice.current)}>New flow</button><button type="button" className="editor-secondary" onClick={()=>{if(execute({type:'flow.delete',id:flow.id}))choose('',setFlowSelection,flowChoice.current);}}>Delete flow</button></>}</div>
          </form>
          
        </section>
      </div>
      <section aria-label="Trust boundaries" className="editor-card boundary-editor">
        <h4>Trust boundaries <span className="muted">{revision.trust_boundaries.length}/{LIMITS.boundaries}</span></h4>
        <EntityTable label="Boundary table" caption="Current trust boundaries" columns={['Name','Members']} rows={revision.trust_boundaries.map(row=>({id:row.id,cells:[row.name??row.id,revision.components.filter(c=>c.boundary_id===row.id).map(c=>c.id).join(', ')||'None']}))} selected={boundary?.id??''} entity="boundary" onSelect={id=>choose(id,setBoundarySelection,boundaryChoice.current)}/>
        <label>Choose boundary<select ref={boundaryChoice} aria-describedby={helpId} value={boundary?.id??''} onChange={event=>setBoundarySelection(event.target.value)}><option value="">New boundary</option>{revision.trust_boundaries.map(row=><option key={row.id} value={row.id}>{row.id}</option>)}</select></label>
        {revision.trust_boundaries.length===0&&<p>No trust boundaries. Create one to assign membership.</p>}
        <form key={'boundary-'+epoch+'-'+(boundary?.id??'')} className="editor-form" aria-label="Boundary form" aria-describedby={described('boundary')} onKeyDown={event=>escapeTo(event,boundaryChoice.current)} onSubmit={submitBoundary} noValidate>
          <label>Boundary ID<input aria-invalid={invalid('boundary','id')} aria-describedby={described('boundary')} name="id" defaultValue={boundary?.id??''} maxLength={64}/></label>
          <label>Boundary name<input name="name" defaultValue={boundary?.name??''} maxLength={128}/></label>
          <label>Boundary owner<input name="owner" defaultValue={boundary?.owner??''} maxLength={128}/></label>
          <div className="editor-actions"><button type="submit">{boundary?'Update boundary':'Create boundary'}</button>{boundary&&<><button type="button" onClick={()=>choose('',setBoundarySelection,boundaryChoice.current)}>New boundary</button><button type="button" className="editor-secondary" onClick={()=>{if(execute({type:'boundary.delete',id:boundary.id}))choose('',setBoundarySelection,boundaryChoice.current);}}>Delete boundary</button></>}</div>
        </form>
        {boundary&&<p className="muted">Reassign all members in the component form before deleting this boundary. Renaming updates member references automatically.</p>}
      </section>
    </>}
  </section>;
}

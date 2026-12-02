import {useEffect,useMemo,useRef,useState,useId,type PointerEvent,type KeyboardEvent} from 'react';
import {readDraft} from '../../../../packages/domain/src/editor.ts';
import {projectDiagram,moveDiagramNode,NODE_WIDTH,NODE_HEIGHT,COORD_LIMIT,type Point,type Box,type DiagramNode} from '../../../../packages/domain/src/diagram.ts';

type Props={input:string;epoch:number;apply:(text:string,epoch:number)=>boolean;engineReady:boolean;componentSelection:string;flowSelection:string;selectComponent:(id:string)=>void;selectFlow:(id:string)=>void};
type Gesture={pointer:number;epoch:number;start:Point;view:Box;inverse:DOMMatrix;id:string|null;origin:Point;current:Point;moved:boolean};
const clamp=(n:number)=>Math.max(-COORD_LIMIT,Math.min(COORD_LIMIT,Math.round(n)));
const short=(s:string,max=13)=>Array.from(s).length>max?Array.from(s).slice(0,max-1).join('')+'…':s;
function fit(box:Box):Box{
  const width=Math.max(360,box.width,box.height*1.65),height=width/1.65;
  return {x:box.x+(box.width-width)/2,y:box.y+(box.height-height)/2,width,height};
}
export function Canvas({input,epoch,apply,engineReady,componentSelection,flowSelection,selectComponent,selectFlow}:Props){
  const parsed=useMemo(()=>readDraft(input),[input]);
  const revision=parsed.ok?parsed.revision:null;
  const base=useMemo(()=>revision?projectDiagram(revision):null,[revision]);
  const [camera,setCamera]=useState<{key:string;box:Box}|null>(null);
  const [preview,setPreview]=useState<{epoch:number;id:string;point:Point}|null>(null);
  const [message,setMessage]=useState('Layout is a projection; accepted history is unchanged.');
  const gesture=useRef<Gesture|null>(null),svg=useRef<SVGSVGElement|null>(null),marker=useId().replaceAll(':','');
  const diagram=revision&&preview?.epoch===epoch?projectDiagram(revision,preview):base;
  const key=revision?revision.project_id+'|'+revision.revision_id:'';
  const view=camera?.key===key?camera.box:fit(base?.bounds??{x:0,y:0,width:360,height:220});
  const selected=diagram?.nodes.find(n=>n.id===componentSelection);
  const selectedFlow=diagram?.edges.find(e=>e.id===flowSelection);
  const setView=(box:Box)=>setCamera({key,box});
  useEffect(()=>{
    const g=gesture.current;
    if(!g||g.epoch===epoch)return;
    gesture.current=null;setPreview(null);
    if(svg.current?.hasPointerCapture(g.pointer))svg.current.releasePointerCapture(g.pointer);
    setMessage('DRAFT_CHANGED: Layout gesture cancelled; newer draft retained.');
  },[epoch]);
  const selectNode=(id:string)=>{selectComponent(id);selectFlow('');};
  const selectEdge=(id:string)=>{selectFlow(id);selectComponent('');};
  const toPoint=(clientX:number,clientY:number):Point|null=>{
    const matrix=svg.current?.getScreenCTM();if(!matrix)return null;
    try{const p=new DOMPoint(clientX,clientY).matrixTransform(matrix.inverse());return Number.isFinite(p.x)&&Number.isFinite(p.y)?{x:p.x,y:p.y}:null;}catch{return null;}
  };
  const commit=(id:string,point:Point,expected:number)=>{
    if(expected!==epoch){setMessage('DRAFT_CHANGED: Layout gesture cancelled; newer draft retained.');return;}
    const result=moveDiagramNode(input,id,{x:clamp(point.x),y:clamp(point.y)});
    if(!result.ok){setMessage(result.code+': '+result.message);return;}
    if(!apply(result.text,expected)){setMessage('DRAFT_CHANGED: Newer draft retained.');return;}
    setMessage('Layout updated. Semantic model and accepted history unchanged.');
  };
  const start=(event:PointerEvent<SVGElement>,node:DiagramNode|null)=>{
    if(event.button!==0||!event.isPrimary||gesture.current)return;
    const point=toPoint(event.clientX,event.clientY);const matrix=svg.current?.getScreenCTM();if(!point||!svg.current||!matrix)return;
    event.preventDefault();event.stopPropagation();
    if(node){selectNode(node.id);event.currentTarget.focus();}
    let inverse:DOMMatrix;try{inverse=matrix.inverse();svg.current.setPointerCapture(event.pointerId);}catch{return;}
    setView(view);
    gesture.current={pointer:event.pointerId,epoch,start:point,view,inverse,id:node?.id??null,origin:node?{x:node.x,y:node.y}:point,current:node?{x:node.x,y:node.y}:point,moved:false};
  };
  const move=(event:PointerEvent<SVGSVGElement>)=>{
    const g=gesture.current;if(!g||g.pointer!==event.pointerId||g.epoch!==epoch)return;
    const rect=svg.current?.getBoundingClientRect();if(!rect||rect.width<=0||rect.height<=0)return;
    const p=new DOMPoint(event.clientX,event.clientY).matrixTransform(g.inverse);if(!Number.isFinite(p.x)||!Number.isFinite(p.y))return;
    if(g.id){
      const next={x:clamp(g.origin.x+p.x-g.start.x),y:clamp(g.origin.y+p.y-g.start.y)};
      g.moved=g.moved||Math.abs(next.x-g.origin.x)+Math.abs(next.y-g.origin.y)>2;g.current=next;
      if(g.moved)setPreview({epoch,id:g.id,point:next});
    }else{
      const dx=p.x-g.start.x,dy=p.y-g.start.y;
      setView({...g.view,x:g.view.x-dx,y:g.view.y-dy});g.moved=true;
    }
  };
  const end=(event:PointerEvent<SVGSVGElement>,cancel=false)=>{
    const g=gesture.current;if(!g||g.pointer!==event.pointerId)return;
    gesture.current=null;setPreview(null);
    if(svg.current?.hasPointerCapture(event.pointerId))svg.current.releasePointerCapture(event.pointerId);
    if(cancel||g.epoch!==epoch){setMessage('Layout gesture cancelled; draft unchanged.');return;}
    if(g.id&&g.moved)commit(g.id,g.current,g.epoch);
  };
  const cancelGesture=()=>{
    const g=gesture.current;if(!g)return;
    gesture.current=null;setPreview(null);
    if(svg.current?.hasPointerCapture(g.pointer))svg.current.releasePointerCapture(g.pointer);
    setMessage('Layout gesture cancelled; draft unchanged.');
  };
  const keyboard=(event:KeyboardEvent<SVGGElement>,node:DiagramNode)=>{
    const moves:Record<string,Point>={ArrowLeft:{x:-10,y:0},ArrowRight:{x:10,y:0},ArrowUp:{x:0,y:-10},ArrowDown:{x:0,y:10}};
    if(event.key==='Enter'||event.key===' '){event.preventDefault();selectNode(node.id);}
    else if(Object.hasOwn(moves,event.key)){event.preventDefault();selectNode(node.id);const delta=moves[event.key];commit(node.id,{x:node.x+delta.x,y:node.y+delta.y},epoch);}
  };
  const zoom=(factor:number)=>{
    const width=Math.min(4000000,Math.max(100,view.width*factor)),height=width/1.65;
    setView({x:view.x+(view.width-width)/2,y:view.y+(view.height-height)/2,width,height});
  };
  return <section aria-label="Architecture diagram" className="preview diagram-panel">
    <h3>Architecture diagram</h3>
    <p>Drag a component or use arrow keys on its focused node. Drag the background to pan; use zoom and fit controls. Dashed arrows cross trust boundaries. Membership comes from the model, never from geometric containment.</p>
    {!engineReady&&<p className="muted" data-testid="diagram-engine-status">Topology Worker not ready. Diagram is a local projection; fresh hash requires a ready Worker.</p>}
    <p role="status" aria-live="polite" data-testid="diagram-status">{parsed.ok?message:parsed.code+': '+parsed.message+' Correct or import a valid draft.'}</p>
    {diagram&&<>
      <div className="diagram-toolbar">
        <button type="button" onClick={()=>zoom(0.8)}>Zoom in</button><button type="button" onClick={()=>zoom(1.25)}>Zoom out</button><button type="button" onClick={()=>setView(fit(base!.bounds))}>Fit diagram</button>
        <button type="button" onClick={()=>setView({...view,x:view.x-view.width*.15})}>Pan left</button><button type="button" onClick={()=>setView({...view,x:view.x+view.width*.15})}>Pan right</button><button type="button" onClick={()=>setView({...view,y:view.y-view.height*.15})}>Pan up</button><button type="button" onClick={()=>setView({...view,y:view.y+view.height*.15})}>Pan down</button>
      </div>
      {!diagram.nodes.length&&<p>No components to display. Create a component in the editor.</p>}
      <svg ref={svg} className="diagram-svg" data-testid="diagram-svg" role="group" aria-label="Directed architecture graph" viewBox={[view.x,view.y,view.width,view.height].join(' ')} onKeyDown={e=>{if(e.key==='Escape'){e.preventDefault();cancelGesture();}}} onPointerDown={e=>start(e,null)} onPointerMove={move} onPointerUp={e=>end(e)} onPointerCancel={e=>end(e,true)} onLostPointerCapture={e=>end(e,true)}>
        <defs><marker id={marker+'-normal'} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="#9caec6"/></marker><marker id={marker+'-crossing'} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="#f2ca77"/></marker></defs>
        {diagram.boundaries.map(b=><g key={b.id} data-testid={'diagram-boundary-'+b.id}><title>{b.name+' · members: '+(b.members.join(', ')||'None')}</title><rect {...b.box} rx="12" className="diagram-boundary"/><text x={b.box.x+9} y={b.box.y+15} className="diagram-boundary-label">{short(b.name,20)}</text></g>)}
        {diagram.edges.map(e=><g key={e.id} data-testid={'diagram-flow-'+e.id} data-crossing={String(e.crossing)} role="button" tabIndex={0} aria-label={'Flow '+e.id+': '+e.source_id+' to '+e.target_id+(e.crossing?', boundary crossing':'')} aria-pressed={flowSelection===e.id} onPointerDown={event=>event.stopPropagation()} onClick={()=>selectEdge(e.id)} onKeyDown={event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();selectEdge(e.id);}}}>
          <title>{e.id+': '+e.source_id+' → '+e.target_id}</title><path d={e.path} className="diagram-edge-hit"/><path d={e.path} className={'diagram-edge '+(e.crossing?'crossing':'')+(flowSelection===e.id?' selected':'')} markerEnd={'url(#'+marker+(e.crossing?'-crossing':'-normal')+')'}/><text x={e.label.x} y={e.label.y} className="diagram-edge-label">{short(e.id)}</text>
        </g>)}
        {diagram.nodes.map(n=><g key={n.id} transform={'translate('+n.x+' '+n.y+')'} data-testid={'diagram-node-'+n.id} data-kind={n.kind} data-x={n.x} data-y={n.y} role="button" tabIndex={0} aria-label={'Component '+n.id+', '+n.kind+', '+(n.boundary_id??'outside boundaries')} aria-pressed={componentSelection===n.id} className={'diagram-node '+(componentSelection===n.id?'selected':'')} onPointerDown={event=>start(event,n)} onKeyDown={event=>keyboard(event,n)}>
          <title>{n.id+' · '+(n.name??n.kind)+' · '+(n.boundary_id??'Outside')}</title>
          {n.kind==='external-actor'?<rect x={-NODE_WIDTH/2} y={-NODE_HEIGHT/2} width={NODE_WIDTH} height={NODE_HEIGHT} rx="2" strokeDasharray="5 3"/>:n.kind==='data-store'?<><rect x={-NODE_WIDTH/2} y={-NODE_HEIGHT/2} width={NODE_WIDTH} height={NODE_HEIGHT} rx="7"/><path d="M -40 -15 Q 0 -3 40 -15" fill="none"/></>:<rect x={-NODE_WIDTH/2} y={-NODE_HEIGHT/2} width={NODE_WIDTH} height={NODE_HEIGHT} rx="15"/>}
          <text textAnchor="middle" y="0">{short(n.name??n.id)}</text><text className="diagram-kind" textAnchor="middle" y="15">{n.kind}</text>
        </g>)}
      </svg>
      <div className="diagram-details"><p className="muted">Selected: {selected?selected.id+' · '+(selected.boundary_id??'Outside boundaries'):selectedFlow?selectedFlow.id+' · '+selectedFlow.source_id+' → '+selectedFlow.target_id:'None'}</p>
        <label>Diagram component<select value={selected?.id??''} onChange={e=>selectNode(e.target.value)}><option value="">Select component</option>{diagram.nodes.map(n=><option key={n.id} value={n.id}>{n.id}</option>)}</select></label>
        <label>Diagram flow<select value={selectedFlow?.id??''} onChange={e=>selectEdge(e.target.value)}><option value="">Select flow</option>{diagram.edges.map(e=><option key={e.id} value={e.id}>{e.id+' · '+e.source_id+' → '+e.target_id}</option>)}</select></label>
        {selected&&<div className="diagram-toolbar">{[['Move left',-10,0],['Move right',10,0],['Move up',0,-10],['Move down',0,10]].map(([label,dx,dy])=><button key={String(label)} type="button" onClick={()=>commit(selected.id,{x:selected.x+Number(dx),y:selected.y+Number(dy)},epoch)}>{String(label)}</button>)}</div>}
      </div>
    </>}
  </section>;
}

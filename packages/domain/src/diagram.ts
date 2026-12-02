import {ArchitectureModel} from './model.ts';
import {canonicalize} from './canonical.ts';
import {readDraft} from './editor.ts';
import {MAX_REVISION_BYTES,type ArchitectureRevision,type ArchitectureComponent} from './contracts.ts';

export type Point={x:number;y:number};
export type Box={x:number;y:number;width:number;height:number};
export type DiagramNode=Readonly<ArchitectureComponent>&Point;
export type DiagramEdge={id:string;source_id:string;target_id:string;crossing:boolean;path:string;label:Point};
export type DiagramBoundary={id:string;name:string;members:string[];box:Box};
export type DiagramProjection={version:1;project_id:string;revision_id:string;nodes:DiagramNode[];edges:DiagramEdge[];boundaries:DiagramBoundary[];bounds:Box};
export type DiagramResult={ok:true;diagram:DiagramProjection}|{ok:false;code:string;message:string};
export const NODE_WIDTH=80,NODE_HEIGHT=48,COORD_LIMIT=1000000;
const sorted=<T extends {id:string}>(rows:readonly T[])=>[...rows].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
const validPoint=(p:Point)=>Number.isFinite(p.x)&&Number.isFinite(p.y)&&Math.abs(p.x)<=COORD_LIMIT&&Math.abs(p.y)<=COORD_LIMIT;
const safeKey=(id:string)=>!['__proto__','constructor','prototype'].includes(id);
function bounds(points:Point[],padding:number):Box{
  if(!points.length)return {x:0,y:0,width:360,height:220};
  const left=Math.min(...points.map(p=>p.x))-padding,top=Math.min(...points.map(p=>p.y))-padding;
  return {x:left,y:top,width:Math.max(1,Math.max(...points.map(p=>p.x))-left+padding),height:Math.max(1,Math.max(...points.map(p=>p.y))-top+padding)};
}
const edgePoint=(node:Point,toward:Point):Point=>{
  const dx=toward.x-node.x,dy=toward.y-node.y,scale=1/Math.max(Math.abs(dx)/(NODE_WIDTH/2),Math.abs(dy)/(NODE_HEIGHT/2),1e-9);
  return {x:node.x+dx*scale,y:node.y+dy*scale};
};
function route(source:DiagramNode,target:DiagramNode,index:number,total:number):{path:string;label:Point}{
  if(source.id===target.id||(source.x===target.x&&source.y===target.y)){
    const radius=42+index*18,x=source.x,y=source.y;
    return {path:'M '+(x+NODE_WIDTH/2)+' '+y+' C '+(x+radius+30)+' '+(y-radius)+' '+(x-radius-30)+' '+(y-radius)+' '+(x-NODE_WIDTH/2)+' '+y,label:{x,y:y-radius}};
  }
  const dx=target.x-source.x,dy=target.y-source.y,distance=Math.hypot(dx,dy);
  const offset=(index-(total-1)/2)*24;
  const direction=source.id<target.id?1:-1;
  const mid={x:(source.x+target.x)/2-dy/distance*offset*direction,y:(source.y+target.y)/2+dx/distance*offset*direction};
  const start=edgePoint(source,mid),end=edgePoint(target,mid);
  return {path:'M '+start.x+' '+start.y+' Q '+mid.x+' '+mid.y+' '+end.x+' '+end.y,label:{x:(start.x+2*mid.x+end.x)/4,y:(start.y+2*mid.y+end.y)/4-6}};
}
export function projectDiagram(value:ArchitectureRevision,preview?:{id:string;point:Point}):DiagramProjection{
  const model=ArchitectureModel.from(value),revision=model.revision;
  const occupied=new Set<string>();
  for(const component of revision.components){const stored=value.layout&&Object.hasOwn(value.layout,component.id)?value.layout[component.id]:undefined;if(stored)occupied.add(stored.x+','+stored.y);}
  const nodes=sorted(revision.components).map((component,index)=>{
    const stored=value.layout&&Object.hasOwn(value.layout,component.id)?value.layout[component.id]:undefined;
    let point=stored??{x:60+(index%5)*150,y:80+Math.floor(index/5)*120};
    if(!stored)while(occupied.has(point.x+','+point.y))point={x:point.x+150,y:point.y};
    occupied.add(point.x+','+point.y);
    if(preview?.id===component.id&&validPoint(preview.point))point=preview.point;
    return {...component,x:point.x,y:point.y};
  });
  const byId=new Map(nodes.map(n=>[n.id,n]));
  const groups=new Map<string,string[]>(),flows=sorted(revision.flows);
  const key=(a:string,b:string)=>a<b?a+'|'+b:b+'|'+a;
  for(const flow of flows){const pair=key(flow.source_id,flow.target_id),ids=groups.get(pair)??[];ids.push(flow.id);groups.set(pair,ids);}
  const edges=flows.map(flow=>{
    const ids=groups.get(key(flow.source_id,flow.target_id))!;
    return {id:flow.id,source_id:flow.source_id,target_id:flow.target_id,crossing:model.crossesBoundary(flow.id),...route(byId.get(flow.source_id)!,byId.get(flow.target_id)!,ids.indexOf(flow.id),ids.length)};
  });
  const boundaryList=sorted(revision.trust_boundaries);
  const nodeBottom=nodes.length?Math.max(...nodes.map(n=>n.y)):0;
  const boundaries=boundaryList.map((boundary,index)=>{
    const members=nodes.filter(n=>n.boundary_id===boundary.id);
    return {id:boundary.id,name:boundary.name??boundary.id,members:members.map(n=>n.id),box:members.length?bounds(members,62):{x:30+(index%5)*155,y:nodeBottom+120+Math.floor(index/5)*95,width:135,height:65}};
  });
  const routePoints=edges.flatMap(e=>{const coords=e.path.match(/-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/gi)?.map(Number)??[];const points:Point[]=[];for(let i=0;i+1<coords.length;i+=2)points.push({x:coords[i],y:coords[i+1]});return points;});
  const extent=[...nodes,...edges.map(e=>e.label),...routePoints,...boundaries.flatMap(b=>[{x:b.box.x,y:b.box.y},{x:b.box.x+b.box.width,y:b.box.y+b.box.height}])];
  return {version:1,project_id:revision.project_id,revision_id:revision.revision_id,nodes,edges,boundaries,bounds:bounds(extent,70)};
}
export function readDiagram(text:string):DiagramResult{
  const draft=readDraft(text);if(!draft.ok)return draft;
  return {ok:true,diagram:projectDiagram(draft.revision)};
}
export type LayoutResult={ok:true;text:string}|{ok:false;code:string;message:string};
export function moveDiagramNode(text:string,id:string,point:Point):LayoutResult{
  const draft=readDraft(text);if(!draft.ok)return draft;
  if(typeof id!=='string'||!safeKey(id)||!draft.revision.components.some(c=>c.id===id))return {ok:false,code:'UNKNOWN_COMPONENT',message:'Select a valid component.'};
  if(!point||!validPoint(point))return {ok:false,code:'INVALID_LAYOUT',message:'Coordinates must be finite and within the layout bounds.'};
  const current=draft.revision;
  if(current.flows.some(f=>f.id===id)||current.trust_boundaries.some(b=>b.id===id))return {ok:false,code:'AMBIGUOUS_LAYOUT',message:'This identifier is shared by another entity type; rename it in the editor before positioning.'};
  const next={...current,layout:{...current.layout,[id]:{x:point.x,y:point.y}}};
  const output=JSON.stringify(next,null,2);
  if(new TextEncoder().encode(output).byteLength>MAX_REVISION_BYTES)return {ok:false,code:'INPUT_TOO_LARGE',message:'Layout exceeds revision size limit.'};
  const checked=readDraft(output);
  if(!checked.ok)return checked;
  if(checked.revision.revision_id!==current.revision_id||canonicalize(checked.revision)!==canonicalize(current))return {ok:false,code:'SEMANTIC_MISMATCH',message:'Layout cannot change the canonical model.'};
  return {ok:true,text:output};
}

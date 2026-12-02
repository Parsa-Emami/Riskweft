import {MAX_REVISION_BYTES,validRevision,type ArchitectureRevision,type ArchitectureComponent,type ArchitectureFlow,type TrustBoundary,type ErrorCode} from './contracts.ts';
import {ArchitectureModel,DomainError} from './model.ts';
import {parseStrictJson,JsonInputError} from './strict-json.ts';

export type EditorCommand=
  {type:'component.create';component:ArchitectureComponent}|
  {type:'component.update';id:string;component:ArchitectureComponent}|
  {type:'component.delete';id:string}|
  {type:'flow.create';flow:ArchitectureFlow}|
  {type:'flow.update';id:string;flow:ArchitectureFlow}|
  {type:'flow.delete';id:string}|
  {type:'boundary.create';boundary:TrustBoundary}|
  {type:'boundary.update';id:string;boundary:TrustBoundary}|
  {type:'boundary.delete';id:string}|
  {type:'revision.rename';id:string};
export type EditorCode=ErrorCode|'INVALID_COMMAND'|'DEPENDENT_FLOWS'|'UNKNOWN_FLOW'|'DRAFT_CHANGED'|'DEPENDENT_COMPONENTS';
type Failure={ok:false;code:EditorCode;message:string};
export type DraftResult={ok:true;revision:ArchitectureRevision}|Failure;
export type EditResult={ok:true;text:string;revision:ArchitectureRevision}|Failure;
class EditorError extends Error {
  readonly code:EditorCode;
  constructor(code:EditorCode,message:string){super(message);this.code=code;}
}
function demand(condition:unknown,code:EditorCode,message:string):asserts condition{
  if(!condition)throw new EditorError(code,message);
}
function failure(error:unknown):Failure{
  if(error instanceof DomainError||error instanceof EditorError)return {ok:false,code:error.code,message:error.message};
  if(error instanceof JsonInputError)return {ok:false,code:error.code==='INVALID_JSON'?'INVALID_JSON':'INVALID_REVISION',message:'Draft JSON is ambiguous or invalid.'};
  return {ok:false,code:'INVALID_COMMAND',message:'Editor command rejected.'};
}
function bounded(text:unknown):asserts text is string{
  demand(typeof text==='string','INVALID_JSON','Expected draft JSON text.');
  demand(text.length<=MAX_REVISION_BYTES&&new TextEncoder().encode(text).byteLength<=MAX_REVISION_BYTES,'INPUT_TOO_LARGE','Draft exceeds the revision size limit.');
}
function validated(text:string):ArchitectureRevision{
  bounded(text);
  const value=parseStrictJson(text);
  ArchitectureModel.from(value);
  demand(validRevision(value),'INVALID_REVISION','Draft does not match the architecture contract.');
  return value;
}
export function readDraft(text:string):DraftResult{
  try{return {ok:true,revision:validated(text)};}catch(error){return failure(error);}
}
const idValid=(value:unknown):value is string=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(value)&&!['constructor','prototype','__proto__'].includes(value);
function shape(value:unknown,required:string[],optional:string[]=[]):value is Record<string,unknown>{
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.getPrototypeOf(value)!==Object.prototype)return false;
  const keys=Reflect.ownKeys(value);
  return required.every(k=>Object.hasOwn(value,k))&&keys.every(k=>typeof k==='string'&&(required.includes(k)||optional.includes(k))&&!!Object.getOwnPropertyDescriptor(value,k)&&Object.hasOwn(Object.getOwnPropertyDescriptor(value,k)!,'value'));
}
function component(value:unknown):ArchitectureComponent{
  demand(shape(value,['id','kind','boundary_id'],['name','owner']),'INVALID_COMMAND','Invalid component command fields.');
  demand(idValid(value.id),'INVALID_COMMAND','Invalid component identifier.');
  return value as ArchitectureComponent;
}
function flow(value:unknown):ArchitectureFlow{
  demand(shape(value,['id','source_id','target_id'],['protocol','authentication','data_classification']),'INVALID_COMMAND','Invalid flow command fields.');
  demand(idValid(value.id),'INVALID_COMMAND','Invalid flow identifier.');
  return value as ArchitectureFlow;
}
function boundary(value:unknown):TrustBoundary{
  demand(shape(value,['id'],['name','owner']),'INVALID_COMMAND','Invalid boundary command fields.');
  demand(idValid(value.id),'INVALID_COMMAND','Invalid boundary identifier.');
  return value as TrustBoundary;
}
const uses=(r:ArchitectureRevision,id:string)=>r.components.some(c=>c.id===id)||r.flows.some(x=>x.id===id)||r.trust_boundaries.some(b=>b.id===id);
function updateLayout(r:ArchitectureRevision,oldId:string,newId?:string){
  const layout=r.layout;
  if(!layout||!Object.hasOwn(layout,oldId)||uses(r,oldId))return;
  const previous=layout[oldId];delete layout[oldId];
  if(newId!==undefined&&!Object.hasOwn(layout,newId)&&!r.trust_boundaries.some(b=>b.id===newId)&&!(r.components.some(c=>c.id===newId)&&r.flows.some(x=>x.id===newId)))layout[newId]=previous;
}
export function applyEditorCommand(text:string,command:unknown):EditResult{
  try{
    const draft=validated(text);
    demand(shape(command,['type'],['id','component','flow','boundary']),'INVALID_COMMAND','Invalid editor command.');
    switch(command.type){
      case 'component.create':{
        demand(shape(command,['type','component']),'INVALID_COMMAND','Invalid create component command.');
        const next=component(command.component);
        demand(!draft.components.some(c=>c.id===next.id),'DUPLICATE_ID','Component identifier already exists.');
        draft.components.push({...next});break;
      }
      case 'component.update':{
        demand(shape(command,['type','id','component'])&&idValid(command.id),'INVALID_COMMAND','Invalid update component command.');
        const id=command.id,next=component(command.component),index=draft.components.findIndex(c=>c.id===id);
        demand(index>=0,'UNKNOWN_COMPONENT','Component no longer exists.');
        demand(id===next.id||!draft.components.some(c=>c.id===next.id),'DUPLICATE_ID','Component identifier already exists.');
        draft.components[index]={...next};
        if(id!==next.id){
          draft.flows=draft.flows.map(f=>({...f,source_id:f.source_id===id?next.id:f.source_id,target_id:f.target_id===id?next.id:f.target_id}));
          updateLayout(draft,id,next.id);
        }
        break;
      }
      case 'component.delete':{
        demand(shape(command,['type','id'])&&idValid(command.id),'INVALID_COMMAND','Invalid delete component command.');
        const id=command.id;
        demand(draft.components.some(c=>c.id===id),'UNKNOWN_COMPONENT','Component no longer exists.');
        const dependencies=draft.flows.filter(f=>f.source_id===id||f.target_id===id).map(f=>f.id).sort();
        demand(dependencies.length===0,'DEPENDENT_FLOWS','Reassign or delete dependent flows before deleting this component: '+dependencies.join(', '));
        draft.components=draft.components.filter(c=>c.id!==id);updateLayout(draft,id);break;
      }
      case 'flow.create':{
        demand(shape(command,['type','flow']),'INVALID_COMMAND','Invalid create flow command.');
        const next=flow(command.flow);
        demand(!draft.flows.some(f=>f.id===next.id),'DUPLICATE_ID','Flow identifier already exists.');
        draft.flows.push({...next});break;
      }
      case 'flow.update':{
        demand(shape(command,['type','id','flow'])&&idValid(command.id),'INVALID_COMMAND','Invalid update flow command.');
        const id=command.id,next=flow(command.flow),index=draft.flows.findIndex(f=>f.id===id);
        demand(index>=0,'UNKNOWN_FLOW','Flow no longer exists.');
        demand(id===next.id||!draft.flows.some(f=>f.id===next.id),'DUPLICATE_ID','Flow identifier already exists.');
        draft.flows[index]={...next};if(id!==next.id)updateLayout(draft,id,next.id);break;
      }
      case 'flow.delete':{
        demand(shape(command,['type','id'])&&idValid(command.id),'INVALID_COMMAND','Invalid delete flow command.');
        const id=command.id;demand(draft.flows.some(f=>f.id===id),'UNKNOWN_FLOW','Flow no longer exists.');
        draft.flows=draft.flows.filter(f=>f.id!==id);updateLayout(draft,id);break;
      }
      case 'boundary.create':{
        demand(shape(command,['type','boundary']),'INVALID_COMMAND','Invalid create boundary command.');
        const next=boundary(command.boundary);
        demand(!draft.trust_boundaries.some(b=>b.id===next.id),'DUPLICATE_ID','Boundary identifier already exists.');
        draft.trust_boundaries.push({...next});break;
      }
      case 'boundary.update':{
        demand(shape(command,['type','id','boundary'])&&idValid(command.id),'INVALID_COMMAND','Invalid update boundary command.');
        const id=command.id,next=boundary(command.boundary),index=draft.trust_boundaries.findIndex(b=>b.id===id);
        demand(index>=0,'UNKNOWN_BOUNDARY','Boundary no longer exists.');
        demand(id===next.id||!draft.trust_boundaries.some(b=>b.id===next.id),'DUPLICATE_ID','Boundary identifier already exists.');
        draft.trust_boundaries[index]={...next};
        if(id!==next.id){
          draft.components=draft.components.map(c=>c.boundary_id===id?{...c,boundary_id:next.id}:c);
          updateLayout(draft,id,next.id);
        }
        break;
      }
      case 'boundary.delete':{
        demand(shape(command,['type','id'])&&idValid(command.id),'INVALID_COMMAND','Invalid delete boundary command.');
        const id=command.id;
        demand(draft.trust_boundaries.some(b=>b.id===id),'UNKNOWN_BOUNDARY','Boundary no longer exists.');
        const members=draft.components.filter(c=>c.boundary_id===id).map(c=>c.id).sort();
        demand(members.length===0,'DEPENDENT_COMPONENTS','Reassign members before deleting this boundary: '+members.join(', '));
        draft.trust_boundaries=draft.trust_boundaries.filter(b=>b.id!==id);updateLayout(draft,id);break;
      }
      case 'revision.rename':{
        demand(shape(command,['type','id'])&&idValid(command.id),'INVALID_COMMAND','Invalid revision identifier.');
        draft.revision_id=command.id;break;
      }
      default:throw new EditorError('INVALID_COMMAND','Unsupported editor command.');
    }
    ArchitectureModel.from(draft);
    const next=JSON.stringify(draft,null,2);
    bounded(next);
    return {ok:true,text:next,revision:validated(next)};
  }catch(error){return failure(error);}
}

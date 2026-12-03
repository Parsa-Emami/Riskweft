import {readDraft,type EditorCode} from './editor.ts';
import {semanticHash,equalSemanticHash} from './canonical.ts';
import {ArchitectureModel} from './model.ts';
import {digestText} from './storage.ts';
import type {ArchitectureRevision,SemanticHash,ArchitectureComponent,ArchitectureFlow,TrustBoundary} from './contracts.ts';

export const DIFF_ALGORITHM='riskweft-architecture-diff-v1-sha256' as const;
export type EntityKind='component'|'flow'|'boundary'|'rule-pack';
export type ChangeKind='added'|'removed'|'renamed'|'modified';
export type FieldName='name'|'owner'|'kind'|'boundary_id'|'source_id'|'target_id'|'protocol'|'authentication'|'data_classification'|'source_boundary'|'target_boundary'|'crosses_boundary'|'rule_pack_digest';
export type Value={state:'absent'}|{state:'present';value:string|boolean|null};
export type FieldChange={field:FieldName;before:Value;after:Value};
export type Change={entity:EntityKind;id:string;kind:ChangeKind;fields:FieldChange[]};
export type RevisionIdentity={revisionId:string;semanticHash:SemanticHash};
export type DiffReport={version:1;projectId:string;from:RevisionIdentity;to:RevisionIdentity;semanticChanged:boolean;changes:Change[];summary:Record<ChangeKind,number>;digest:{algorithm:typeof DIFF_ALGORITHM;digest:string}};
export type DiffResult={ok:true;report:DiffReport}|{ok:false;code:EditorCode|'PROJECT_MISMATCH'|'REVISION_ID_CONFLICT'|'DIFF_FAILED';message:string};
type Entry={id:string;fields:Partial<Record<FieldName,string|boolean|null>>};
const fieldOrder:readonly FieldName[]=['name','owner','kind','boundary_id','source_id','target_id','protocol','authentication','data_classification','source_boundary','target_boundary','crosses_boundary','rule_pack_digest'];
const absent:Value={state:'absent'};
const value=(entry:Entry|undefined,field:FieldName):Value=>entry&&Object.hasOwn(entry.fields,field)?{state:'present',value:entry.fields[field]!}:absent;
const equal=(a:Value,b:Value)=>a.state===b.state&&(a.state==='absent'||(b.state==='present'&&a.value===b.value));
const component=(c:Readonly<ArchitectureComponent>):Entry=>({id:c.id,fields:{kind:c.kind,boundary_id:c.boundary_id,...(c.name===undefined?{}:{name:c.name}),...(c.owner===undefined?{}:{owner:c.owner})}});
const boundary=(b:Readonly<TrustBoundary>):Entry=>({id:b.id,fields:{...(b.name===undefined?{}:{name:b.name}),...(b.owner===undefined?{}:{owner:b.owner})}});
const flow=(f:Readonly<ArchitectureFlow>,model:ArchitectureModel):Entry=>({id:f.id,fields:{source_id:f.source_id,target_id:f.target_id,...(f.protocol===undefined?{}:{protocol:f.protocol}),...(f.authentication===undefined?{}:{authentication:f.authentication}),...(f.data_classification===undefined?{}:{data_classification:f.data_classification}),source_boundary:model.component(f.source_id)!.boundary_id,target_boundary:model.component(f.target_id)!.boundary_id,crosses_boundary:model.crossesBoundary(f.id)}});
function compareEntries(entity:EntityKind,from:readonly Entry[],to:readonly Entry[]):Change[]{
 const a=new Map(from.map(x=>[x.id,x])),b=new Map(to.map(x=>[x.id,x])),ids=[...new Set([...a.keys(),...b.keys()])].sort(),changes:Change[]=[];
 for(const id of ids){
  const before=a.get(id),after=b.get(id),fields=fieldOrder.flatMap(field=>{const left=value(before,field),right=value(after,field);return equal(left,right)?[]:[{field,before:left,after:right}];});
  // Empty boundaries still have a real identity even without any optional fields.
  if(!before||!after||fields.length)changes.push({entity,id,kind:!before?'added':!after?'removed':fields.some(f=>f.field==='name'&&f.before.state==='present'&&f.after.state==='present')?'renamed':'modified',fields});
 }
 return changes;
}
function entries(revision:ArchitectureRevision){
 const m=ArchitectureModel.from(revision);
 return {components:m.revision.components.map(component),flows:m.revision.flows.map(f=>flow(f,m)),boundaries:m.revision.trust_boundaries.map(boundary),pack:[{id:'rule-pack',fields:revision.rule_pack_digest===undefined?{}:{rule_pack_digest:revision.rule_pack_digest}}] as Entry[]};
}
export async function compareRevisions(fromText:string,toText:string):Promise<DiffResult>{
 const from=readDraft(fromText);if(!from.ok)return from;
 const to=readDraft(toText);if(!to.ok)return to;
 if(from.revision.project_id!==to.revision.project_id)return {ok:false,code:'PROJECT_MISMATCH',message:'Revisions belong to different projects.'};
 try{
  const [aHash,bHash]=await Promise.all([semanticHash(from.revision),semanticHash(to.revision)]);
  const semanticChanged=!equalSemanticHash(aHash,bHash);
  if(from.revision.revision_id===to.revision.revision_id&&semanticChanged)return {ok:false,code:'REVISION_ID_CONFLICT',message:'One revision ID cannot identify different semantic content.'};
  const a=entries(from.revision),b=entries(to.revision);
  const changes=[...compareEntries('component',a.components,b.components),...compareEntries('flow',a.flows,b.flows),...compareEntries('boundary',a.boundaries,b.boundaries),...compareEntries('rule-pack',a.pack,b.pack)];
  const summary:Record<ChangeKind,number>={added:0,removed:0,renamed:0,modified:0};for(const c of changes)summary[c.kind]++;
  if(semanticChanged!==(changes.length>0))return {ok:false,code:'DIFF_FAILED',message:'Semantic change and field inventory disagree.'};
  const body:Omit<DiffReport,'digest'>={version:1,projectId:from.revision.project_id,from:{revisionId:from.revision.revision_id,semanticHash:aHash},to:{revisionId:to.revision.revision_id,semanticHash:bHash},semanticChanged,changes,summary};
  return {ok:true,report:{...body,digest:{algorithm:DIFF_ALGORITHM,digest:await digestText(DIFF_ALGORITHM+'\n'+JSON.stringify(body))}}};
 }catch{return {ok:false,code:'DIFF_FAILED',message:'Revision comparison failed; no partial report.'};}
}

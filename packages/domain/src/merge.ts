import {readDraft,type EditorCode} from './editor.ts';
import {canonicalize,semanticHash,equalSemanticHash} from './canonical.ts';
import {digestText,stableId} from './storage.ts';
import type {ArchitectureRevision,SemanticHash} from './contracts.ts';

export const MERGE_ALGORITHM='riskweft-three-way-merge-v1-sha256' as const;
type Scalar=string|null;
type Entity=Record<string,Scalar>;
type Collection='components'|'flows'|'trust_boundaries';
export type MergeValue={state:'absent'}|{state:'present';value:Scalar|Entity};
export type MergeChoice='local'|'incoming'|'base';
export type Conflict={id:string;collection:Collection|'revision';entityId:string;field:string;reason:'divergent-field'|'concurrent-add'|'delete-edit';base:MergeValue;local:MergeValue;incoming:MergeValue};
export type Resolution={conflictId:string;choice:MergeChoice};
type Identity={revisionId:string;semanticHash:SemanticHash};
export type MergePreview={version:1;projectId:string;base:Identity;local:Identity;incoming:Identity;targetId:string;conflicts:Conflict[];digest:{algorithm:typeof MERGE_ALGORITHM;digest:string}};
export type MergeResult={ok:true;preview:MergePreview;outcome:'conflicts'|'merged'|'invalid-combination';text:string|null;validationError:string|null}|{ok:false;code:EditorCode|'PROJECT_MISMATCH'|'REVISION_ID_CONFLICT'|'INVALID_RESOLUTION'|'INVALID_TARGET'|'MERGE_FAILED';message:string};
const collections:readonly Collection[]=['components','flows','trust_boundaries'];
const fields:Record<Collection,readonly string[]>={components:['id','kind','boundary_id','name','owner'],flows:['id','source_id','target_id','protocol','authentication','data_classification'],trust_boundaries:['id','name','owner']};
const absent:MergeValue={state:'absent'};
const present=(value:Scalar|Entity):MergeValue=>({state:'present',value});
const sortedEntity=(value:Entity):Entity=>Object.fromEntries(Object.keys(value).sort().map(k=>[k,value[k]]));
const entityValue=(value:Entity|undefined):MergeValue=>value===undefined?absent:present(sortedEntity(value));
const fieldValue=(value:Entity|undefined,key:string):MergeValue=>value&&Object.hasOwn(value,key)?present(value[key]):absent;
const same=(a:MergeValue,b:MergeValue)=>JSON.stringify(a)===JSON.stringify(b);
const failure=(code:Extract<MergeResult,{ok:false}>['code'],message:string):MergeResult=>({ok:false,code,message});
const exact=(v:unknown,keys:string[]):v is Record<string,unknown>=>!!v&&typeof v==='object'&&Object.getPrototypeOf(v)===Object.prototype&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const validChoice=(x:unknown):x is MergeChoice=>x==='local'||x==='incoming'||x==='base';
const conflictId=(binding:string,collection:Conflict['collection'],id:string,field:string)=>binding+':'+JSON.stringify([collection,id,field]);
function index(r:ArchitectureRevision,c:Collection):Map<string,Entity>{
 return new Map(r[c].map(row=>[row.id,{...row} as Entity]));
}
export async function mergeRevisions(baseText:string,localText:string,incomingText:string,targetId:string,resolutions:unknown=[]):Promise<MergeResult>{
 const b=readDraft(baseText);if(!b.ok)return b;const l=readDraft(localText);if(!l.ok)return l;const i=readDraft(incomingText);if(!i.ok)return i;
 const base=b.revision,local=l.revision,incoming=i.revision;
 if(local.project_id!==base.project_id||incoming.project_id!==base.project_id)return failure('PROJECT_MISMATCH','All revisions must belong to one project.');
 if(!stableId(targetId)||[base.revision_id,local.revision_id,incoming.revision_id].includes(targetId)||['constructor','prototype'].includes(targetId))return failure('INVALID_TARGET','Choose a new revision ID distinct from all inputs.');
 // Only explicit bounded unique choices are accepted; never silently ignore a stale or unknown choice.
 if(!Array.isArray(resolutions)||resolutions.length>10000)return failure('INVALID_RESOLUTION','Expected bounded resolution list.');
 const choices=new Map<string,MergeChoice>();
 for(const r of resolutions){if(!exact(r,['conflictId','choice'])||typeof r.conflictId!=='string'||r.conflictId.length>300||!validChoice(r.choice)||choices.has(r.conflictId))return failure('INVALID_RESOLUTION','Malformed or duplicate conflict resolution.');choices.set(r.conflictId,r.choice);}
 try{
  const [bh,lh,ih]=await Promise.all([semanticHash(base),semanticHash(local),semanticHash(incoming)]);
  const identities=[{revisionId:base.revision_id,semanticHash:bh},{revisionId:local.revision_id,semanticHash:lh},{revisionId:incoming.revision_id,semanticHash:ih}];
  for(let x=0;x<identities.length;x++)for(let y=x+1;y<identities.length;y++)if(identities[x].revisionId===identities[y].revisionId&&!equalSemanticHash(identities[x].semanticHash,identities[y].semanticHash))return failure('REVISION_ID_CONFLICT','One revision ID cannot identify divergent semantic content.');
  // Bind every choice to this exact semantic comparison and target, not just an entity/field.
  // Layout and ordering remain non-semantic; a changed revision or target requires a new decision.
  const binding=await digestText(MERGE_ALGORITHM+'\n'+JSON.stringify([base.project_id,identities,targetId]));
  const conflicts:Conflict[]=[],used=new Set<string>();let unresolved=false;
  const choose=(collection:Conflict['collection'],entityId:string,field:string,reason:Conflict['reason'],b:MergeValue,l:MergeValue,i:MergeValue):MergeValue=>{
   if(same(l,i))return l;if(same(b,l))return i;if(same(b,i))return l;
   const id=conflictId(binding,collection,entityId,field);conflicts.push({id,collection,entityId,field,reason,base:b,local:l,incoming:i});const choice=choices.get(id);
   if(!choice){unresolved=true;return b;}
   used.add(id);return choice==='base'?b:choice==='local'?l:i;
  };
  const output:Record<Collection,Entity[]>={components:[],flows:[],trust_boundaries:[]};
  for(const collection of collections){
   const bm=index(base,collection),lm=index(local,collection),im=index(incoming,collection);
   for(const id of [...new Set([...bm.keys(),...lm.keys(),...im.keys()])].sort()){
    const b=bm.get(id),l=lm.get(id),i=im.get(id);
    if(!b||!l||!i){
     const result=choose(collection,id,'$entity',b?'delete-edit':'concurrent-add',entityValue(b),entityValue(l),entityValue(i));
     if(result.state==='present'&&result.value!==null&&typeof result.value==='object')output[collection].push(result.value);
     continue;
    }
    const row:Entity={};
    for(const field of fields[collection]){const v=choose(collection,id,field,'divergent-field',fieldValue(b,field),fieldValue(l,field),fieldValue(i,field));if(v.state==='present'&&(v.value===null||typeof v.value==='string'))row[field]=v.value;}
    output[collection].push(row);
   }
  }
  const pack=(r:ArchitectureRevision)=>r.rule_pack_digest===undefined?absent:present(r.rule_pack_digest);
  const selectedPack=choose('revision','rule-pack','rule_pack_digest','divergent-field',pack(base),pack(local),pack(incoming));
  if(used.size!==choices.size)return failure('INVALID_RESOLUTION','Unknown or stale conflict resolution.');
  const body:Omit<MergePreview,'digest'>={version:1,projectId:base.project_id,base:identities[0],local:identities[1],incoming:identities[2],targetId,conflicts};
  const preview:MergePreview={...body,digest:{algorithm:MERGE_ALGORITHM,digest:await digestText(MERGE_ALGORITHM+'\n'+JSON.stringify(body))}};
  if(unresolved)return {ok:true,preview,outcome:'conflicts',text:null,validationError:null};
  // Validate the entire merged graph, including cross-entity references and resource limits.
  // Never publish a partial candidate or silently repair dangling references.
  const value={schema_version:1,project_id:base.project_id,revision_id:targetId,...output,...(selectedPack.state==='present'?{rule_pack_digest:selectedPack.value}:{})};
  const parsed=readDraft(JSON.stringify(value));
  if(!parsed.ok)return {ok:true,preview,outcome:'invalid-combination',text:null,validationError:parsed.code+': '+parsed.message};
  // Canonicalize checks the final semantic model; layout is deliberately omitted.
  canonicalize(parsed.revision);
  return {ok:true,preview,outcome:'merged',text:JSON.stringify(parsed.revision),validationError:null};
 }catch{return failure('MERGE_FAILED','Merge calculation failed; no candidate published.');}
}

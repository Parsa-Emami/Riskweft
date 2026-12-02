import {demand,digestText,stableId,type Scope} from './storage.ts';
import {verifyThreatEvidence,type Provenance,type Threat} from './threats.ts';
export const CONTROL_STATES=['suggested','implemented','verified'] as const;
export type ControlStatus=typeof CONTROL_STATES[number];
export type Control={id:string;version:number;category:string;owner:string;description:string;status:ControlStatus;evidence:string};
export type Requirement={id:string;description:string};
export type MitigationMapping={threatId:string;mitigationId:string;revisionId:string;evidenceDigest:string;controlId:string;controlVersion:number};
export type RequirementMapping={controlId:string;requirementId:string};
export type ControlState={controls:Control[];requirements:Requirement[];mitigations:MitigationMapping[];links:RequirementMapping[];retired:string[];retiredRequirements:string[]};
export type Command={kind:'control';control:Control}|{kind:'requirement';requirement:Requirement}|{kind:'update-requirement';requirement:Requirement}|{kind:'remove-requirement';id:string}|{kind:'remove-control';id:string}|{kind:'map';mapping:MitigationMapping}|{kind:'unmap';mitigationId:string;controlId:string}|{kind:'link'|'unlink';controlId:string;requirementId:string};
export type ControlRequest={operationId:string;expectedSequence:number;command:Command};
export type ControlEvent={request:ControlRequest;previous:string|null;digest:string};
export type ControlJournal={version:1;scope:Scope;sequence:number;head:string|null;events:ControlEvent[]};
const bytes=(s:string)=>new TextEncoder().encode(s).byteLength;
const hash=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const exact=(v:unknown,k:string[]):v is Record<string,unknown>=>!!v&&typeof v==='object'&&Object.getPrototypeOf(v)===Object.prototype&&Object.keys(v).length===k.length&&k.every(x=>Object.hasOwn(v,x));
const text=(v:unknown,n=2048):v is string=>typeof v==='string'&&v.trim()===v&&v.length>0&&bytes(v)<=n;
const integer=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
const validControl=(v:unknown):v is Control=>exact(v,['id','version','category','owner','description','status','evidence'])&&stableId(v.id)&&integer(v.version)&&v.version>0&&text(v.category,128)&&text(v.owner,128)&&text(v.description)&&typeof v.status==='string'&&CONTROL_STATES.includes(v.status as ControlStatus)&&(v.status==='verified'?text(v.evidence):v.evidence==='');
const validRequirement=(v:unknown):v is Requirement=>exact(v,['id','description'])&&stableId(v.id)&&text(v.description);
const validMapping=(v:unknown):v is MitigationMapping=>exact(v,['threatId','mitigationId','revisionId','evidenceDigest','controlId','controlVersion'])&&hash(v.threatId)&&hash(v.mitigationId)&&stableId(v.revisionId)&&hash(v.evidenceDigest)&&stableId(v.controlId)&&integer(v.controlVersion)&&v.controlVersion>0;
function validCommand(v:unknown):v is Command{
 if(!v||typeof v!=='object'||Object.getPrototypeOf(v)!==Object.prototype||!Object.hasOwn(v,'kind'))return false;
 const kind=(v as Record<string,unknown>).kind;
 switch(kind){
 case 'control':return exact(v,['kind','control'])&&validControl(v.control);
 case 'requirement':case 'update-requirement':return exact(v,['kind','requirement'])&&validRequirement(v.requirement);
 case 'remove-control':case 'remove-requirement':return exact(v,['kind','id'])&&stableId(v.id);
 case 'map':return exact(v,['kind','mapping'])&&validMapping(v.mapping);
 case 'unmap':return exact(v,['kind','mitigationId','controlId'])&&hash(v.mitigationId)&&stableId(v.controlId);
 case 'link':case 'unlink':return exact(v,['kind','controlId','requirementId'])&&stableId(v.controlId)&&stableId(v.requirementId);
 default:return false;
 }
}
const validRequest=(v:unknown):v is ControlRequest=>exact(v,['operationId','expectedSequence','command'])&&stableId(v.operationId)&&integer(v.expectedSequence)&&validCommand(v.command);
export const emptyControls=(scope:Scope):ControlJournal=>({version:1,scope:{...scope},sequence:0,head:null,events:[]});
const emptyState=():ControlState=>({controls:[],requirements:[],mitigations:[],links:[],retired:[],retiredRequirements:[]});
const requireOperation=(value:unknown,message:string)=>demand(value,'INVALID_OPERATION',message);
function apply(s:ControlState,c:Command):void{
 switch(c.kind){
 case 'control':{
 const n=c.control,old=s.controls.find(x=>x.id===n.id);
 requireOperation(!s.retired.includes(n.id),'Retired control identity cannot be reused.');
 requireOperation(n.version===(old?.version??0)+1,'Control version must increment exactly once.');
 requireOperation(old?CONTROL_STATES.indexOf(n.status)<=CONTROL_STATES.indexOf(old.status)+1:n.status==='suggested','Control must progress from suggested through implemented before verified.');
 if(old&&n.status==='verified')requireOperation(old.description===n.description&&old.category===n.category&&old.owner===n.owner,'Changed control details require reassessment before verification.');
 if(old&&old.status==='verified'&&n.status==='verified')requireOperation(false,'Reopen verified control before recording new evidence.');
 s.controls=s.controls.filter(x=>x.id!==n.id).concat(n);break;
 }
 case 'requirement':requireOperation(!s.requirements.some(x=>x.id===c.requirement.id)&&!s.retiredRequirements.includes(c.requirement.id),'Duplicate or retired requirement identity.');s.requirements.push(c.requirement);break;
 case 'update-requirement':requireOperation(s.requirements.some(x=>x.id===c.requirement.id),'Unknown requirement.');requireOperation(!s.links.some(x=>x.requirementId===c.requirement.id),'Unlink referenced requirement before editing.');s.requirements=s.requirements.map(x=>x.id===c.requirement.id?c.requirement:x);break;
 case 'remove-requirement':requireOperation(s.requirements.some(x=>x.id===c.id),'Unknown requirement.');requireOperation(!s.links.some(x=>x.requirementId===c.id),'Referenced requirement cannot be removed.');s.requirements=s.requirements.filter(x=>x.id!==c.id);s.retiredRequirements.push(c.id);break;
 case 'remove-control':requireOperation(s.controls.some(x=>x.id===c.id),'Unknown control.');requireOperation(!s.mitigations.some(x=>x.controlId===c.id)&&!s.links.some(x=>x.controlId===c.id),'Referenced control cannot be removed.');s.controls=s.controls.filter(x=>x.id!==c.id);s.retired.push(c.id);break;
 case 'map':{const m=c.mapping;requireOperation(s.controls.some(x=>x.id===m.controlId&&x.version===m.controlVersion),'Unknown or stale control version.');requireOperation(!s.mitigations.some(x=>x.mitigationId===m.mitigationId&&x.controlId===m.controlId),'Duplicate mapping; unlink before rebinding.');s.mitigations.push(m);break;}
 case 'unmap':requireOperation(s.mitigations.some(x=>x.mitigationId===c.mitigationId&&x.controlId===c.controlId),'Unknown mitigation mapping.');s.mitigations=s.mitigations.filter(x=>x.mitigationId!==c.mitigationId||x.controlId!==c.controlId);break;
 case 'link':requireOperation(s.controls.some(x=>x.id===c.controlId)&&s.requirements.some(x=>x.id===c.requirementId),'Unknown control or requirement.');requireOperation(!s.links.some(x=>x.controlId===c.controlId&&x.requirementId===c.requirementId),'Duplicate requirement mapping.');s.links.push({controlId:c.controlId,requirementId:c.requirementId});break;
 case 'unlink':requireOperation(s.links.some(x=>x.controlId===c.controlId&&x.requirementId===c.requirementId),'Unknown requirement mapping.');s.links=s.links.filter(x=>x.controlId!==c.controlId||x.requirementId!==c.requirementId);break;
 }
}
export const bindMitigation=(t:Threat,c:Control):MitigationMapping=>({threatId:t.id,mitigationId:t.mitigation.id,revisionId:t.revision_id,evidenceDigest:t.evidence_hash.digest,controlId:c.id,controlVersion:c.version});
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
const eventDigest=(event:Omit<ControlEvent,'digest'>)=>digestText('riskweft-controls-v1-sha256\n'+JSON.stringify(event));
export async function verifyControls(value:unknown,scope:Scope):Promise<ControlJournal>{
 demand(exact(value,['version','scope','sequence','head','events'])&&value.version===1&&exact(value.scope,['owner','project'])&&value.scope.owner===scope.owner&&value.scope.project===scope.project&&scope.owner==='local-demo'&&Array.isArray(value.events)&&value.events.length<=256&&value.sequence===value.events.length&&(value.head===null||hash(value.head)),'INTEGRITY_MISMATCH','Malformed control journal.');
 demand(bytes(JSON.stringify(value))<=2097152,'INTEGRITY_MISMATCH','Control journal too large.');
 const s=emptyState(),ops=new Set<string>();let previous:string|null=null;
 for(let i=0;i<value.events.length;i++){
 const e:unknown=value.events[i];demand(exact(e,['request','previous','digest'])&&validRequest(e.request)&&e.request.expectedSequence===i&&!ops.has(e.request.operationId)&&e.previous===previous&&hash(e.digest),'INTEGRITY_MISMATCH','Malformed control event.');
 demand(await eventDigest({request:e.request,previous})===e.digest,'INTEGRITY_MISMATCH','Control event digest mismatch.');
 try{apply(s,e.request.command);}catch{demand(false,'INTEGRITY_MISMATCH','Stored control operation violates domain invariants.');}
 ops.add(e.request.operationId);previous=e.digest;
 }
 demand(value.head===previous,'INTEGRITY_MISMATCH','Control journal head mismatch.');
 return value as unknown as ControlJournal;
}
export function controlState(journal:ControlJournal):ControlState{const s=emptyState();for(const e of journal.events)apply(s,e.request.command);return s;}
export async function planControls(value:unknown,scope:Scope,request:ControlRequest,revisionText:string,packText:string,proofText:string):Promise<{journal:ControlJournal;replayed:boolean}>{
 const before=await verifyControls(value,scope);
 demand(validRequest(request),'INVALID_OPERATION','Invalid control request.');
 const replay=before.events.find(e=>e.request.operationId===request.operationId);
 if(replay){demand(same(replay.request,request),'REPLAY_CONFLICT','Operation identity reused with different content.');return {journal:before,replayed:true};}
 demand(request.expectedSequence===before.sequence,'STALE_GENERATION','Concurrent control change; reload.');
 demand(before.sequence<256,'CAPACITY_EXCEEDED','Control history is full.');
 const state=controlState(before);
 if(request.command.kind==='map'){
 const m=request.command.mapping,proof=await verifyThreatEvidence(revisionText,packText,proofText);
 demand(proof.ok&&proof.report.project_id===scope.project,'INVALID_OPERATION','Current mitigation provenance unavailable.');
 const threat=proof.provenance.threats.find(t=>t.id===m.threatId),control=state.controls.find(c=>c.id===m.controlId);
 demand(threat&&control&&same(bindMitigation(threat,control),m),'INVALID_OPERATION','Mitigation mapping must bind exact current evidence and control version.');
 }
 apply(state,request.command);
 const body={request:structuredClone(request),previous:before.head},event={...body,digest:await eventDigest(body)};
 const journal:ControlJournal={...before,sequence:before.sequence+1,head:event.digest,events:[...before.events,event]};
 demand(bytes(JSON.stringify(journal))<=2097152,'CAPACITY_EXCEEDED','Control history byte budget exceeded.');
 return {journal,replayed:false};
}
export function traceability(state:ControlState,proof:Provenance|null){
 return state.mitigations.flatMap(m=>{
 const c=state.controls.find(x=>x.id===m.controlId),t=proof?.threats.find(x=>x.id===m.threatId&&x.mitigation.id===m.mitigationId);
 const presence=!proof?'unassessed':!t||!c?'unresolved':same(bindMitigation(t,c),m)?'current':'stale';
 const requirements=state.links.filter(x=>x.controlId===m.controlId).map(x=>x.requirementId);
 return (requirements.length?requirements:[null]).map(requirementId=>({...m,requirementId,presence,status:c&&c.version===m.controlVersion?c.status:null}));
 });
}

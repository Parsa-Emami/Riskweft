import {demand,digestText,stableId,type Scope} from './storage.ts';
import {verifyThreatEvidence,type Threat,type Provenance} from './threats.ts';
export const REVIEW_ALGORITHM='riskweft-review-v1-sha256' as const;
export const REVIEW_LIMITS=Object.freeze({decisions:256,rationaleBytes:2048,journalBytes:2097152});
export const REVIEW_STATES=['proposed','accepted','mitigated','false-positive'] as const;
export type ReviewState=typeof REVIEW_STATES[number];
export type ReviewBinding={threatId:string;projectId:string;revisionId:string;semanticDigest:string;evidenceDigest:string;evaluationDigest:string;packDigest:string;ruleId:string;ruleVersion:number;title:string;severity:Threat['severity'];flowId:string};
export type ReviewRequest={operationId:string;expectedSequence:number;binding:ReviewBinding;state:ReviewState;rationale:string};
export type Decision={version:1;sequence:number;previousDigest:string|null;reviewer:'local-demo';recordedAt:string;request:ReviewRequest;id:string};
export type Journal={version:1;scope:Scope;sequence:number;headDigest:string|null;decisions:Decision[]};
export type ReviewRow={binding:ReviewBinding;state:ReviewState;presence:'active'|'stale'|'inactive'|'unassessed';history:Decision[];threat?:Threat};
const encoder=new TextEncoder(),size=(s:string)=>encoder.encode(s).byteLength;
const hash=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const record=(x:unknown):x is Record<string,unknown>=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&Object.getPrototypeOf(x)===Object.prototype;
const exact=(x:unknown,keys:string[]):x is Record<string,unknown>=>record(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const text=(x:unknown,max:number):x is string=>typeof x==='string'&&x.trim().length>0&&x.length<=max&&size(x)<=max;
const state=(x:unknown):x is ReviewState=>typeof x==='string'&&REVIEW_STATES.includes(x as ReviewState);
const timestamp=(x:unknown):x is string=>typeof x==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
export const emptyJournal=(scope:Scope):Journal=>({version:1,scope:{...scope},sequence:0,headDigest:null,decisions:[]});
export function bindThreat(t:Threat):ReviewBinding{return {threatId:t.id,projectId:t.project_id,revisionId:t.revision_id,semanticDigest:t.semantic_hash.digest,evidenceDigest:t.evidence_hash.digest,evaluationDigest:t.evaluation_digest,packDigest:t.pack_digest,ruleId:t.rule_id,ruleVersion:t.rule_version,title:t.title,severity:t.severity,flowId:t.flow_id};}
function validBinding(x:unknown,scope:Scope):x is ReviewBinding{
  return exact(x,['threatId','projectId','revisionId','semanticDigest','evidenceDigest','evaluationDigest','packDigest','ruleId','ruleVersion','title','severity','flowId'])&&hash(x.threatId)&&x.projectId===scope.project&&stableId(x.revisionId)&&hash(x.semanticDigest)&&hash(x.evidenceDigest)&&hash(x.evaluationDigest)&&hash(x.packDigest)&&stableId(x.ruleId)&&typeof x.ruleVersion==='number'&&Number.isSafeInteger(x.ruleVersion)&&x.ruleVersion>0&&text(x.title,1024)&&typeof x.severity==='string'&&['info','low','medium','high','critical'].includes(x.severity)&&stableId(x.flowId);
}
function validRequest(x:unknown,scope:Scope):x is ReviewRequest{
  return exact(x,['operationId','expectedSequence','binding','state','rationale'])&&stableId(x.operationId)&&typeof x.expectedSequence==='number'&&Number.isSafeInteger(x.expectedSequence)&&x.expectedSequence>=0&&validBinding(x.binding,scope)&&state(x.state)&&text(x.rationale,REVIEW_LIMITS.rationaleBytes)&&x.rationale===x.rationale.trim();
}
function sameBinding(a:ReviewBinding,b:ReviewBinding){return JSON.stringify(a)===JSON.stringify(b);}
export function canTransition(previous:Decision|undefined,binding:ReviewBinding,next:ReviewState):boolean{
  if(!previous)return next!=='proposed';
  if(!sameBinding(previous.request.binding,binding))return next==='proposed';
  return previous.request.state==='proposed'?next!=='proposed':next==='proposed';
}
async function decisionDigest(body:Omit<Decision,'id'>):Promise<string>{return digestText(REVIEW_ALGORITHM+'\n'+JSON.stringify(body));}
export async function verifyJournal(value:unknown,scope:Scope):Promise<Journal>{
  demand(exact(value,['version','scope','sequence','headDigest','decisions'])&&value.version===1&&exact(value.scope,['owner','project'])&&value.scope.owner===scope.owner&&value.scope.project===scope.project&&scope.owner==='local-demo'&&Array.isArray(value.decisions)&&value.decisions.length<=REVIEW_LIMITS.decisions&&value.sequence===value.decisions.length&&(value.headDigest===null||hash(value.headDigest)),'INTEGRITY_MISMATCH','Malformed review journal.');
  demand(size(JSON.stringify(value))<=REVIEW_LIMITS.journalBytes,'INTEGRITY_MISMATCH','Review journal exceeds byte limit.');
  const latest=new Map<string,Decision>(),operations=new Set<string>();let previous:string|null=null;
  for(let i=0;i<value.decisions.length;i++){
    const row:unknown=value.decisions[i];
    demand(exact(row,['version','sequence','previousDigest','reviewer','recordedAt','request','id'])&&row.version===1&&row.sequence===i+1&&row.previousDigest===previous&&row.reviewer==='local-demo'&&timestamp(row.recordedAt)&&validRequest(row.request,scope)&&row.request.expectedSequence===i&&hash(row.id)&&!operations.has(row.request.operationId),'INTEGRITY_MISMATCH','Malformed or duplicate review decision.');
    const d=row as unknown as Decision;
    demand(canTransition(latest.get(d.request.binding.threatId),d.request.binding,d.request.state),'INTEGRITY_MISMATCH','Invalid stored review transition.');
    const {id,...body}=d;demand(await decisionDigest(body)===id,'INTEGRITY_MISMATCH','Review decision digest mismatch.');
    operations.add(d.request.operationId);latest.set(d.request.binding.threatId,d);previous=id;
  }
  demand(previous===value.headDigest,'INTEGRITY_MISMATCH','Review head does not match decision history.');
  return value as unknown as Journal;
}
export async function planReview(value:unknown,scope:Scope,request:ReviewRequest,revisionText:string,packText:string,proofText:string,now:string):Promise<{journal:Journal;decision:Decision;replayed:boolean}>{
  const before=await verifyJournal(value,scope);
  demand(validRequest(request,scope)&&timestamp(now),'INVALID_OPERATION','Invalid review request or rationale.');
  const proof=await verifyThreatEvidence(revisionText,packText,proofText);
  demand(proof.ok,'INVALID_OPERATION','Current threat evidence could not be reproduced.');
  const current=proof.provenance.threats.find(t=>t.id===request.binding.threatId);
  demand(current&&sameBinding(bindThreat(current),request.binding),'INVALID_OPERATION','Review must reference an exact current threat.');
  const replay=before.decisions.find(d=>d.request.operationId===request.operationId);
  if(replay){demand(JSON.stringify(replay.request)===JSON.stringify(request),'REPLAY_CONFLICT','Review operation reused with different content.');return {journal:before,decision:replay,replayed:true};}
  demand(request.expectedSequence===before.sequence,'STALE_GENERATION','Concurrent review changed history; reload before deciding.');
  demand(before.sequence<REVIEW_LIMITS.decisions,'CAPACITY_EXCEEDED','Review journal is full; existing decisions retained.');
  const previous=before.decisions.filter(d=>d.request.binding.threatId===request.binding.threatId).at(-1);
  demand(canTransition(previous,request.binding,request.state),'INVALID_OPERATION','Invalid review transition; explicitly reopen before another decision.');
  const body:Omit<Decision,'id'>={version:1,sequence:before.sequence+1,previousDigest:before.headDigest,reviewer:'local-demo',recordedAt:now,request:JSON.parse(JSON.stringify(request)) as ReviewRequest};
  const decision:Decision={...body,id:await decisionDigest(body)};
  const journal:Journal={...before,sequence:decision.sequence,headDigest:decision.id,decisions:[...before.decisions,decision]};
  demand(size(JSON.stringify(journal))<=REVIEW_LIMITS.journalBytes,'CAPACITY_EXCEEDED','Review journal byte budget exceeded.');
  return {journal,decision,replayed:false};
}
export function reviewRows(journal:Journal,proof:Provenance|null):ReviewRow[]{
  const histories=new Map<string,Decision[]>();
  for(const d of journal.decisions){const key=d.request.binding.threatId,history=histories.get(key)??[];history.push(d);histories.set(key,history);}
  const rows:ReviewRow[]=[];
  for(const threat of proof?.threats??[]){
    if(threat.project_id!==journal.scope.project)continue;
    const binding=bindThreat(threat),history=histories.get(threat.id)??[],last=history.at(-1),stale=!!last&&!sameBinding(last.request.binding,binding);
    rows.push({binding,state:stale?'proposed':last?.request.state??'proposed',presence:stale?'stale':'active',history,threat});histories.delete(threat.id);
  }
  for(const history of histories.values()){const last=history.at(-1)!;rows.push({binding:last.request.binding,state:last.request.state,presence:proof?'inactive':'unassessed',history});}
  return rows.sort((a,b)=>a.binding.threatId<b.binding.threatId?-1:a.binding.threatId>b.binding.threatId?1:0);
}

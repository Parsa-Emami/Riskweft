import {evaluateArchitecture,validEvaluationRequest,EVALUATION_LIMITS,type EvaluationReport,type EvaluationEnvelope,type EvaluationProgress,type Finding} from './evaluation.ts';
import {readDraft} from './editor.ts';
import {ArchitectureModel} from './model.ts';
import type {SemanticHash} from './contracts.ts';
import type {Scalar} from './rules/compiler.ts';
import type {EvidenceFact} from './rules/stride.ts';
export const EVIDENCE_ALGORITHM='riskweft-threat-evidence-v1-sha256' as const;
export const MITIGATION_ALGORITHM='riskweft-mitigation-v1-sha256' as const;
export const PROVENANCE_ALGORITHM='riskweft-provenance-v1-sha256' as const;
export type Digest<A extends string>={algorithm:A;digest:string};
export type Fact={subject:'source'|'target'|'flow'|'source-boundary'|'target-boundary';entity_id:string|null;field:string;state:'declared'|'missing'|'not-applicable'|'derived';value:Scalar};
export type Mitigation={id:string;algorithm:typeof MITIGATION_ALGORITHM;threat_id:string;rule_id:string;rule_version:number;description:string;status:'suggested';implementation_verified:false};
export type Threat={id:string;project_id:string;revision_id:string;semantic_hash:SemanticHash;evaluation_digest:string;pack_id:string;pack_version:number;pack_digest:string;rule_id:string;rule_version:number;flow_id:string;source_id:string;target_id:string;category:Finding['category'];severity:Finding['severity'];title:string;facts:Fact[];predicates:EvidenceFact[];assumptions:readonly string[];explanation:string;mitigation:Mitigation;evidence_hash:Digest<typeof EVIDENCE_ALGORITHM>};
export type Provenance={version:1;evaluation_digest:string;threats:Threat[];provenance_hash:Digest<typeof PROVENANCE_ALGORITHM>};
export type ThreatResult={ok:true;report:EvaluationReport;provenance:Provenance}|{ok:false;code:string;message:string};
type Options={signal?:AbortSignal;deadlineMs?:number;onProgress?:(progress:EvaluationProgress)=>void};
const encoder=new TextEncoder();
const fail=(code:string,message:string):ThreatResult=>({ok:false,code,message});
class ProvenanceError extends Error{readonly code:string;constructor(code:string,message:string){super(message);this.code=code;}}
function requireFact(value:unknown,code:string,message:string):asserts value{if(!value)throw new ProvenanceError(code,message);}
async function digest<A extends string>(algorithm:A,body:unknown):Promise<Digest<A>>{
  requireFact(globalThis.crypto?.subtle,'HASH_UNAVAILABLE','Secure evidence digest provider unavailable.');
  try{const hash=await crypto.subtle.digest('SHA-256',encoder.encode(algorithm+'\n'+JSON.stringify(body)));return {algorithm,digest:Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('')};}
  catch{throw new ProvenanceError('HASH_UNAVAILABLE','Secure evidence digest failed.');}
}
function fact(subject:Fact['subject'],entity_id:string|null,field:string,value:Scalar|undefined,derived=false):Fact{
  return {subject,entity_id,field,state:derived?'derived':entity_id===null?'not-applicable':value===undefined?'missing':'declared',value:value??null};
}
function contextualFacts(model:ArchitectureModel,finding:Finding):Fact[]{
  const flow=model.flow(finding.flow_id);
  requireFact(flow&&flow.source_id===finding.source_id&&flow.target_id===finding.target_id,'INVALID_PROVENANCE','Finding flow reference is invalid.');
  const source=model.component(flow.source_id),target=model.component(flow.target_id);
  requireFact(source&&target,'INVALID_PROVENANCE','Finding endpoint reference is invalid.');
  const facts:Fact[]=[];
  for(const [role,component] of [['source',source],['target',target]] as const){
    const boundary=component.boundary_id===null?undefined:model.boundary(component.boundary_id);
    requireFact(component.boundary_id===null||boundary,'INVALID_PROVENANCE','Finding boundary reference is invalid.');
    facts.push(fact(role,component.id,'kind',component.kind),fact(role,component.id,'name',component.name),fact(role,component.id,'owner',component.owner),fact(role,component.id,'boundary_id',component.boundary_id));
    const subject=role==='source'?'source-boundary':'target-boundary';
    facts.push(fact(subject,component.boundary_id,'id',boundary?.id),fact(subject,component.boundary_id,'name',boundary?.name),fact(subject,component.boundary_id,'owner',boundary?.owner));
  }
  facts.push(fact('flow',flow.id,'source_id',flow.source_id),fact('flow',flow.id,'target_id',flow.target_id),fact('flow',flow.id,'protocol',flow.protocol),fact('flow',flow.id,'authentication',flow.authentication),fact('flow',flow.id,'data_classification',flow.data_classification),fact('flow',flow.id,'crossing',model.crossesBoundary(flow.id),true));
  return facts;
}
export async function evaluateThreats(revisionText:unknown,packText:unknown,options:Options={}):Promise<ThreatResult>{
  const start=performance.now(),duration=options.deadlineMs??EVALUATION_LIMITS.deadlineMs;
  const checkpoint=()=>{
    requireFact(!options.signal?.aborted,'CANCELLED','Threat evaluation cancelled; no partial report.');
    requireFact(Number.isFinite(duration)&&duration>0&&duration<=EVALUATION_LIMITS.deadlineMs&&performance.now()-start<duration,'DEADLINE_EXCEEDED','Threat evaluation deadline exceeded.');
  };
  try{
    checkpoint();
    const evaluated=await evaluateArchitecture(revisionText,packText,{...options,deadlineMs:duration-(performance.now()-start)});
    if(!evaluated.ok)return evaluated;
    checkpoint();
    requireFact(typeof revisionText==='string','INVALID_REQUEST','Missing revision.');
    const draft=readDraft(revisionText);if(!draft.ok)return draft;
    const model=ArchitectureModel.from(draft.revision),report=evaluated.report,threats:Threat[]=[],ids=new Set<string>(),mitigations=new Set<string>();
    const assumptions=Object.freeze(['Model declarations are not runtime verification.','A matched rule indicates a risk hypothesis, not proof of vulnerability.','Suggested mitigation is not evidence that a control exists or works.']);
    let bytes=encoder.encode(JSON.stringify(report)).byteLength;
    for(const finding of report.findings){
      checkpoint();
      requireFact(!ids.has(finding.id),'DUPLICATE_THREAT','Duplicate threat identity.');
      ids.add(finding.id);
      const facts=contextualFacts(model,finding);
      const mitigationIdentity=await digest(MITIGATION_ALGORITHM,[finding.id,finding.mitigation]);
      requireFact(!mitigations.has(mitigationIdentity.digest),'DUPLICATE_MITIGATION','Duplicate mitigation identity.');
      mitigations.add(mitigationIdentity.digest);
      const mitigation:Mitigation={id:mitigationIdentity.digest,algorithm:MITIGATION_ALGORITHM,threat_id:finding.id,rule_id:finding.rule_id,rule_version:finding.rule_version,description:finding.mitigation,status:'suggested',implementation_verified:false};
      const body={id:finding.id,project_id:report.project_id,revision_id:report.revision_id,semantic_hash:report.semantic_hash,evaluation_digest:report.evaluation_hash.digest,pack_id:report.pack_id,pack_version:report.pack_version,pack_digest:report.pack_digest,rule_id:finding.rule_id,rule_version:finding.rule_version,flow_id:finding.flow_id,source_id:finding.source_id,target_id:finding.target_id,category:finding.category,severity:finding.severity,title:finding.title,facts,predicates:finding.facts,assumptions,explanation:finding.explanation,mitigation};
      const threat:Threat={...body,evidence_hash:await digest(EVIDENCE_ALGORITHM,body)};
      bytes+=encoder.encode(JSON.stringify(threat)).byteLength+1;
      requireFact(bytes<=EVALUATION_LIMITS.resultBytes-4096,'LIMIT_EXCEEDED','Combined evaluation and provenance exceeds byte budget.');
      threats.push(threat);
      if(threats.length%16===0)await new Promise<void>(resolve=>setTimeout(resolve,0));
    }
    const body={version:1 as const,evaluation_digest:report.evaluation_hash.digest,threats};
    const result:ThreatResult={ok:true,report,provenance:{...body,provenance_hash:await digest(PROVENANCE_ALGORITHM,body)}};
    checkpoint();
    requireFact(encoder.encode(JSON.stringify(result)).byteLength<=EVALUATION_LIMITS.resultBytes,'LIMIT_EXCEEDED','Combined result exceeds byte budget.');
    return result;
  }catch(error){return error instanceof ProvenanceError?fail(error.code,error.message):fail('PROVENANCE_FAILED','Threat provenance rejected; no partial report.');}
}
export async function verifyThreatEvidence(revisionText:unknown,packText:unknown,claimedText:unknown,options:Options={}):Promise<ThreatResult>{
  if(typeof claimedText!=='string'||claimedText.length>EVALUATION_LIMITS.resultBytes||encoder.encode(claimedText).byteLength>EVALUATION_LIMITS.resultBytes)return fail('INVALID_PROVENANCE','Expected bounded canonical result text.');
  const actual=await evaluateThreats(revisionText,packText,options);
  if(!actual.ok)return actual;
  return JSON.stringify(actual)===claimedText?actual:fail('PROVENANCE_MISMATCH','Claimed evidence does not match the captured revision and rule pack.');
}
export async function dispatchThreatEvaluation(value:unknown,send:(message:EvaluationEnvelope)=>void,progress=true):Promise<void>{
  if(!value||typeof value!=='object'||!('id' in value)||typeof value.id!=='number'||!Number.isSafeInteger(value.id)||value.id<1)return;
  const id=value.id;
  const result=validEvaluationRequest(value)?await evaluateThreats(value.revisionText,value.packText,{onProgress:progress?p=>send({protocol:1,id,type:'progress',...p}):undefined}):fail('INVALID_REQUEST','Unsupported evaluation request.');
  send({protocol:1,id,type:'result',text:JSON.stringify(result)});
}

import {compileRulePack,createRuleProbe,readFlowFacts,RULE_LIMITS,type Rule} from './rules/compiler.ts';
import {readDraft} from './editor.ts';
import {semanticHash} from './canonical.ts';
import {ArchitectureModel} from './model.ts';
import {MAX_REVISION_BYTES,DEADLINE_MS,type SemanticHash} from './contracts.ts';
import type {EvidenceFact} from './rules/stride.ts';
export const EVALUATION_ALGORITHM='riskweft-evaluation-v1-sha256' as const;
export const FINDING_ID_ALGORITHM='riskweft-finding-v1-sha256' as const;
export const EVALUATION_LIMITS=Object.freeze({findings:4096,resultBytes:4194304,deadlineMs:DEADLINE_MS});
export type EvaluationRequest={protocol:1;id:number;revisionText:string;packText:string};
export type Finding={id:string;flow_id:string;source_id:string;target_id:string;crossing:boolean;rule_id:string;rule_version:number;category:Rule['category'];severity:Rule['severity'];title:string;mitigation:string;explanation:string;facts:EvidenceFact[]};
export type EvaluationReport={version:1;status:'complete';project_id:string;revision_id:string;semantic_hash:SemanticHash;pack_id:string;pack_version:number;pack_digest:string;finding_id_algorithm:typeof FINDING_ID_ALGORITHM;counts:{components:number;boundaries:number;flows:number;rules:number;evaluated_pairs:number;findings:number};findings:Finding[];evaluation_hash:{algorithm:typeof EVALUATION_ALGORITHM;digest:string}};
export type EvaluationResult={ok:true;report:EvaluationReport}|{ok:false;code:string;message:string};
export type EvaluationProgress={completed:number;total:number};
type Options={signal?:AbortSignal;deadlineMs?:number;onProgress?:(progress:EvaluationProgress)=>void};
const encoder=new TextEncoder(),size=(s:string)=>encoder.encode(s).byteLength;
const compare=(a:string,b:string)=>a<b?-1:a>b?1:0;
const fail=(code:string,message:string):EvaluationResult=>({ok:false,code,message});
class EvaluationError extends Error{readonly code:string;constructor(code:string,message:string){super(message);this.code=code;}}
function requireEvaluation(value:unknown,code:string,message:string):asserts value{if(!value)throw new EvaluationError(code,message);}
async function sha(text:string):Promise<string>{
  requireEvaluation(!!globalThis.crypto?.subtle,'HASH_UNAVAILABLE','Secure digest provider unavailable.');
  try{return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(text))),b=>b.toString(16).padStart(2,'0')).join('');}
  catch{throw new EvaluationError('HASH_UNAVAILABLE','Secure digest failed.');}
}
export function validEvaluationRequest(value:unknown):value is EvaluationRequest{
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.getPrototypeOf(value)!==Object.prototype)return false;
  const x=value as Record<string,unknown>;
  return Object.keys(x).length===4&&['protocol','id','revisionText','packText'].every(k=>Object.hasOwn(x,k))&&x.protocol===1&&typeof x.id==='number'&&Number.isSafeInteger(x.id)&&x.id>0&&typeof x.revisionText==='string'&&typeof x.packText==='string';
}
export async function evaluateArchitecture(revisionText:unknown,packText:unknown,options:Options={}):Promise<EvaluationResult>{
  const start=performance.now(),duration=options.deadlineMs??EVALUATION_LIMITS.deadlineMs;
  const checkpoint=()=>{
    requireEvaluation(!options.signal?.aborted,'CANCELLED','Evaluation cancelled; no partial report.');
    requireEvaluation(Number.isFinite(duration)&&duration>0&&duration<=EVALUATION_LIMITS.deadlineMs&&performance.now()-start<duration,'DEADLINE_EXCEEDED','Evaluation deadline exceeded; no partial report.');
  };
  try{
    checkpoint();
    requireEvaluation(typeof revisionText==='string'&&typeof packText==='string','INVALID_REQUEST','Expected revision and rule pack JSON text.');
    requireEvaluation(revisionText.length<=MAX_REVISION_BYTES&&size(revisionText)<=MAX_REVISION_BYTES,'INPUT_TOO_LARGE','Revision exceeds byte limit.');
    requireEvaluation(packText.length<=RULE_LIMITS.bytes&&size(packText)<=RULE_LIMITS.bytes,'LIMIT_EXCEEDED','Rule pack exceeds byte limit.');
    const draft=readDraft(revisionText);if(!draft.ok)return fail(draft.code,draft.message);
    checkpoint();
    const compiled=await compileRulePack(packText,{signal:options.signal,deadlineMs:duration-(performance.now()-start)});
    if(!compiled.ok)return fail(compiled.code,compiled.message);
    checkpoint();
    const {pack,digest}=compiled.compiled;
    requireEvaluation(draft.revision.rule_pack_digest===digest,'PACK_DIGEST_MISMATCH','Attach the digest of this exact compiled pack before evaluation.');
    const model=ArchitectureModel.from(draft.revision),identity=await semanticHash(draft.revision);
    const flows=[...model.revision.flows].sort((a,b)=>compare(a.id,b.id)),probes=pack.rules.map(rule=>({rule,probe:createRuleProbe(rule)}));
    const findings:Finding[]=[],ids=new Set<string>();
    let bytes=0,completed=0;
    options.onProgress?.({completed,total:flows.length});
    for(const flow of flows){
      checkpoint();
      const context=readFlowFacts(model,flow.id);
      const pending:Omit<Finding,'id'>[]=[];
      for(const {rule,probe} of probes){
        checkpoint();
        const result=probe(context);
        if(!result.matched)continue;
        requireEvaluation(findings.length+pending.length<EVALUATION_LIMITS.findings,'LIMIT_EXCEEDED','Finding count exceeds report limit; no partial report.');
        const facts=result.facts.map((fact,index)=>({field:fact.field,condition:rule.conditions[index],present:fact.actual!==undefined,actual:fact.actual??null,matched:fact.matched}));
        const explanation='Model predicates matched; review the indicated risk. '+facts.map(f=>f.field+' '+f.condition.op+('value' in f.condition?' '+JSON.stringify(f.condition.value):'')+'; observed '+(f.present?JSON.stringify(f.actual):'absent')+'; '+(f.matched?'matched':'not matched')).join(' | ');
        const finding={flow_id:flow.id,source_id:flow.source_id,target_id:flow.target_id,crossing:context.crossing===true,rule_id:rule.id,rule_version:rule.version,category:rule.category,severity:rule.severity,title:rule.title,mitigation:rule.mitigation,explanation,facts};
        pending.push(finding);
      }
      for(const finding of await Promise.all(pending.map(async finding=>({id:await sha(FINDING_ID_ALGORITHM+'\n'+JSON.stringify([model.revision.project_id,pack.id,finding.rule_id,finding.rule_version,flow.id])),...finding})))){
        checkpoint();
        requireEvaluation(!ids.has(finding.id),'DUPLICATE_FINDING','Duplicate finding identity; no partial report.');
        ids.add(finding.id);bytes+=size(JSON.stringify(finding))+1;
        requireEvaluation(bytes<=EVALUATION_LIMITS.resultBytes-4096,'LIMIT_EXCEEDED','Evaluation report exceeds byte budget; no partial report.');
        findings.push(finding);
      }
      completed++;
      if(completed%16===0||completed===flows.length)options.onProgress?.({completed,total:flows.length});
      if(completed%16===0)await new Promise<void>(resolve=>setTimeout(resolve,0));
    }
    checkpoint();
    const report={version:1 as const,status:'complete' as const,project_id:model.revision.project_id,revision_id:model.revision.revision_id,semantic_hash:identity,pack_id:pack.id,pack_version:pack.version,pack_digest:digest,finding_id_algorithm:FINDING_ID_ALGORITHM,counts:{components:model.revision.components.length,boundaries:model.revision.trust_boundaries.length,flows:flows.length,rules:pack.rules.length,evaluated_pairs:flows.length*pack.rules.length,findings:findings.length},findings};
    const evaluation_hash={algorithm:EVALUATION_ALGORITHM,digest:await sha(EVALUATION_ALGORITHM+'\n'+JSON.stringify(report))};
    const result:EvaluationResult={ok:true,report:{...report,evaluation_hash}};
    checkpoint();
    requireEvaluation(size(JSON.stringify(result))<=EVALUATION_LIMITS.resultBytes,'LIMIT_EXCEEDED','Evaluation result exceeds byte budget.');
    return result;
  }catch(error){return error instanceof EvaluationError?fail(error.code,error.message):fail('EVALUATION_FAILED','Evaluation rejected; no partial report.');}
}
export type EvaluationEnvelope={protocol:1;id:number;type:'progress';completed:number;total:number}|{protocol:1;id:number;type:'result';text:string};
export async function dispatchEvaluation(value:unknown,send:(message:EvaluationEnvelope)=>void,progress=true):Promise<void>{
  if(!value||typeof value!=='object'||!('id' in value)||typeof value.id!=='number'||!Number.isSafeInteger(value.id)||value.id<1)return;
  const id=value.id;
  const result=validEvaluationRequest(value)?await evaluateArchitecture(value.revisionText,value.packText,{onProgress:progress?p=>send({protocol:1,id,type:'progress',...p}):undefined}):fail('INVALID_REQUEST','Unsupported evaluation request.');
  send({protocol:1,id,type:'result',text:JSON.stringify(result)});
}

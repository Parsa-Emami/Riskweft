import bundled from './stride-pack.json' with {type:'json'};
import {compileRulePack,probeRule,RULE_LIMITS,type Field,type Scalar,type Condition,type Rule,type RulePack} from './compiler.ts';
import {readDraft} from '../editor.ts';
import {semanticHash} from '../canonical.ts';
import type {SemanticHash} from '../contracts.ts';
export const bundledStrideText=JSON.stringify(bundled,null,2);
export type EvidenceFact={field:Field;condition:Condition;present:boolean;actual:Scalar;matched:boolean};
export type ContextOutcome={id:string;version:number;title:string;category:Rule['category'];severity:Rule['severity'];mitigation:string;matched:boolean;explanation:string;facts:EvidenceFact[]};
export type ContextResult={ok:true;scope:'single-flow-preview';project_id:string;revision_id:string;flow_id:string;semantic_hash:SemanticHash;pack_digest:string;pack_id:string;pack_version:number;outcomes:ContextOutcome[]}|{ok:false;code:string;message:string};
type Options={signal?:AbortSignal;deadlineMs?:number};
const failure=(code:string,message:string):ContextResult=>({ok:false,code,message});
export async function inspectStride(text:unknown,flowId:unknown,options:Options={}):Promise<ContextResult>{
  const start=performance.now(),duration=options.deadlineMs??RULE_LIMITS.deadlineMs;
  const stopped=()=>options.signal?.aborted?'CANCELLED':!Number.isFinite(duration)||duration<=0||duration>RULE_LIMITS.deadlineMs||performance.now()-start>=duration?'DEADLINE_EXCEEDED':null;
  const interrupted=(code:string)=>failure(code,'Context inspection stopped without results.');
  try{
    let code=stopped();if(code)return interrupted(code);
    if(typeof text!=='string'||typeof flowId!=='string'||!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(flowId))return failure('INVALID_REQUEST','Select a valid flow from a JSON revision.');
    const draft=readDraft(text);if(!draft.ok)return failure(draft.code,draft.message);
    if(!draft.revision.flows.some(flow=>flow.id===flowId))return failure('UNKNOWN_FLOW','Selected flow is not present in the draft.');
    const compiled=await compileRulePack(bundledStrideText,{signal:options.signal,deadlineMs:duration-(performance.now()-start)});
    if(!compiled.ok)return failure(compiled.code,compiled.message);
    code=stopped();if(code)return interrupted(code);
    if(draft.revision.rule_pack_digest!==compiled.compiled.digest)return failure('PACK_DIGEST_MISMATCH','Compile and attach the bundled STRIDE digest to this draft before inspecting.');
    const hash=await semanticHash(draft.revision),outcomes:ContextOutcome[]=[];
    for(const rule of compiled.compiled.pack.rules){
      code=stopped();if(code)return interrupted(code);
      const probe=probeRule(rule,draft.revision,flowId);
      const facts=probe.facts.map((fact,index)=>({field:fact.field,condition:rule.conditions[index],present:fact.actual!==undefined,actual:fact.actual??null,matched:fact.matched}));
      const explanation=(probe.matched?'Model predicates matched. Review the indicated risk; this is not proof of vulnerability.':'Model predicates did not match; this does not establish safety.')+' '+facts.map(f=>f.field+' '+f.condition.op+('value' in f.condition?' '+JSON.stringify(f.condition.value):'')+'; observed '+(f.present?JSON.stringify(f.actual):'absent')+'; '+(f.matched?'matched':'not matched')).join(' | ');
      outcomes.push({id:rule.id,version:rule.version,title:rule.title,category:rule.category,severity:rule.severity,mitigation:rule.mitigation,matched:probe.matched,explanation,facts});
    }
    code=stopped();if(code)return interrupted(code);
    return {ok:true,scope:'single-flow-preview',project_id:draft.revision.project_id,revision_id:draft.revision.revision_id,flow_id:flowId,semantic_hash:hash,pack_digest:compiled.compiled.digest,pack_id:compiled.compiled.pack.id,pack_version:compiled.compiled.pack.version,outcomes};
  }catch{return failure('INSPECTION_FAILED','Context inspection rejected.');}
}
export async function compileBundledStride(){return compileRulePack(bundledStrideText);}

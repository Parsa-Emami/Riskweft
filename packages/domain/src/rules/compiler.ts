import schema from '../../../../contracts/rule-pack.schema.json' with {type:'json'};
import {matchesContract,DEADLINE_MS,MAX_REVISION_BYTES,type ArchitectureRevision} from '../contracts.ts';
import {parseStrictJson,JsonInputError} from '../strict-json.ts';
import {readDraft} from '../editor.ts';
import {ArchitectureModel} from '../model.ts';

export const RULE_HASH_ALGORITHM='riskweft-rule-pack-v1-sha256' as const;
export const RULE_LIMITS=Object.freeze({bytes:131072,rules:64,conditions:16,deadlineMs:DEADLINE_MS});
export const RULE_FIELDS=['flow.protocol','flow.authentication','flow.data_classification','source.kind','target.kind','source.boundary_id','target.boundary_id','source.owner','target.owner','crossing'] as const;
export const RULE_OPERATORS=['eq','neq','missing','present'] as const;
export type Field=typeof RULE_FIELDS[number];
export type Scalar=string|boolean|null;
export type Condition={field:Field;op:'eq'|'neq';value:Scalar}|{field:Field;op:'missing'|'present'};
export type Rule={id:string;version:number;title:string;category:'spoofing'|'tampering'|'repudiation'|'information-disclosure'|'denial-of-service'|'elevation-of-privilege';severity:'info'|'low'|'medium'|'high'|'critical';mitigation:string;target:'flow';match:'all'|'any';conditions:Condition[]};
export type RulePack={schema_version:1;id:string;version:number;rules:Rule[]};
export type RuleCode='INVALID_JSON'|'UNSAFE_KEY'|'DUPLICATE_KEY'|'UNSUPPORTED_VERSION'|'INVALID_PACK'|'UNKNOWN_OPERATOR'|'UNKNOWN_FIELD'|'INVALID_OPERAND'|'DUPLICATE_RULE_ID'|'DUPLICATE_CONDITION'|'LIMIT_EXCEEDED'|'DEADLINE_EXCEEDED'|'CANCELLED'|'HASH_UNAVAILABLE'|'INVALID_REQUEST'|'WORKER_FAILED'|'DRAFT_CHANGED';
export type CompiledPack={algorithm:typeof RULE_HASH_ALGORITHM;digest:string;pack:RulePack};
export type CompilationResult={ok:true;compiled:CompiledPack}|{ok:false;code:RuleCode;message:string};
type Options={signal?:AbortSignal;deadlineMs?:number};
const compare=(a:string,b:string)=>a<b?-1:a>b?1:0;
const allowed=(list:readonly string[],x:unknown):x is string=>typeof x==='string'&&list.includes(x);
class CompileError extends Error{readonly code:RuleCode;constructor(code:RuleCode,message:string){super(message);this.code=code;}}
function requireRule(value:unknown,code:RuleCode,message:string):asserts value{if(!value)throw new CompileError(code,message);}
function object(value:unknown):value is Record<string,unknown>{return value!==null&&typeof value==='object'&&!Array.isArray(value)&&Object.getPrototypeOf(value)===Object.prototype;}
const optionalFields=new Set<Field>(['flow.protocol','flow.authentication','flow.data_classification','source.owner','target.owner']);
const idValid=(id:unknown):id is string=>typeof id==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(id)&&!['constructor','prototype','__proto__'].includes(id);
function canonicalCondition(c:Condition):Condition{return c.op==='eq'||c.op==='neq'?{field:c.field,op:c.op,value:c.value}:{field:c.field,op:c.op};}
function validateCondition(value:unknown):asserts value is Condition{
  requireRule(object(value),'INVALID_PACK','Expected a declarative condition.');
  requireRule(allowed(RULE_OPERATORS,value.op),'UNKNOWN_OPERATOR','Unsupported rule operator.');
  requireRule(allowed(RULE_FIELDS,value.field),'UNKNOWN_FIELD','Unsupported rule field.');
  const field=value.field as Field,op=value.op;
  if(op==='missing'||op==='present'){
    requireRule(optionalFields.has(field)&&!Object.hasOwn(value,'value'),'INVALID_OPERAND','Presence operators require an optional field and no operand.');return;
  }
  requireRule(Object.hasOwn(value,'value'),'INVALID_OPERAND','Comparison requires an operand.');
  const operand=value.value;
  if(field==='crossing')requireRule(typeof operand==='boolean','INVALID_OPERAND','Crossing requires a Boolean.');
  else if(field.endsWith('.kind'))requireRule(allowed(['external-actor','process','data-store'],operand),'INVALID_OPERAND','Invalid component kind.');
  else if(field.endsWith('.boundary_id'))requireRule(operand===null||idValid(operand),'INVALID_OPERAND','Boundary operand must be null or a valid identifier.');
  else requireRule(typeof operand==='string'&&Array.from(operand).length>=1&&Array.from(operand).length<=(field==='flow.protocol'?64:128),'INVALID_OPERAND','Text operand is outside its field bounds.');
}
export async function compileRulePack(text:unknown,options:Options={}):Promise<CompilationResult>{
  const start=performance.now(),duration=options.deadlineMs??RULE_LIMITS.deadlineMs;
  const checkpoint=()=>{requireRule(!options.signal?.aborted,'CANCELLED','Compilation cancelled.');requireRule(Number.isFinite(duration)&&duration>0&&duration<=RULE_LIMITS.deadlineMs&&performance.now()-start<duration,'DEADLINE_EXCEEDED','Compilation deadline exceeded.');};
  try{
    checkpoint();
    requireRule(typeof text==='string','INVALID_REQUEST','Expected rule pack JSON text.');
    requireRule(text.length<=RULE_LIMITS.bytes&&new TextEncoder().encode(text).byteLength<=RULE_LIMITS.bytes,'LIMIT_EXCEEDED','Rule pack exceeds byte limit.');
    let value:unknown;
    try{value=parseStrictJson(text);}catch(error){const code=error instanceof JsonInputError?error.code:'INVALID_JSON';throw new CompileError(code==='JSON_DEPTH_EXCEEDED'?'LIMIT_EXCEEDED':code==='UNSAFE_KEY'?'UNSAFE_KEY':code==='DUPLICATE_KEY'?'DUPLICATE_KEY':'INVALID_JSON','Invalid or ambiguous rule pack JSON.');}
    checkpoint();
    requireRule(object(value),'INVALID_PACK','Expected a rule pack object.');
    requireRule(value.schema_version===1,'UNSUPPORTED_VERSION','Unsupported rule pack schema version.');
    requireRule(idValid(value.id),'INVALID_PACK','Invalid pack identifier.');
    requireRule(Array.isArray(value.rules)&&value.rules.length>0,'INVALID_PACK','A pack needs at least one rule.');
    requireRule(value.rules.length<=RULE_LIMITS.rules,'LIMIT_EXCEEDED','Rule count exceeds limit.');
    const ids=new Set<string>();
    for(const entry of value.rules){
      checkpoint();
      requireRule(object(entry)&&idValid(entry.id),'INVALID_PACK','Invalid rule identifier or object.');
      requireRule(!ids.has(entry.id),'DUPLICATE_RULE_ID','Duplicate rule identifier.');ids.add(entry.id);
      requireRule(Array.isArray(entry.conditions)&&entry.conditions.length>0,'INVALID_PACK','A rule needs at least one condition.');
      requireRule(entry.conditions.length<=RULE_LIMITS.conditions,'LIMIT_EXCEEDED','Condition count exceeds limit.');
      const predicates=new Set<string>();
      for(const condition of entry.conditions){checkpoint();validateCondition(condition);const key=JSON.stringify(canonicalCondition(condition));requireRule(!predicates.has(key),'DUPLICATE_CONDITION','Duplicate condition.');predicates.add(key);}
    }
    requireRule(matchesContract(value,schema as unknown as Parameters<typeof matchesContract>[1]),'INVALID_PACK','Rule pack does not match the strict v1 contract.');
    const packValue=value as unknown as RulePack;
    const pack:RulePack={schema_version:1,id:packValue.id,version:packValue.version,rules:[...packValue.rules].sort((a,b)=>compare(a.id,b.id)).map(r=>({id:r.id,version:r.version,title:r.title,category:r.category,severity:r.severity,mitigation:r.mitigation,target:'flow',match:r.match,conditions:r.conditions.map(canonicalCondition).sort((a,b)=>compare(JSON.stringify(a),JSON.stringify(b)))}))};
    checkpoint();requireRule(!!globalThis.crypto?.subtle,'HASH_UNAVAILABLE','Secure digest provider unavailable.');
    let bytes:ArrayBuffer;
    try{bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(RULE_HASH_ALGORITHM+'\n'+JSON.stringify(pack)));}catch{throw new CompileError('HASH_UNAVAILABLE','Secure digest failed.');}
    checkpoint();
    return {ok:true,compiled:{algorithm:RULE_HASH_ALGORITHM,digest:Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join(''),pack}};
  }catch(error){return error instanceof CompileError?{ok:false,code:error.code,message:error.message}:{ok:false,code:'INVALID_PACK',message:'Rule pack rejected.'};}
}
export function attachRuleDigest(text:string,digest:string):{ok:true;text:string}|{ok:false;code:string;message:string}{
  if(!/^[a-f0-9]{64}$/.test(digest))return {ok:false,code:'INVALID_PACK',message:'Invalid compiled digest.'};
  const draft=readDraft(text);if(!draft.ok)return draft;
  const output=JSON.stringify({...draft.revision,rule_pack_digest:digest},null,2);
  if(new TextEncoder().encode(output).byteLength>MAX_REVISION_BYTES)return {ok:false,code:'INPUT_TOO_LARGE',message:'Draft exceeds revision size limit.'};
  const verified=readDraft(output);return verified.ok?{ok:true,text:output}:verified;
}
export type FlowFacts=Readonly<Record<Field,Scalar|undefined>>;
export function readFlowFacts(model:ArchitectureModel,flowId:string):FlowFacts{
  const flow=model.flow(flowId);
  if(!flow)throw new Error('Unknown flow.');
  const source=model.component(flow.source_id)!,target=model.component(flow.target_id)!;
  return Object.freeze({'flow.protocol':flow.protocol,'flow.authentication':flow.authentication,'flow.data_classification':flow.data_classification,'source.kind':source.kind,'target.kind':target.kind,'source.boundary_id':source.boundary_id,'target.boundary_id':target.boundary_id,'source.owner':source.owner,'target.owner':target.owner,crossing:model.crossesBoundary(flow.id)});
}
export function createRuleProbe(rule:Rule):(facts:FlowFacts)=>{matched:boolean;facts:{field:Field;actual:Scalar|undefined;matched:boolean}[]}{
  requireRule(object(rule)&&matchesContract(rule,schema.properties.rules.items as unknown as Parameters<typeof matchesContract>[1])&&idValid(rule.id)&&rule.conditions.length>0&&rule.conditions.length<=RULE_LIMITS.conditions,'INVALID_PACK','Unvalidated rule supplied to predicate probe.');
  const seen=new Set<string>();
  for(const condition of rule.conditions){validateCondition(condition);const key=JSON.stringify(canonicalCondition(condition));requireRule(!seen.has(key),'DUPLICATE_CONDITION','Duplicate condition.');seen.add(key);}
  const conditions=rule.conditions.map(canonicalCondition),match=rule.match;
  return facts=>{
    const outcomes=conditions.map(c=>{const actual=facts[c.field];const matched=c.op==='missing'?actual===undefined:c.op==='present'?actual!==undefined:'value' in c&&actual!==undefined&&(c.op==='eq'?actual===c.value:actual!==c.value);return {field:c.field,actual,matched};});
    return {matched:match==='all'?outcomes.every(x=>x.matched):outcomes.some(x=>x.matched),facts:outcomes};
  };
}
export function probeRule(rule:Rule,revision:ArchitectureRevision,flowId:string){
  return createRuleProbe(rule)(readFlowFacts(ArchitectureModel.from(revision),flowId));
}

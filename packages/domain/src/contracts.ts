import inputSchema from '../../../contracts/input.schema.json' with { type: 'json' };
import requestSchema from '../../../contracts/request.schema.json' with { type: 'json' };
import resultSchema from '../../../contracts/result.schema.json' with { type: 'json' };
import lifecycleSchema from '../../../contracts/lifecycle.schema.json' with { type: 'json' };
import limits from '../../../contracts/limits.json' with { type: 'json' };

export const ENGINE_VERSION = '0.0.4';
export const PROTOCOL_VERSION = 1;
export const MAX_REVISION_BYTES = limits.max_revision_bytes;
export const DEADLINE_MS = limits.deadline_ms;
export const LIMITS = Object.freeze({components:limits.max_components,flows:limits.max_flows,boundaries:limits.max_boundaries});
export type ComponentKind = 'external-actor' | 'process' | 'data-store';
export type ArchitectureComponent = {id:string;kind:ComponentKind;boundary_id:string|null;name?:string;owner?:string};
export type ArchitectureFlow = {id:string;source_id:string;target_id:string;protocol?:string;authentication?:string;data_classification?:string};
export type TrustBoundary = {id:string;name?:string;owner?:string};
export type ArchitectureRevision = {schema_version:1;project_id:string;revision_id:string;components:ArchitectureComponent[];flows:ArchitectureFlow[];trust_boundaries:TrustBoundary[];rule_pack_digest?:string;layout?:Record<string,{x:number;y:number}>};
export type ErrorCode = 'INVALID_REQUEST' | 'INVALID_JSON' | 'INPUT_TOO_LARGE' | 'UNSUPPORTED_VERSION' | 'INVALID_REVISION' | 'DUPLICATE_ID' | 'UNKNOWN_COMPONENT' | 'UNKNOWN_BOUNDARY' | 'HASH_UNAVAILABLE';
export type LifecycleCode = 'WORKER_UNAVAILABLE' | 'WORKER_CRASHED' | 'WORKER_DECODE_ERROR' | 'WORKER_REQUEST_FAILED' | 'WORKER_PROTOCOL_MISMATCH' | 'DEADLINE_EXCEEDED' | 'CANCELLED';
export type LifecycleError = {code:LifecycleCode;message:string};
export type Projection = {project_id:string;revision_id:string;component_ids:string[];flow_ids:string[];boundary_ids:string[];crossing_flow_ids:string[];counts:{components:number;flows:number;boundaries:number}};
export type Failure = {ok:false;error:{code:ErrorCode;message:string}};
export type SemanticHash = {algorithm:'riskweft-semantic-v1-sha256';digest:string};
export type Inspection = {ok:true;projection:Projection;semantic_hash?:SemanticHash}|Failure;
export type Health = {version:string;protocol:number;capability:'topology-inspection';coreReady:false};
export type Request = {protocol:1;id:number;operation:'health'}|{protocol:1;id:number;operation:'inspect';text:string};
export type Response = {protocol:1;id:number;result:{ok:true;health:Health}|Inspection};

type Schema = {type?:string;const?:unknown;enum?:unknown[];oneOf?:Schema[];properties?:Record<string,Schema>;required?:string[];additionalProperties?:boolean|Schema;propertyNames?:Schema;items?:Schema;maxItems?:number;uniqueItems?:boolean;maxProperties?:number;minLength?:number;maxLength?:number;pattern?:string;minimum?:number;maximum?:number;[key:string]:unknown};
const supported = new Set(['$schema','$id','title','description','type','const','enum','oneOf','properties','required','additionalProperties','propertyNames','items','maxItems','uniqueItems','maxProperties','minLength','maxLength','pattern','minimum','maximum']);
const plain = (v:unknown):v is Record<string,unknown> => v!==null&&typeof v==='object'&&!Array.isArray(v)&&(Object.getPrototypeOf(v)===Object.prototype||Object.getPrototypeOf(v)===null);
const safeKey = (key:string) => !['__proto__','prototype','constructor'].includes(key);
const length = (text:string) => { let count=0; for(const character of text){void character;count++;} return count; };
const dense = (value:unknown[]) => { for(let i=0;i<value.length;i++)if(!Object.hasOwn(value,i))return false;return Object.keys(value).length===value.length; };

export function matchesContract(value:unknown,schema:Schema):boolean {
  if(Object.keys(schema).some(k=>!supported.has(k)))return false;
  if(Object.hasOwn(schema,'const')&&!Object.is(value,schema.const))return false;
  if(schema.enum&&!schema.enum.some(x=>Object.is(x,value)))return false;
  if(schema.oneOf&&schema.oneOf.filter(s=>matchesContract(value,s)).length!==1)return false;
  switch(schema.type){
    case undefined:return true;
    case 'null':return value===null;
    case 'string':return typeof value==='string'&&(schema.minLength===undefined||length(value)>=schema.minLength)&&(schema.maxLength===undefined||length(value)<=schema.maxLength)&&(!schema.pattern||new RegExp(schema.pattern,'u').test(value));
    case 'integer':
    case 'number':return typeof value==='number'&&Number.isFinite(value)&&(schema.type!=='integer'||Number.isSafeInteger(value))&&(schema.minimum===undefined||value>=schema.minimum)&&(schema.maximum===undefined||value<=schema.maximum);
    case 'array':return Array.isArray(value)&&(schema.maxItems===undefined||value.length<=schema.maxItems)&&dense(value)&&(!schema.uniqueItems||new Set(value).size===value.length)&&(!schema.items||value.every(x=>matchesContract(x,schema.items!)));
    case 'object':{
      if(!plain(value))return false;
      const keys=Object.keys(value);
      if((schema.maxProperties!==undefined&&keys.length>schema.maxProperties)||!keys.every(safeKey)||(schema.required!==undefined&&!schema.required.every(k=>Object.hasOwn(value,k))))return false;
      for(const k of keys){
        if(schema.propertyNames&&!matchesContract(k,schema.propertyNames))return false;
        const child=schema.properties&&Object.hasOwn(schema.properties,k)?schema.properties[k]:undefined;
        if(child){if(!matchesContract(value[k],child))return false;}
        else if(schema.additionalProperties===false)return false;
        else if(typeof schema.additionalProperties==='object'&&!matchesContract(value[k],schema.additionalProperties))return false;
      }
      return true;
    }
    default:return false;
  }
}
export const validRevision = (value:unknown):value is ArchitectureRevision => matchesContract(value,inputSchema as unknown as Schema);
export const validRequest = (value:unknown):value is Request => matchesContract(value,requestSchema as unknown as Schema);
export const validLifecycleError = (value:unknown):value is LifecycleError => matchesContract(value,lifecycleSchema as unknown as Schema);
export function validResponse(value:unknown):value is Response {
  if(!matchesContract(value,resultSchema as unknown as Schema))return false;
  const r=value as Response;
  if(r.result.ok&&'projection' in r.result){
    const p=r.result.projection;
    const sorted=(ids:string[])=>ids.every((id,i)=>i===0||ids[i-1]<id);
    return [p.component_ids,p.flow_ids,p.boundary_ids,p.crossing_flow_ids].every(sorted)&&p.counts.components===p.component_ids.length&&p.counts.flows===p.flow_ids.length&&p.counts.boundaries===p.boundary_ids.length&&p.crossing_flow_ids.every(id=>p.flow_ids.includes(id));
  }
  return true;
}

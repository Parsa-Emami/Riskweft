import { ENGINE_VERSION, PROTOCOL_VERSION, MAX_REVISION_BYTES, validRevision, validRequest, validResponse, type ErrorCode, type Health, type Inspection, type Response } from './contracts.ts';
export * from './contracts.ts';

class DomainError extends Error {
  readonly code: ErrorCode;
  constructor(code: ErrorCode, message: string) { super(message); this.code = code; }
}
function requireValue(condition: unknown, code: ErrorCode, message: string): asserts condition {
  if (!condition) throw new DomainError(code, message);
}
function unique<T>(items: T[], getId: (item: T) => string): Map<string, T> {
  const result = new Map<string, T>();
  for (const item of items) {
    const key = getId(item);
    requireValue(!result.has(key), 'DUPLICATE_ID', 'Duplicate identifier in revision collection.');
    result.set(key, item);
  }
  return result;
}
export function health(): Health {
  return { version: ENGINE_VERSION, protocol: PROTOCOL_VERSION, capability: 'topology-inspection', coreReady: false };
}
export function inspectRevision(text: string): Inspection {
  try {
    requireValue(typeof text === 'string', 'INVALID_REQUEST', 'Expected revision JSON text.');
    requireValue(text.length <= MAX_REVISION_BYTES && new TextEncoder().encode(text).byteLength <= MAX_REVISION_BYTES, 'INPUT_TOO_LARGE', 'Revision exceeds the bootstrap input limit.');
    let parsed: unknown;
    try { parsed = JSON.parse(text); } catch { throw new DomainError('INVALID_JSON', 'Invalid revision JSON.'); }
    if(parsed!==null&&typeof parsed==='object'&&!Array.isArray(parsed)&&Object.hasOwn(parsed,'schema_version')){
      requireValue((parsed as {schema_version:unknown}).schema_version===1,'UNSUPPORTED_VERSION','Unsupported architecture revision version.');
    }
    requireValue(validRevision(parsed),'INVALID_REVISION','Architecture revision does not match contract v1.');
    const model=parsed, projectId=model.project_id, revisionId=model.revision_id;
    const boundaries=unique(model.trust_boundaries,item=>item.id);
    const components=unique(model.components.map(component=>{
      const boundary=component.boundary_id;
      requireValue(boundary===null||boundaries.has(boundary),'UNKNOWN_BOUNDARY','Component references an unknown boundary.');
      return {id:component.id,boundary};
    }),item=>item.id);
    const flows=unique(model.flows.map(flow=>{
      requireValue(components.has(flow.source_id)&&components.has(flow.target_id),'UNKNOWN_COMPONENT','Flow references an unknown component.');
      return {id:flow.id,source:flow.source_id,target:flow.target_id};
    }),item=>item.id);
    const crossing = [...flows.values()].filter(flow => components.get(flow.source)?.boundary !== components.get(flow.target)?.boundary).map(flow => flow.id).sort();
    return { ok:true, projection:{ project_id:projectId, revision_id:revisionId, component_ids:[...components.keys()].sort(), flow_ids:[...flows.keys()].sort(), boundary_ids:[...boundaries.keys()].sort(), crossing_flow_ids:crossing, counts:{components:components.size,flows:flows.size,boundaries:boundaries.size} } };
  } catch (error) {
    if (error instanceof DomainError) return {ok:false,error:{code:error.code,message:error.message}};
    return {ok:false,error:{code:'INVALID_REVISION',message:'Revision inspection failed.'}};
  }
}
export function dispatchRequest(input: unknown): Response | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const record = input as Record<string,unknown>;
  if (typeof record.id !== 'number' || !Number.isSafeInteger(record.id) || record.id < 1) return null;
  const requestId = record.id;
  const fail: Response = { protocol:1,id:requestId,result:{ok:false,error:{code:'INVALID_REQUEST',message:'Unsupported worker request.'}} };
  if(record.protocol!==PROTOCOL_VERSION)return fail;
  if(record.operation==='inspect'&&typeof record.text==='string'&&(record.text.length>MAX_REVISION_BYTES||new TextEncoder().encode(record.text).byteLength>MAX_REVISION_BYTES)){
    return {protocol:1,id:requestId,result:{ok:false,error:{code:'INPUT_TOO_LARGE',message:'Revision exceeds the bootstrap input limit.'}}};
  }
  if(!validRequest(input))return fail;
  const response:Response={protocol:1,id:requestId,result:input.operation==='health'?{ok:true,health:health()}:inspectRevision(input.text)};
  return validResponse(response)?response:fail;
}

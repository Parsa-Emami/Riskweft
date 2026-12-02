export const ENGINE_VERSION = '0.0.3';
export const PROTOCOL_VERSION = 1;
export const MAX_REVISION_BYTES = 1048576;
export const LIMITS = Object.freeze({ components: 200, flows: 500, boundaries: 200 });

export type ErrorCode = 'INVALID_REQUEST' | 'INVALID_JSON' | 'INPUT_TOO_LARGE' | 'UNSUPPORTED_VERSION' | 'INVALID_REVISION' | 'DUPLICATE_ID' | 'UNKNOWN_COMPONENT' | 'UNKNOWN_BOUNDARY';
export type Projection = {
  project_id: string;
  revision_id: string;
  component_ids: string[];
  flow_ids: string[];
  boundary_ids: string[];
  crossing_flow_ids: string[];
  counts: { components: number; flows: number; boundaries: number };
};
export type Failure = { ok: false; error: { code: ErrorCode; message: string } };
export type Inspection = { ok: true; projection: Projection } | Failure;
export type Health = { version: string; protocol: number; capability: 'topology-inspection'; coreReady: false };
export type Request = { protocol: 1; id: number; operation: 'health' } | { protocol: 1; id: number; operation: 'inspect'; text: string };
export type Response = { protocol: 1; id: number; result: { ok: true; health: Health } | Inspection };

class DomainError extends Error {
  readonly code: ErrorCode;
  constructor(code: ErrorCode, message: string) { super(message); this.code = code; }
}
function requireValue(condition: unknown, code: ErrorCode, message: string): asserts condition {
  if (!condition) throw new DomainError(code, message);
}
function object(value: unknown, allowed: readonly string[], required: readonly string[]): Record<string, unknown> {
  requireValue(value !== null && typeof value === 'object' && !Array.isArray(value), 'INVALID_REVISION', 'Expected a revision object.');
  const record = value as Record<string, unknown>;
  requireValue(Object.keys(record).every(key => allowed.includes(key)) && required.every(key => Object.hasOwn(record, key)), 'INVALID_REVISION', 'Missing or unknown revision field.');
  return record;
}
function id(value: unknown): string {
  requireValue(typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(value), 'INVALID_REVISION', 'Invalid stable identifier.');
  return value;
}
function list(value: unknown, limit: number): unknown[] {
  requireValue(Array.isArray(value) && value.length <= limit, 'INVALID_REVISION', 'Invalid or oversized revision collection.');
  return value;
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
    const fields = ['schema_version','project_id','revision_id','components','flows','trust_boundaries'];
    const model = object(parsed, [...fields,'layout'], fields);
    requireValue(model.schema_version === 1, 'UNSUPPORTED_VERSION', 'Unsupported bootstrap revision version.');
    const projectId = id(model.project_id), revisionId = id(model.revision_id);
    const boundaries = unique(list(model.trust_boundaries,LIMITS.boundaries).map(value => {
      const boundary = object(value,['id'],['id']); return { id: id(boundary.id) };
    }), item => item.id);
    const components = unique(list(model.components,LIMITS.components).map(value => {
      const component = object(value,['id','kind','boundary_id'],['id','kind','boundary_id']);
      requireValue(typeof component.kind === 'string' && ['external-actor','process','data-store'].includes(component.kind), 'INVALID_REVISION', 'Unsupported bootstrap component kind.');
      const boundary = component.boundary_id === null ? null : id(component.boundary_id);
      requireValue(boundary === null || boundaries.has(boundary), 'UNKNOWN_BOUNDARY', 'Component references an unknown boundary.');
      return { id: id(component.id), boundary };
    }), item => item.id);
    const flows = unique(list(model.flows,LIMITS.flows).map(value => {
      const flow = object(value,['id','source_id','target_id'],['id','source_id','target_id']);
      const source = id(flow.source_id), target = id(flow.target_id);
      requireValue(components.has(source) && components.has(target), 'UNKNOWN_COMPONENT', 'Flow references an unknown component.');
      return { id:id(flow.id), source, target };
    }), item => item.id);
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
  if (record.protocol !== PROTOCOL_VERSION) return fail;
  if (record.operation === 'health' && Object.keys(record).length === 3) return {protocol:1,id:requestId,result:{ok:true,health:health()}};
  if (record.operation === 'inspect' && Object.keys(record).length === 4 && typeof record.text === 'string') return {protocol:1,id:requestId,result:inspectRevision(record.text)};
  return fail;
}

import {validRevision,type ArchitectureRevision,type ArchitectureComponent,type ArchitectureFlow,type TrustBoundary,type Projection,type ErrorCode} from './contracts.ts';

export class DomainError extends Error {
  readonly code:ErrorCode;
  constructor(code:ErrorCode,message:string){super(message);this.code=code;}
}
export function requireValue(condition:unknown,code:ErrorCode,message:string):asserts condition {
  if(!condition)throw new DomainError(code,message);
}
export type SemanticRevision=Readonly<Omit<ArchitectureRevision,'components'|'flows'|'trust_boundaries'|'layout'>>&{
  readonly components:readonly Readonly<ArchitectureComponent>[];
  readonly flows:readonly Readonly<ArchitectureFlow>[];
  readonly trust_boundaries:readonly Readonly<TrustBoundary>[];
};
function index<T extends {id:string}>(items:readonly T[]):Map<string,Readonly<T>>{
  const result=new Map<string,Readonly<T>>();
  for(const item of items){
    requireValue(!result.has(item.id),'DUPLICATE_ID','Duplicate identifier in revision collection.');
    result.set(item.id,Object.freeze({...item}));
  }
  return result;
}
const sortedIds=(map:ReadonlyMap<string,unknown>)=>[...map.keys()].sort();
export class ArchitectureModel {
  readonly revision:SemanticRevision;
  readonly #components:ReadonlyMap<string,Readonly<ArchitectureComponent>>;
  readonly #flows:ReadonlyMap<string,Readonly<ArchitectureFlow>>;
  readonly #boundaries:ReadonlyMap<string,Readonly<TrustBoundary>>;
  private constructor(value:ArchitectureRevision){
    this.#boundaries=index(value.trust_boundaries);
    this.#components=index(value.components);
    for(const component of this.#components.values()){
      requireValue(component.boundary_id===null||this.#boundaries.has(component.boundary_id),'UNKNOWN_BOUNDARY','Component references an unknown boundary.');
    }
    this.#flows=index(value.flows);
    for(const flow of this.#flows.values()){
      requireValue(this.#components.has(flow.source_id)&&this.#components.has(flow.target_id),'UNKNOWN_COMPONENT','Flow references an unknown component.');
    }
    this.revision=Object.freeze({
      schema_version:1,project_id:value.project_id,revision_id:value.revision_id,
      ...(value.rule_pack_digest===undefined?{}:{rule_pack_digest:value.rule_pack_digest}),
      components:Object.freeze([...this.#components.values()]),
      flows:Object.freeze([...this.#flows.values()]),
      trust_boundaries:Object.freeze([...this.#boundaries.values()])
    });
    Object.freeze(this);
  }
  static from(value:unknown):ArchitectureModel{
    if(value!==null&&typeof value==='object'&&!Array.isArray(value)&&Object.hasOwn(value,'schema_version')){
      requireValue((value as {schema_version:unknown}).schema_version===1,'UNSUPPORTED_VERSION','Unsupported architecture revision version.');
    }
    requireValue(validRevision(value),'INVALID_REVISION','Architecture revision does not match contract v1.');
    return new ArchitectureModel(value);
  }
  component(id:string){return this.#components.get(id);}
  flow(id:string){return this.#flows.get(id);}
  boundary(id:string){return this.#boundaries.get(id);}
  members(boundaryId:string|null):readonly Readonly<ArchitectureComponent>[]{
    requireValue(boundaryId===null||this.#boundaries.has(boundaryId),'UNKNOWN_BOUNDARY','Unknown boundary.');
    return Object.freeze([...this.#components.values()].filter(c=>c.boundary_id===boundaryId).sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0));
  }
  crossesBoundary(flowId:string):boolean{
    const flow=this.#flows.get(flowId);
    requireValue(flow,'UNKNOWN_COMPONENT','Unknown flow in architecture revision.');
    return this.#components.get(flow.source_id)!.boundary_id!==this.#components.get(flow.target_id)!.boundary_id;
  }
  projection():Projection{
    return {project_id:this.revision.project_id,revision_id:this.revision.revision_id,
      component_ids:sortedIds(this.#components),flow_ids:sortedIds(this.#flows),boundary_ids:sortedIds(this.#boundaries),
      crossing_flow_ids:sortedIds(this.#flows).filter(id=>this.crossesBoundary(id)),
      counts:{components:this.#components.size,flows:this.#flows.size,boundaries:this.#boundaries.size}};
  }
}

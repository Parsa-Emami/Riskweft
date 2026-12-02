import { ENGINE_VERSION, PROTOCOL_VERSION, MAX_REVISION_BYTES, type Health, type Projection, type Request, type Response } from '../../../../packages/domain/src/index';

export type EngineState = { phase: 'stopped' | 'starting' | 'ready' | 'inspecting' | 'failed'; health: Health | null; projection: Projection | null; message: string };
function validProjection(value: unknown): value is Projection {
  if (!value || typeof value !== 'object') return false;
  const p=value as Projection;
  const ids=(v:unknown):v is string[]=>Array.isArray(v)&&v.every(x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(x));
  return typeof p.project_id==='string'&&typeof p.revision_id==='string'&&ids(p.component_ids)&&ids(p.flow_ids)&&ids(p.boundary_ids)&&ids(p.crossing_flow_ids)&&p.crossing_flow_ids.every(id=>p.flow_ids.includes(id))&&!!p.counts&&p.counts.components===p.component_ids.length&&p.counts.flows===p.flow_ids.length&&p.counts.boundaries===p.boundary_ids.length;
}
const initial = (): EngineState => ({phase:'stopped',health:null,projection:null,message:'Local worker stopped.'});
export class EngineClient {
  private worker: Worker | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private sequence = 0;
  private pending: {id:number;operation:Request['operation']} | null = null;
  private state = initial();
  private readonly publish: (state:EngineState)=>void;
  constructor(publish: (state:EngineState)=>void) { this.publish=publish; }
  private update(patch: Partial<EngineState>) { this.state={...this.state,...patch};this.publish(this.state); }
  private clearPending() { if(this.timer!==null)clearTimeout(this.timer);this.timer=null;this.pending=null; }
  private terminate() { this.clearPending();const worker=this.worker;this.worker=null;if(worker){worker.onmessage=null;worker.onerror=null;worker.onmessageerror=null;worker.terminate();} }
  private fail(message:string) { this.terminate();this.update({phase:'failed',health:null,projection:null,message}); }
  start() {
    this.terminate();this.update({phase:'starting',health:null,projection:null,message:'Starting local worker.'});
    try {
      const worker=new Worker(new URL('./worker.ts',import.meta.url),{type:'module',name:'riskweft-engine'});
      this.worker=worker;
      worker.onmessage=event=>{if(this.worker===worker)this.receive(event.data);};
      worker.onerror=event=>{event.preventDefault();if(this.worker===worker)this.fail('Local worker crashed or could not start.');};
      worker.onmessageerror=()=>{if(this.worker===worker)this.fail('Local worker response could not be decoded.');};
      this.send({protocol:1,id:++this.sequence,operation:'health'});
    } catch {this.fail('Local worker is unavailable.');}
  }
  private send(request:Request) {
    const worker=this.worker;
    if(!worker){this.fail('Local worker is unavailable.');return;}
    this.pending={id:request.id,operation:request.operation};
    this.timer=setTimeout(()=>{if(this.worker===worker&&this.pending?.id===request.id)this.fail('Local worker deadline exceeded.');},5000);
    try{worker.postMessage(request);}catch{this.fail('Local worker request failed.');}
  }
  inspect(text:string) {
    if(this.state.phase!=='ready')return;
    if(text.length>MAX_REVISION_BYTES||new TextEncoder().encode(text).byteLength>MAX_REVISION_BYTES){this.update({projection:null,message:'INPUT_TOO_LARGE: Revision exceeds the bootstrap input limit.'});return;}
    this.update({phase:'inspecting',projection:null,message:'Inspecting architecture revision locally.'});
    this.send({protocol:1,id:++this.sequence,operation:'inspect',text});
  }
  private receive(value:unknown) {
    if(!this.pending||!value||typeof value!=='object'){this.fail('Unexpected local worker response.');return;}
    const response=value as Response;
    if(response.protocol!==PROTOCOL_VERSION||response.id!==this.pending.id||!response.result||typeof response.result.ok!=='boolean'){this.fail('Local worker protocol mismatch.');return;}
    const operation=this.pending.operation;this.clearPending();
    const result=response.result;
    if(operation==='health'){
      if(!result.ok||!('health' in result)||!result.health||result.health.version!==ENGINE_VERSION||result.health.protocol!==PROTOCOL_VERSION||result.health.capability!=='topology-inspection'||result.health.coreReady!==false){this.fail('Local worker health contract mismatch.');return;}
      this.update({phase:'ready',health:result.health,message:'Local worker ready.'});return;
    }
    if(!result.ok){
      if(!result.error||typeof result.error.code!=='string'||typeof result.error.message!=='string'){this.fail('Malformed local worker error.');return;}
      this.update({phase:'ready',projection:null,message:result.error.code+': '+result.error.message});return;
    }
    if(!('projection' in result)||!validProjection(result.projection)){this.fail('Malformed local worker projection.');return;}
    this.update({phase:'ready',projection:result.projection,message:'Topology inspection complete.'});
  }
  stop(){this.terminate();this.state=initial();this.publish(this.state);}
  dispose(){this.terminate();}
}

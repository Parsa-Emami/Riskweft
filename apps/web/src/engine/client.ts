import { PROTOCOL_VERSION, MAX_REVISION_BYTES, DEADLINE_MS, dispatchHashedRequest, validResponse, validLifecycleError, type SemanticHash, type Health, type Projection, type Request, type LifecycleCode, type LifecycleError } from '../../../../packages/domain/src/index';

export type EngineState = { phase: 'stopped' | 'starting' | 'ready' | 'inspecting' | 'failed'; health: Health | null; projection: Projection | null; semanticHash: SemanticHash | null; message: string; lifecycleError: LifecycleError|null };
const initial = (): EngineState => ({phase:'stopped',health:null,projection:null,semanticHash:null,message:'Local worker stopped.',lifecycleError:null});
export class EngineClient {
  private worker: Worker | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private sequence = 0;
  private pending: Request | null = null;
  private verifying: Request | null = null;
  private state = initial();
  private readonly publish: (state:EngineState)=>void;
  constructor(publish: (state:EngineState)=>void) { this.publish=publish; }
  private update(patch: Partial<EngineState>) { this.state={...this.state,...patch};this.publish(this.state); }
  private clearPending() { if(this.timer!==null)clearTimeout(this.timer);this.timer=null;this.pending=null;this.verifying=null; }
  private terminate() { this.clearPending();const worker=this.worker;this.worker=null;if(worker){worker.onmessage=null;worker.onerror=null;worker.onmessageerror=null;worker.terminate();} }
  private fail(code:LifecycleCode,message:string) { this.terminate();const lifecycleError={code,message};if(!validLifecycleError(lifecycleError)){this.update({phase:'failed',health:null,projection:null,semanticHash:null,message:'Local worker error contract mismatch.',lifecycleError:{code:'WORKER_PROTOCOL_MISMATCH',message:'Local worker error contract mismatch.'}});return;}this.update({phase:'failed',health:null,projection:null,semanticHash:null,message,lifecycleError}); }
  start() {
    this.terminate();this.update({phase:'starting',health:null,projection:null,semanticHash:null,message:'Starting local worker.',lifecycleError:null});
    try {
      const worker=new Worker(new URL('./worker.ts',import.meta.url),{type:'module',name:'riskweft-engine'});
      this.worker=worker;
      worker.onmessage=event=>{if(this.worker===worker)void this.receive(event.data);};
      worker.onerror=event=>{event.preventDefault();if(this.worker===worker)this.fail('WORKER_CRASHED','Local worker crashed or could not start.');};
      worker.onmessageerror=()=>{if(this.worker===worker)this.fail('WORKER_DECODE_ERROR','Local worker response could not be decoded.');};
      this.send({protocol:1,id:++this.sequence,operation:'health'});
    } catch {this.fail('WORKER_UNAVAILABLE','Local worker is unavailable.');}
  }
  private send(request:Request) {
    const worker=this.worker;
    if(!worker){this.fail('WORKER_UNAVAILABLE','Local worker is unavailable.');return;}
    this.pending=request;
    this.timer=setTimeout(()=>{if(this.worker===worker&&this.pending?.id===request.id)this.fail('DEADLINE_EXCEEDED','Local worker deadline exceeded.');},DEADLINE_MS);
    try{worker.postMessage(request);}catch{this.fail('WORKER_REQUEST_FAILED','Local worker request failed.');}
  }
  inspect(text:string) {
    if(this.state.phase!=='ready')return;
    if(text.length>MAX_REVISION_BYTES||new TextEncoder().encode(text).byteLength>MAX_REVISION_BYTES){this.update({projection:null,semanticHash:null,message:'INPUT_TOO_LARGE: Revision exceeds the bootstrap input limit.'});return;}
    this.update({phase:'inspecting',projection:null,semanticHash:null,message:'Inspecting architecture revision locally.'});
    this.send({protocol:1,id:++this.sequence,operation:'inspect',text});
  }
  private async receive(value:unknown) {
    const request=this.pending,worker=this.worker;
    if(!request||this.verifying!==null||!validResponse(value)){this.fail('WORKER_PROTOCOL_MISMATCH','Unexpected local worker response.');return;}
    const response=value;
    if(response.protocol!==PROTOCOL_VERSION||response.id!==this.pending.id){this.fail('WORKER_PROTOCOL_MISMATCH','Local worker protocol mismatch.');return;}
    this.verifying=request;
    try{
      const verified=await dispatchHashedRequest(request);
      if(this.pending!==request||this.worker!==worker)return;
      if(!verified||JSON.stringify(verified)!==JSON.stringify(response)){this.fail('WORKER_PROTOCOL_MISMATCH','Local worker result does not match the captured request.');return;}
    }catch{if(this.pending===request&&this.worker===worker)this.fail('WORKER_PROTOCOL_MISMATCH','Local worker verification failed.');return;}
    const operation=request.operation;this.clearPending();
    const result=response.result;
    if(operation==='health'){
      if(!result.ok||!('health' in result)){this.fail('WORKER_PROTOCOL_MISMATCH','Local worker health contract mismatch.');return;}
      this.update({phase:'ready',health:result.health,message:'Local worker ready.'});return;
    }
    if(!result.ok){
      if(!result.error||typeof result.error.code!=='string'||typeof result.error.message!=='string'){this.fail('WORKER_PROTOCOL_MISMATCH','Malformed local worker error.');return;}
      this.update({phase:'ready',projection:null,semanticHash:null,message:result.error.code+': '+result.error.message});return;
    }
    if(!('projection' in result)||!result.semantic_hash){this.fail('WORKER_PROTOCOL_MISMATCH','Malformed local worker projection.');return;}
    this.update({phase:'ready',projection:result.projection,semanticHash:result.semantic_hash,message:'Topology inspection complete.'});
  }
  stop(){const cancelled=this.pending!==null;this.terminate();this.state=initial();if(cancelled)this.state={...this.state,message:'Local worker stopped; request cancelled.',lifecycleError:{code:'CANCELLED',message:'Request cancelled by local user.'}};this.publish(this.state);}
  dispose(){this.terminate();}
}

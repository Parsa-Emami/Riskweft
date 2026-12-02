import { ENGINE_VERSION, PROTOCOL_VERSION, MAX_REVISION_BYTES, validRequest, validResponse, type Health, type Inspection, type Response } from './contracts.ts';
export * from './contracts.ts';
import {parseStrictJson,JsonInputError} from './strict-json.ts';

import { ArchitectureModel, DomainError, requireValue } from './model.ts';
export { ArchitectureModel } from './model.ts';

export function health(): Health {
  return { version: ENGINE_VERSION, protocol: PROTOCOL_VERSION, capability: 'topology-inspection', coreReady: false };
}
export function inspectRevision(text: string): Inspection {
  try {
    requireValue(typeof text === 'string', 'INVALID_REQUEST', 'Expected revision JSON text.');
    requireValue(text.length <= MAX_REVISION_BYTES && new TextEncoder().encode(text).byteLength <= MAX_REVISION_BYTES, 'INPUT_TOO_LARGE', 'Revision exceeds the bootstrap input limit.');
    let parsed: unknown;
    try { parsed = parseStrictJson(text); } catch(error) { throw new DomainError(error instanceof JsonInputError&&error.code==='UNSAFE_KEY'?'INVALID_REVISION':'INVALID_JSON', 'Invalid revision JSON.'); }
    return {ok:true,projection:ArchitectureModel.from(parsed).projection()};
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

export async function dispatchHashedRequest(input:unknown):Promise<Response|null>{
  const response=dispatchRequest(input);
  if(!response||!response.result.ok||!('projection' in response.result))return response;
  try{
    const {hashRevisionText}=await import('./canonical.ts');
    const semantic_hash=await hashRevisionText((input as {text:string}).text);
    const hashed:Response={...response,result:{...response.result,semantic_hash}};
    return validResponse(hashed)?hashed:{protocol:1,id:response.id,result:{ok:false,error:{code:'HASH_UNAVAILABLE',message:'Invalid semantic hash result.'}}};
  }catch(error){
    return {protocol:1,id:response.id,result:{ok:false,error:{code:error instanceof DomainError?error.code:'HASH_UNAVAILABLE',message:'Semantic hash unavailable.'}}};
  }
}

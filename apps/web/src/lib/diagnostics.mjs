// Closed vocabularies: never accept arbitrary error text, URL, identity or model data.
export const DIAGNOSTIC_LIMIT=32;
const codes=new Set(['WEB_READY','WEB_UNAVAILABLE','HTTP_OK','HTTP_REJECTED','HTTP_UNAVAILABLE','ENGINE_READY','ENGINE_BUSY','ENGINE_STOPPED','ENGINE_STARTING','ENGINE_FAILED','PROVIDER_READY','PROVIDER_UNAVAILABLE','STORAGE_UNCHECKED','STORAGE_READ_VERIFIED','STORAGE_EMPTY_VERIFIED','STORAGE_UNAVAILABLE','STORAGE_BLOCKED','INTEGRITY_MISMATCH','QUOTA_EXCEEDED','CHECK_TIMEOUT','CHECK_FAILED']);
export function safeCode(value){return typeof value==='string'&&codes.has(value)?value:'CHECK_FAILED';}
export function createDiagnosticLog(){
 const entries=[];
 return Object.freeze({record(value){entries.push(safeCode(value));if(entries.length>DIAGNOSTIC_LIMIT)entries.shift();},snapshot(){return [...entries];}});
}
export function diagnosticDocument({web,engine,crypto,storage,quota},log){
 return {schema_version:1,scope:'browser-local-diagnostics',web:safeCode(web),engine:safeCode(engine),crypto:safeCode(crypto),storage:safeCode(storage),quota:safeCode(quota),server_engine_enabled:false,private_identity_enabled:false,core_ready:false,events:log.snapshot().slice(-DIAGNOSTIC_LIMIT).map(safeCode)};
}

import {parseStrictJson} from './strict-json.ts';
import {digestText,demand,StorageError,type Scope} from './storage.ts';
import {verifyRevisionSnapshot,type RevisionSnapshot} from './revisions.ts';
import {compareRevisions,type DiffReport} from './diff.ts';
import {importBundle,type ImportedBundle} from './export.ts';
export const ARCHIVE_FORMAT='riskweft-project-archive';
export const ARCHIVE_ALGORITHM='riskweft-project-archive-v1-sha256';
export const MAX_ARCHIVE_BYTES=32*1024*1024;
type Payload={schema_version:1;historyText:string;reportText:string;diffText:string};
export type ProjectArchive={snapshot:RevisionSnapshot;report:ImportedBundle;reportText:string;diffs:DiffReport[];digest:string};
const bounded=(v:unknown):v is string=>typeof v==='string'&&v.length<=MAX_ARCHIVE_BYTES&&new TextEncoder().encode(v).byteLength<=MAX_ARCHIVE_BYTES;
const exact=(v:unknown,keys:string[]):v is Record<string,unknown>=>!!v&&typeof v==='object'&&Object.getPrototypeOf(v)===Object.prototype&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const hash=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const fingerprint=(text:string)=>digestText(ARCHIVE_ALGORITHM+'\n'+text);
async function history(text:string,scope:Scope):Promise<RevisionSnapshot>{
 demand(bounded(text),'CAPACITY_EXCEEDED','Archive history exceeds byte budget.');
 const v=parseStrictJson(text);demand(exact(v,['head','receipts','history']),'INTEGRITY_MISMATCH','Invalid snapshot shape.');
 const s=v as unknown as RevisionSnapshot;
 await verifyRevisionSnapshot(s,scope);
 demand(s.head?.version===3&&s.head.historyStart===1&&s.history.length===s.head.generation,'INTEGRITY_MISMATCH','Complete retained history required; legacy gaps cannot be certified.');
 demand(JSON.stringify(s)===text,'INTEGRITY_MISMATCH','Noncanonical history bytes.');
 return s;
}
async function differences(s:RevisionSnapshot):Promise<DiffReport[]>{
 const diffs:DiffReport[]=[];
 for(let i=1;i<s.history.length;i++){
  const result=await compareRevisions(s.history[i-1].text,s.history[i].text);
  demand(result.ok,'INTEGRITY_MISMATCH','Historical comparison failed.');diffs.push(result.report);
 }
 return diffs;
}
async function payload(text:string,scope:Scope,digest:string):Promise<ProjectArchive>{
 const p=parseStrictJson(text);
 demand(exact(p,['schema_version','historyText','reportText','diffText'])&&p.schema_version===1&&bounded(p.historyText)&&bounded(p.reportText)&&bounded(p.diffText),'INTEGRITY_MISMATCH','Invalid archive payload.');
 const canonical:Payload={schema_version:1,historyText:p.historyText,reportText:p.reportText,diffText:p.diffText};
 demand(JSON.stringify(canonical)===text,'INTEGRITY_MISMATCH','Noncanonical archive payload.');
 const snapshot=await history(p.historyText,scope),report=await importBundle(p.reportText,scope);
 demand(report.ok,'INTEGRITY_MISMATCH','Embedded report failed verification.');
 demand(report.bundle.proof.report.revision_id===snapshot.head!.revisionId&&report.bundle.semanticHash.digest===snapshot.head!.semanticHash!.digest,'INTEGRITY_MISMATCH','Report must describe accepted head.');
 const diffs=await differences(snapshot);demand(JSON.stringify(diffs)===p.diffText,'INTEGRITY_MISMATCH','Semantic differences do not reproduce.');
 return {snapshot,report:report.bundle,reportText:p.reportText,diffs,digest};
}
export async function exportProjectArchive(snapshot:RevisionSnapshot,reportText:string,scope:Scope):Promise<{text:string;digest:string}>{
 const historyText=JSON.stringify(snapshot);await history(historyText,scope);
 const diffText=JSON.stringify(await differences(snapshot)),p:Payload={schema_version:1,historyText,reportText,diffText};
 const serialized=JSON.stringify(p);demand(bounded(serialized),'CAPACITY_EXCEEDED','Archive payload exceeds byte budget.');
 const digest=await fingerprint(serialized);await payload(serialized,scope,digest);
 const text=JSON.stringify({format:ARCHIVE_FORMAT,schema_version:1,payload:serialized,integrity:{algorithm:ARCHIVE_ALGORITHM,digest}});
 demand(bounded(text),'CAPACITY_EXCEEDED','Archive exceeds byte budget.');return {text,digest};
}
export async function importProjectArchive(text:string,scope:Scope,expectedDigest?:string):Promise<ProjectArchive>{
 demand(bounded(text),'CAPACITY_EXCEEDED','Archive exceeds byte budget.');
 try{
  const v=parseStrictJson(text);
  demand(exact(v,['format','schema_version','payload','integrity'])&&v.format===ARCHIVE_FORMAT&&v.schema_version===1&&bounded(v.payload)&&exact(v.integrity,['algorithm','digest'])&&v.integrity.algorithm===ARCHIVE_ALGORITHM&&hash(v.integrity.digest),'INTEGRITY_MISMATCH','Unsupported or malformed archive.');
  demand(JSON.stringify({format:ARCHIVE_FORMAT,schema_version:1,payload:v.payload,integrity:{algorithm:ARCHIVE_ALGORITHM,digest:v.integrity.digest}})===text,'INTEGRITY_MISMATCH','Noncanonical archive envelope.');
  const digest=await fingerprint(v.payload);demand(digest===v.integrity.digest&&(expectedDigest===undefined||digest===expectedDigest),'INTEGRITY_MISMATCH','Archive fingerprint mismatch.');
  return await payload(v.payload,scope,digest);
 }catch(e){if(e instanceof StorageError)throw e;throw new StorageError('INTEGRITY_MISMATCH','Malformed archive; no partial import.');}
}

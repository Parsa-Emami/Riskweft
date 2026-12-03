import {importBundle,MAX_BUNDLE_BYTES,type ImportedBundle} from './export.ts';
import {compareRevisions,type DiffReport} from './diff.ts';
import {parseStrictJson} from './strict-json.ts';
import {prepareRevision,digestText,stableId,MAX_OPERATIONS,type Scope} from './storage.ts';
import {semanticHash,equalSemanticHash} from './canonical.ts';
import type {RevisionArchive,RevisionRecord} from './revisions.ts';

export const HISTORY_FORMAT='riskweft-portable-history';
export const HISTORY_ALGORITHM='riskweft-portable-history-v1-sha256';
type Failure={ok:false;code:'INVALID_HISTORY'|'HISTORY_TOO_LARGE'|'INTEGRITY_MISMATCH'|'INCOMPLETE_HISTORY'|'HEAD_MISMATCH'|'INVALID_REPORT'|'SCOPE_MISMATCH';message:string};
export type HistoryBundle={report:ImportedBundle;revisions:RevisionRecord[];diffs:DiffReport[];digest:string;authenticity:'unsigned-untrusted'};
export type HistoryImportResult={ok:true;history:HistoryBundle}|Failure;
export type HistoryExportResult={ok:true;text:string;digest:string}|Failure;
const fail=(code:Failure['code'],message:string):Failure=>({ok:false,code,message});
const bounded=(x:unknown):x is string=>typeof x==='string'&&x.length<=MAX_BUNDLE_BYTES&&new TextEncoder().encode(x).byteLength<=MAX_BUNDLE_BYTES;
const exact=(x:unknown,keys:string[]):x is Record<string,unknown>=>!!x&&typeof x==='object'&&Object.getPrototypeOf(x)===Object.prototype&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const hash=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const fingerprint=(p:string)=>digestText(HISTORY_ALGORITHM+'\n'+p);

async function validateRows(rows:unknown,scope:Scope):Promise<{ok:true;revisions:RevisionRecord[];diffs:DiffReport[]}|Failure>{
 if(!Array.isArray(rows)||rows.length===0||rows.length>MAX_OPERATIONS)return fail('INCOMPLETE_HISTORY','Expected a complete bounded revision chain.');
 const revisions:RevisionRecord[]=[],diffs:DiffReport[]=[],seen=new Set<string>();
 let total=0;
 for(const value of rows){
  const parent=revisions.at(-1);
  if(!exact(value,['version','generation','revisionId','parentRevisionId','parentDigest','text','digest','semanticHash'])||value.version!==1||value.generation!==revisions.length+1||!stableId(value.revisionId)||seen.has(value.revisionId)||value.parentRevisionId!==(parent?.revisionId??null)||value.parentDigest!==(parent?.digest??null)||!bounded(value.text)||!hash(value.digest)||!exact(value.semanticHash,['algorithm','digest'])||value.semanticHash.algorithm!=='riskweft-semantic-v1-sha256'||!hash(value.semanticHash.digest))return fail('INVALID_HISTORY','Invalid revision record or parent linkage.');
  total+=new TextEncoder().encode(value.text).byteLength;
  if(total>MAX_BUNDLE_BYTES)return fail('HISTORY_TOO_LARGE','Revision chain exceeds byte budget.');
  const prepared=prepareRevision(value.text,scope);
  const identity=await semanticHash(prepared.revision);
  if(prepared.text!==value.text||prepared.revision.revision_id!==value.revisionId||await digestText(value.text)!==value.digest||identity.digest!==value.semanticHash.digest)return fail('INTEGRITY_MISMATCH','Revision bytes or semantic identity mismatch.');
  const row:RevisionRecord={version:1,generation:revisions.length+1,revisionId:value.revisionId,parentRevisionId:parent?.revisionId??null,parentDigest:parent?.digest??null,text:value.text,digest:value.digest,semanticHash:identity};
  if(parent){
   const diff=await compareRevisions(parent.text,row.text);
   if(!diff.ok)return fail('INVALID_HISTORY','Revision comparison failed.');
   total+=new TextEncoder().encode(JSON.stringify(diff.report)).byteLength;
   if(total>MAX_BUNDLE_BYTES)return fail('HISTORY_TOO_LARGE','Derived history exceeds byte budget.');
   diffs.push(diff.report);
  }
  revisions.push(row);seen.add(row.revisionId);
 }
 return {ok:true,revisions,diffs};
}
const payload=(reportText:string,revisions:RevisionRecord[],diffs:DiffReport[])=>JSON.stringify({schema_version:1,reportText,revisions,diffs});
const envelope=(p:string,digest:string)=>JSON.stringify({format:HISTORY_FORMAT,schema_version:1,payload:p,integrity:{algorithm:HISTORY_ALGORITHM,digest}});
function reportMatchesHead(report:ImportedBundle,head:RevisionRecord){return report.proof.report.revision_id===head.revisionId&&equalSemanticHash(report.semanticHash,head.semanticHash);}

// This transport is detached and unsigned. It never issues capabilities, restores
// storage, imports a receipt ledger or promotes historical reviews to authority.
export async function exportHistoryBundle(reportText:string,archive:RevisionArchive,scope:Scope):Promise<HistoryExportResult>{
 try{
  if(scope.owner!=='local-demo')return fail('SCOPE_MISMATCH','Unsupported local scope.');
  if(!bounded(reportText))return fail('HISTORY_TOO_LARGE','Report exceeds byte budget.');
  if(!archive.head||archive.firstAvailableGeneration!==1||archive.unavailableGenerations!==0||archive.head.generation!==archive.revisions.length)return fail('INCOMPLETE_HISTORY','Complete retained history from generation one required.');
  const checked=await validateRows(archive.revisions,scope);if(!checked.ok)return checked;
  const head=checked.revisions.at(-1)!;
  if(archive.head.scope.owner!==scope.owner||archive.head.scope.project!==scope.project||archive.head.revisionId!==head.revisionId||archive.head.digest!==head.digest||archive.head.text!==head.text)return fail('HEAD_MISMATCH','Archive head disagrees with retained revision.');
  const report=await importBundle(reportText,scope);if(!report.ok)return fail('INVALID_REPORT','Portable report validation failed: '+report.code);
  if(!reportMatchesHead(report.bundle,head))return fail('HEAD_MISMATCH','Evaluate the accepted latest revision before exporting history.');
  const p=payload(reportText,checked.revisions,checked.diffs);if(!bounded(p))return fail('HISTORY_TOO_LARGE','History payload exceeds byte budget.');
  const digest=await fingerprint(p),text=envelope(p,digest);
  return bounded(text)?{ok:true,text,digest}:fail('HISTORY_TOO_LARGE','History envelope exceeds byte budget.');
 }catch{return fail('INVALID_HISTORY','History export failed; no partial artifact.');}
}
export async function importHistoryBundle(text:string,scope:Scope,expectedDigest?:string):Promise<HistoryImportResult>{
 if(!bounded(text))return fail('HISTORY_TOO_LARGE','History envelope exceeds byte budget.');
 if(scope.owner!=='local-demo')return fail('SCOPE_MISMATCH','Unsupported local scope.');
 try{
  const e=parseStrictJson(text);
  if(!exact(e,['format','schema_version','payload','integrity'])||e.format!==HISTORY_FORMAT||e.schema_version!==1||!bounded(e.payload)||!exact(e.integrity,['algorithm','digest'])||e.integrity.algorithm!==HISTORY_ALGORITHM||!hash(e.integrity.digest))return fail('INVALID_HISTORY','Unsupported history envelope.');
  const digest=await fingerprint(e.payload);
  if(digest!==e.integrity.digest||envelope(e.payload,digest)!==text||(expectedDigest!==undefined&&(!hash(expectedDigest)||expectedDigest!==digest)))return fail('INTEGRITY_MISMATCH','History fingerprint or canonical bytes mismatch.');
  const p=parseStrictJson(e.payload);
  if(!exact(p,['schema_version','reportText','revisions','diffs'])||p.schema_version!==1||!bounded(p.reportText)||!Array.isArray(p.diffs)||p.diffs.length>=MAX_OPERATIONS)return fail('INVALID_HISTORY','Invalid history payload.');
  const checked=await validateRows(p.revisions,scope);if(!checked.ok)return checked;
  if(payload(p.reportText,checked.revisions,checked.diffs)!==e.payload)return fail('INTEGRITY_MISMATCH','Derived diffs or canonical revision bytes do not reproduce.');
  const report=await importBundle(p.reportText,scope);if(!report.ok)return fail('INVALID_REPORT','Portable report validation failed: '+report.code);
  if(!reportMatchesHead(report.bundle,checked.revisions.at(-1)!))return fail('HEAD_MISMATCH','Report does not identify the latest revision.');
  return {ok:true,history:{report:report.bundle,revisions:checked.revisions,diffs:checked.diffs,digest,authenticity:'unsigned-untrusted'}};
 }catch{return fail('INVALID_HISTORY','History import failed; no partial result.');}
}

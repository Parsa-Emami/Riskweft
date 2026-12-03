import {readDraft} from './editor.ts';
import {canonicalize,semanticHash,equalSemanticHash} from './canonical.ts';
import {parseStrictJson} from './strict-json.ts';
import {verifyThreatEvidence,type ThreatResult} from './threats.ts';
import {verifyJournal,reviewRows,type Journal} from './triage.ts';
import {digestText,type Scope} from './storage.ts';
import type {SemanticHash} from './contracts.ts';

export const BUNDLE_FORMAT='riskweft-portable-report';
export const BUNDLE_ALGORITHM='riskweft-portable-report-v1-sha256' as const;
export const MAX_BUNDLE_BYTES=32*1024*1024;
type Payload={schema_version:1;revisionText:string;packText:string;proofText:string;reviewText:string;semantic_hash:SemanticHash};
type Envelope={format:typeof BUNDLE_FORMAT;schema_version:1;payload:string;integrity:{algorithm:typeof BUNDLE_ALGORITHM;digest:string}};
export type ImportedBundle={schemaVersion:1;revisionText:string;packText:string;proof:Extract<ThreatResult,{ok:true}>;reviews:Journal;semanticHash:SemanticHash;digest:string;authenticity:'unsigned-untrusted';reviewHistory:'local-declarations-only'};
type Failure={ok:false;code:'INVALID_BUNDLE'|'BUNDLE_TOO_LARGE'|'INTEGRITY_MISMATCH'|'INVALID_EVIDENCE'|'INVALID_REVIEWS'|'SCOPE_MISMATCH'|'BUNDLE_FAILED';message:string};
export type ImportBundleResult={ok:true;bundle:ImportedBundle}|Failure;
export type ExportBundleResult={ok:true;text:string;digest:string}|Failure;
const size=(s:string)=>new TextEncoder().encode(s).byteLength;
const bounded=(s:unknown):s is string=>typeof s==='string'&&s.length<=MAX_BUNDLE_BYTES&&size(s)<=MAX_BUNDLE_BYTES;
const exact=(v:unknown,keys:string[]):v is Record<string,unknown>=>!!v&&typeof v==='object'&&Object.getPrototypeOf(v)===Object.prototype&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const hash=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const fail=(code:Failure['code'],message:string):Failure=>({ok:false,code,message});
const fingerprint=(payload:string)=>digestText(BUNDLE_ALGORITHM+'\n'+payload);
function revisionWithoutLayout(text:string):string|null{
 const parsed=readDraft(text);if(!parsed.ok)return null;
 return JSON.stringify({...JSON.parse(canonicalize(parsed.revision)),revision_id:parsed.revision.revision_id});
}
async function inspect(payloadText:string,scope:Scope,digest:string):Promise<ImportBundleResult>{
 let p:unknown;
 try{p=parseStrictJson(payloadText);}catch{return fail('INVALID_BUNDLE','Invalid or ambiguous payload.');}
 if(!exact(p,['schema_version','revisionText','packText','proofText','reviewText','semantic_hash'])||p.schema_version!==1||!bounded(p.revisionText)||!bounded(p.packText)||!bounded(p.proofText)||!bounded(p.reviewText)||!exact(p.semantic_hash,['algorithm','digest'])||p.semantic_hash.algorithm!=='riskweft-semantic-v1-sha256'||!hash(p.semantic_hash.digest))return fail('INVALID_BUNDLE','Unsupported or incomplete report payload.');
 const canonicalPayload:Payload={schema_version:1,revisionText:p.revisionText,packText:p.packText,proofText:p.proofText,reviewText:p.reviewText,semantic_hash:{algorithm:'riskweft-semantic-v1-sha256',digest:p.semantic_hash.digest}};
 if(JSON.stringify(canonicalPayload)!==payloadText)return fail('INTEGRITY_MISMATCH','Payload bytes are not canonical.');
 const revision=readDraft(p.revisionText);
 if(!revision.ok||revisionWithoutLayout(p.revisionText)!==p.revisionText)return fail('INVALID_BUNDLE','Expected canonical semantic revision without layout.');
 if(scope.owner!=='local-demo'||revision.revision.project_id!==scope.project)return fail('SCOPE_MISMATCH','Bundle belongs to a different project.');
 const identity=await semanticHash(revision.revision);
 if(!equalSemanticHash(identity,p.semantic_hash as SemanticHash))return fail('INTEGRITY_MISMATCH','Semantic hash mismatch.');
 const proof=await verifyThreatEvidence(p.revisionText,p.packText,p.proofText);
 if(!proof.ok)return fail('INVALID_EVIDENCE','Threat evidence did not reproduce: '+proof.code);
 let reviews:Journal;
 try{reviews=await verifyJournal(parseStrictJson(p.reviewText),scope);}catch{return fail('INVALID_REVIEWS','Invalid or inconsistent local review history.');}
 // Historical records remain declarations. Only current proof is recomputed; no external signer or authority is established.
 return {ok:true,bundle:{schemaVersion:1,revisionText:p.revisionText,packText:p.packText,proof,reviews,semanticHash:identity,digest,authenticity:'unsigned-untrusted',reviewHistory:'local-declarations-only'}};
}
export async function exportBundle(revisionText:string,packText:string,proofText:string,reviews:unknown,scope:Scope):Promise<ExportBundleResult>{
 try{
  if(!bounded(revisionText)||!bounded(packText)||!bounded(proofText))return fail('BUNDLE_TOO_LARGE','Bundle input exceeds size limit.');
  const revision=revisionWithoutLayout(revisionText);if(revision===null)return fail('INVALID_BUNDLE','Invalid model.');
  const model=readDraft(revision);if(!model.ok)return fail('INVALID_BUNDLE','Invalid semantic model.');
  const reviewText=JSON.stringify(reviews);if(!bounded(reviewText))return fail('INVALID_REVIEWS','Review history unavailable or too large.');
  const payload:Payload={schema_version:1,revisionText:revision,packText,proofText,reviewText,semantic_hash:await semanticHash(model.revision)};
  const payloadText=JSON.stringify(payload);if(!bounded(payloadText))return fail('BUNDLE_TOO_LARGE','Report payload exceeds byte budget.');
  const digest=await fingerprint(payloadText),validated=await inspect(payloadText,scope,digest);if(!validated.ok)return validated;
  const envelope:Envelope={format:BUNDLE_FORMAT,schema_version:1,payload:payloadText,integrity:{algorithm:BUNDLE_ALGORITHM,digest}};
  const text=JSON.stringify(envelope);return bounded(text)?{ok:true,text,digest}:fail('BUNDLE_TOO_LARGE','Report envelope exceeds byte budget.');
 }catch{return fail('BUNDLE_FAILED','Report export failed; no partial artifact.');}
}
export async function importBundle(text:string,scope:Scope,expectedDigest?:string):Promise<ImportBundleResult>{
 if(!bounded(text))return fail('BUNDLE_TOO_LARGE','Report exceeds byte budget.');
 try{
  const v=parseStrictJson(text);
  if(!exact(v,['format','schema_version','payload','integrity'])||v.format!==BUNDLE_FORMAT||v.schema_version!==1||!bounded(v.payload)||!exact(v.integrity,['algorithm','digest'])||v.integrity.algorithm!==BUNDLE_ALGORITHM||!hash(v.integrity.digest))return fail('INVALID_BUNDLE','Unsupported envelope, missing evidence or unsupported signer.');
  const canonicalEnvelope:Envelope={format:BUNDLE_FORMAT,schema_version:1,payload:v.payload,integrity:{algorithm:BUNDLE_ALGORITHM,digest:v.integrity.digest}};
  if(JSON.stringify(canonicalEnvelope)!==text)return fail('INTEGRITY_MISMATCH','Envelope bytes are not canonical.');
  const actual=await fingerprint(v.payload);
  if(actual!==v.integrity.digest||(expectedDigest!==undefined&&(!hash(expectedDigest)||expectedDigest!==actual)))return fail('INTEGRITY_MISMATCH','Report fingerprint mismatch.');
  return await inspect(v.payload,scope,actual);
 }catch{return fail('INVALID_BUNDLE','Malformed report; no partial import.');}
}
export const importedReviewRows=(bundle:ImportedBundle)=>reviewRows(bundle.reviews,bundle.proof.provenance);

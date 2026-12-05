import {createPublicKey,createPrivateKey,sign,verify} from 'node:crypto';
import {readFile,writeFile,lstat,realpath} from 'node:fs/promises';
import {resolve,relative,isAbsolute,sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import {sha,verifyRelease} from './release-integrity.mjs';

const domain='riskweft-release-ed25519-v1\n';
const hex=(v,n)=>typeof v==='string'&&new RegExp('^[a-f0-9]{'+n+'}$').test(v);
const fail=(ok,code)=>{if(!ok)throw new Error(code);};
const exact=(v,keys)=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const integer=v=>Number.isSafeInteger(v)&&v>0;
const boundedRead=async(path,max)=>{const st=await lstat(path);fail(st.isFile()&&!st.isSymbolicLink()&&st.size<=max,'INVALID_EVIDENCE_FILE');return readFile(path,'utf8');};
const parse=text=>{const value=JSON.parse(text);fail(JSON.stringify(value)===text.trim(),'NONCANONICAL_EVIDENCE');return value;};
const statementKeys=['schema_version','product','channel','sequence','source_commit','source_tree','manifest_sha256','checksums_sha256','key_id','issued_at','expires_at'];
const policyKeys=['schema_version','product','channel','key_id','public_key_pem','expected_sequence','minimum_sequence','expected_source_commit','expected_source_tree'];
const time=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
const channel=v=>typeof v==='string'&&/^[a-z0-9-]{1,32}$/.test(v);
export const keyId=key=>{const pub=key.type==='public'?key:createPublicKey(key);fail(pub.asymmetricKeyType==='ed25519','UNSUPPORTED_KEY');return sha(pub.export({format:'der',type:'spki'}));};
function validStatement(s){
 fail(exact(s,statementKeys)&&s.schema_version===1&&s.product==='RiskWeft'&&channel(s.channel)&&integer(s.sequence)&&hex(s.source_commit,40)&&hex(s.source_tree,40)&&hex(s.manifest_sha256,64)&&hex(s.checksums_sha256,64)&&hex(s.key_id,64)&&time(s.issued_at)&&time(s.expires_at)&&Date.parse(s.expires_at)>Date.parse(s.issued_at),'INVALID_STATEMENT');
}
function publicPolicy(p){
 fail(exact(p,policyKeys)&&p.schema_version===1&&p.product==='RiskWeft'&&channel(p.channel)&&integer(p.expected_sequence)&&integer(p.minimum_sequence)&&p.expected_sequence>=p.minimum_sequence&&hex(p.key_id,64)&&hex(p.expected_source_commit,40)&&hex(p.expected_source_tree,40)&&typeof p.public_key_pem==='string'&&p.public_key_pem.length<=4096,'INVALID_TRUST_POLICY');
 const key=createPublicKey(p.public_key_pem);fail(keyId(key)===p.key_id,'UNTRUSTED_KEY');return key;
}
async function checkedDir(dir){const path=resolve(dir),st=await lstat(path);fail(st.isDirectory()&&!st.isSymbolicLink()&&await realpath(path)===path,'INVALID_RELEASE_DIRECTORY');return path;}
async function outside(root,file){const p=resolve(file),d=relative(root,p);fail(d!==''&&(d==='..'||d.startsWith('..'+sep)||isAbsolute(d))&&await realpath(p)===p,'EVIDENCE_MUST_BE_SEPARATE');return p;}
export async function signRelease(dir,privateKey,{channel:releaseChannel,sequence,issued_at,expires_at}){
 const root=await checkedDir(dir),r=await verifyRelease(root),id=keyId(privateKey);
 const statement={schema_version:1,product:'RiskWeft',channel:releaseChannel,sequence,source_commit:r.manifest.source_commit,source_tree:r.manifest.source_tree,manifest_sha256:r.digest,checksums_sha256:r.checksums,key_id:id,issued_at,expires_at};validStatement(statement);
 const payload=JSON.stringify(statement);
 return {schema_version:1,algorithm:'Ed25519',payload,signature:sign(null,Buffer.from(domain+payload),privateKey).toString('base64')};
}
export async function verifySignedRelease(dir,envelope,policy,{now=Date.now()}={}){
 const key=publicPolicy(policy);
 fail(exact(envelope,['schema_version','algorithm','payload','signature'])&&envelope.schema_version===1&&envelope.algorithm==='Ed25519'&&typeof envelope.payload==='string'&&envelope.payload.length<=4096&&typeof envelope.signature==='string'&&/^[A-Za-z0-9+/]{86}==$/.test(envelope.signature),'INVALID_SIGNATURE_EVIDENCE');
 const signature=Buffer.from(envelope.signature,'base64');fail(signature.length===64&&signature.toString('base64')===envelope.signature,'INVALID_SIGNATURE_EVIDENCE');
 const statement=parse(envelope.payload);validStatement(statement);
 fail(statement.key_id===policy.key_id&&statement.channel===policy.channel,'UNTRUSTED_SIGNER_OR_CHANNEL');
 fail(verify(null,Buffer.from(domain+envelope.payload),key,signature),'INVALID_SIGNATURE');
 fail(Number.isSafeInteger(now)&&now>=Date.parse(statement.issued_at)&&now<Date.parse(statement.expires_at),'SIGNATURE_EXPIRED_OR_NOT_YET_VALID');
 fail(statement.sequence>=policy.minimum_sequence&&statement.sequence===policy.expected_sequence&&statement.source_commit===policy.expected_source_commit&&statement.source_tree===policy.expected_source_tree,'STALE_OR_UNEXPECTED_RELEASE');
 const r=await verifyRelease(await checkedDir(dir),statement.source_commit);
 fail(r.manifest.source_tree===statement.source_tree&&r.digest===statement.manifest_sha256&&r.checksums===statement.checksums_sha256,'SIGNED_INVENTORY_MISMATCH');
 return {trusted:true,scope:'signed release bytes against externally supplied trust policy; not installation or publication',statement};
}
export async function verifyReleaseFiles(dir,signatureFile,trustFile){
 const root=await checkedDir(dir),sig=await outside(root,signatureFile),trust=await outside(root,trustFile);
 fail(sig!==trust,'INDEPENDENT_TRUST_REQUIRED');
 return verifySignedRelease(root,parse(await boundedRead(sig,16384)),parse(await boundedRead(trust,16384)));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 try{
  const a=process.argv.slice(2);
  if(a[0]==='sign'){
   fail(a.length===7,'Usage: sign <release-dir> <private-key-file> <new-signature-file> <channel> <sequence> <expires-at-ISO>');
   const [,dir,keyPath,out,releaseChannel,sequence,expires_at]=a,root=await checkedDir(dir),key=await outside(root,keyPath),dest=resolve(out),parent=resolve(dest,'..');
   const d=relative(root,dest);fail(d==='..'||d.startsWith('..'+sep)||isAbsolute(d),'EVIDENCE_MUST_BE_SEPARATE');fail(await realpath(parent)===parent,'INVALID_OUTPUT_DIRECTORY');
   const envelope=await signRelease(root,createPrivateKey(await boundedRead(key,16384)),{channel:releaseChannel,sequence:Number(sequence),issued_at:new Date().toISOString(),expires_at});
   await writeFile(dest,JSON.stringify(envelope)+'\n',{flag:'wx',mode:0o600});console.log('Detached signature written; keep private key outside distribution.');
  }else{
   fail(a.length===3,'Usage: node scripts/verify-release.mjs <release-dir> <signature.json> <independently-trusted-policy.json>');
   console.log(JSON.stringify(await verifyReleaseFiles(...a)));
  }
 }catch(e){console.error('RELEASE VERIFICATION FAILED: '+e.message);process.exitCode=1;}
}

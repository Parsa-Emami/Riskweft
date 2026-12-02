import {createHash,createPublicKey,sign,verify} from 'node:crypto';
export const sha256=bytes=>createHash('sha256').update(bytes).digest('hex');
const fail=(code,message)=>{const error=new Error(message);error.code=code;throw error;};
const demand=(ok,code,message)=>{if(!ok)fail(code,message);};
const hex=value=>typeof value==='string'&&/^[0-9a-f]{64}$/.test(value);
const safeName=value=>typeof value==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/.test(value);
const keyId=key=>sha256(createPublicKey(key).export({type:'spki',format:'der'}));
const bytes=value=>Buffer.from(JSON.stringify(value));
export function sealEvidence(manifest,privateKey){
  const signer=keyId(privateKey);
  const payload={schema_version:1,signer,manifest};
  return {...payload,signature:sign(null,bytes(payload),privateKey).toString('base64')};
}
export function verifyEvidence(envelope,trustedPublicKey,expected,artifacts){
  demand(envelope&&envelope.schema_version===1&&typeof envelope.signature==='string'&&envelope.manifest,'EVIDENCE_MISSING','Missing signed evidence.');
  const publicKey=createPublicKey(trustedPublicKey);
  demand(publicKey.asymmetricKeyType==='ed25519'&&envelope.signer===keyId(trustedPublicKey),'EVIDENCE_SIGNER','Signer not in the supplied trust boundary.');
  const payload={schema_version:1,signer:envelope.signer,manifest:envelope.manifest};
  demand(verify(null,bytes(payload),publicKey,Buffer.from(envelope.signature,'base64')),'EVIDENCE_INTEGRITY','Invalid evidence signature.');
  const m=envelope.manifest;
  demand(m.scope==='C06 runtime CI'&&m.passed===true&&m.commit===expected.commit&&m.git_tree===expected.git_tree&&m.source_identity===expected.source_identity,'EVIDENCE_SOURCE','Evidence is not for the expected tested source.');
  demand(Array.isArray(m.artifacts)&&m.artifacts.length>0&&m.artifacts.every(x=>safeName(x.name)&&hex(x.sha256)&&Number.isSafeInteger(x.bytes)&&x.bytes>=0)&&new Set(m.artifacts.map(x=>x.name)).size===m.artifacts.length,'EVIDENCE_MISSING','Invalid artifact inventory.');
  demand(Array.isArray(expected.requiredArtifacts)&&expected.requiredArtifacts.every(name=>m.artifacts.some(x=>x.name===name)),'EVIDENCE_MISSING','Required artifact not listed.');
  demand(artifacts instanceof Map&&artifacts.size===m.artifacts.length,'EVIDENCE_MISSING','Artifact set differs from signed inventory.');
  for(const item of m.artifacts){
    const data=artifacts.get(item.name);
    demand(Buffer.isBuffer(data),'EVIDENCE_MISSING','Missing artifact: '+item.name);
    demand(data.length===item.bytes&&sha256(data)===item.sha256,'EVIDENCE_INTEGRITY','Artifact bytes differ: '+item.name);
  }
  return {passed:true,scope:m.scope,signer:envelope.signer,artifacts:m.artifacts.length};
}

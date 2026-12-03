import {importBundle,type ImportBundleResult} from './export.ts';
import {readDraft} from './editor.ts';
import {semanticHash,equalSemanticHash} from './canonical.ts';
import {stableId,type Scope} from './storage.ts';
export type RecoveryResult={ok:true;text:string;sourceRevisionId:string;semanticDigest:string}|Extract<ImportBundleResult,{ok:false}>|{ok:false;code:'INVALID_TARGET';message:string};
// Only a new-ID model draft is recoverable. Never import a journal or accepted authority.
export async function recoverPortableDraft(text:string,scope:Scope,targetId:string,expectedDigest:string):Promise<RecoveryResult>{
 const imported=await importBundle(text,scope,expectedDigest);if(!imported.ok)return imported;
 const b=imported.bundle,model=readDraft(b.revisionText);
 if(!model.ok)return {ok:false,code:'INVALID_BUNDLE',message:'Invalid recovered model.'};
 if(!stableId(targetId)||['constructor','prototype'].includes(targetId)||targetId===model.revision.revision_id)return {ok:false,code:'INVALID_TARGET',message:'Choose a new revision ID distinct from the exported source.'};
 const {layout,...semantic}=model.revision;void layout;
 const restored={...semantic,revision_id:targetId},result=JSON.stringify(restored);
 if(!readDraft(result).ok||!equalSemanticHash(await semanticHash(restored),b.semanticHash))return {ok:false,code:'INTEGRITY_MISMATCH',message:'Recovered semantic identity mismatch.'};
 return {ok:true,text:result,sourceRevisionId:model.revision.revision_id,semanticDigest:b.semanticHash.digest};
}

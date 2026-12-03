import {readDraft} from './editor.ts';
import {semanticHash,equalSemanticHash} from './canonical.ts';
import {demand,stableId,type Scope} from './storage.ts';
import type {RevisionArchive} from './revisions.ts';
export async function prepareRestore(archive:RevisionArchive,scope:Scope,sourceId:string,targetId:string,generation:number):Promise<string>{
 demand(archive.head&&archive.head.generation===generation,'STALE_GENERATION','Accepted head changed; recover before restoring.');
 demand(stableId(targetId)&&!['constructor','prototype'].includes(targetId)&&!archive.revisions.some(r=>r.revisionId===targetId),'INVALID_OPERATION','Choose a new unused revision ID.');
 const source=archive.revisions.find(r=>r.revisionId===sourceId);
 demand(source,'INVALID_OPERATION','Retained revision unavailable.');
 const parsed=readDraft(source.text);
 demand(parsed.ok&&parsed.revision.project_id===scope.project&&parsed.revision.revision_id===source.revisionId,'INTEGRITY_MISMATCH','Invalid retained revision.');
 demand(equalSemanticHash(await semanticHash(parsed.revision),source.semanticHash),'INTEGRITY_MISMATCH','Retained semantic identity mismatch.');
 const {layout,...semantic}=parsed.revision;void layout;
 const result={...semantic,revision_id:targetId};
 demand(equalSemanticHash(await semanticHash(result),source.semanticHash),'INTEGRITY_MISMATCH','Restore must preserve semantic identity.');
 return JSON.stringify(result);
}
export const deletionPhrase=(scope:Scope)=>'DELETE '+scope.project;

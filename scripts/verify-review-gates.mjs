import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
const root=fileURLToPath(new URL('../',import.meta.url));
const ids=['C05','C10','C15','C20','C25','C30','C35','C40'];
const areas=['architecture','correctness','security','dependency_integrity','tests','performance','accessibility','documentation','rollback_recovery'];
const check=(condition,message)=>{if(!condition)throw new Error(message);};
const nonempty=value=>typeof value==='string'&&value.trim().length>0;
export function validateReviewGate(policy,progress,reviews,evidence={}){
  check(policy.schema_version===1&&JSON.stringify(policy.checkpoints)===JSON.stringify(ids)&&JSON.stringify(policy.required_areas)===JSON.stringify(areas),'Invalid review checkpoint policy');
  for(const id of ids){
    const phase=progress.commits.find(item=>item.id===id);
    if(phase?.status!=='verified')continue;
    const record=reviews[id];
    check(record?.passed===true&&record.commit_id===id&&/^sha256:[a-f0-9]{64}$/.test(phase.source_identity??'')&&record.source_identity===phase.source_identity&&/^[a-f0-9]{40,64}$/.test(record.reviewed_git_commit??'')&&nonempty(record.review_scope)&&nonempty(record.reviewer_type)&&Array.isArray(record.reviewed_paths)&&record.reviewed_paths.length>0&&record.reviewed_paths.every(p=>nonempty(p)&&!p.startsWith('/')&&!p.split(/[\\/]/).includes('..')),'Missing or invalid review evidence: '+id);
    const proof=evidence[id];
    check(proof?.passed===true&&proof.commit_id===id&&proof.source_identity===record.source_identity&&proof.verified_git_commit===record.reviewed_git_commit,'Review and phase evidence identify different source: '+id);
    check(id==='C05'||record.review_id==='CR-'+String(Number(id.slice(1))/5).padStart(2,'0')&&record.critical_high_unresolved===0,'Incorrect checkpoint review identity: '+id);
    check(areas.every(area=>nonempty(record.areas?.[area])),'Incomplete review areas: '+id);
    check(Array.isArray(record.findings)&&new Set(record.findings.map(f=>f.id)).size===record.findings.length&&record.findings.every(f=>nonempty(f.id)&&nonempty(f.description)&&['critical','high','medium','low'].includes(f.severity)&&((f.status==='resolved'&&nonempty(f.resolution_evidence))||(['medium','low'].includes(f.severity)&&f.status==='accepted_residual'&&nonempty(f.residual_risk)))),'Unresolved or unrecorded review findings: '+id);
    check(Array.isArray(record.commands)&&record.commands.length>0&&record.commands.every(c=>nonempty(c.command)&&c.exit_code===0),'Missing passing review checks: '+id);
  }
}
export async function loadReviewGates(progress){
  const read=async path=>JSON.parse(await readFile(resolve(root,path),'utf8'));
  const policy=await read('plans/review-gates.json'),reviews={},evidence={};
  for(const id of ids)if(progress.commits.find(item=>item.id===id)?.status==='verified'){
    reviews[id]=await read('docs/reviews/'+id+'.json');
    evidence[id]=await read('docs/evidence/'+id+'.json');
  }
  validateReviewGate(policy,progress,reviews,evidence);
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{
    const progress=JSON.parse(await readFile(resolve(root,'plans/progress.json'),'utf8'));
    await loadReviewGates(progress);console.log('Validated mandatory cumulative review gates C05-C40.');
  }catch(error){console.error('REVIEW GATE FAILED: '+error.message);process.exitCode=1;}
}

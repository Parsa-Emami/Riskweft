import {execFileSync} from 'node:child_process';
import {mkdtemp,rm,readFile,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {createHash} from 'node:crypto';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const run=(cmd,args,opts={})=>execFileSync(cmd,args,{maxBuffer:32*1024*1024,timeout:30000,...opts});
export async function previousFixture(){
 const spec=JSON.parse(await readFile('tests/fixtures/riskweft/C33/positive.json','utf8')).previous;
 if(!/^[a-f0-9]{40}$/.test(spec.commit)||spec.fixture!=='tests/fixtures/riskweft/C22/positive.json')throw Error('Invalid previous source fixture contract');
 run('git',['merge-base','--is-ancestor',spec.commit,'HEAD']);
 const tree=run('git',['rev-parse',spec.commit+'^{tree}'],{encoding:'utf8'}).trim();
 const dir=await mkdtemp(join(tmpdir(),'riskweft-c33-previous-'));
 try{
  // Extract the entire tracked previous tree, including transitive JSON schemas in contracts/.
  // Do not borrow current source, current schemas, or node_modules to make a previous export pass.
  const archive=run('git',['archive','--format=tar',spec.commit]);
  run('tar',['-xf','-','-C',dir],{input:archive});
  const source=String.raw`
import {readFileSync} from 'node:fs';
import {evaluateThreats} from './packages/domain/src/threats.ts';
import {bundledStrideText} from './packages/domain/src/rules/stride.ts';
import {emptyJournal,bindThreat,planReview} from './packages/domain/src/triage.ts';
import {planRevisionCommit} from './packages/domain/src/revisions.ts';
import {exportBundle} from './packages/domain/src/export.ts';
import {exportProjectArchive} from './packages/domain/src/project-archive.ts';
const spec=JSON.parse(process.argv[1]),f=JSON.parse(readFileSync(spec.fixture,'utf8')),scope={owner:'local-demo',project:'project-c03'};
const first=JSON.stringify(f.revision);
const proof=await evaluateThreats(first,bundledStrideText);
if(!proof.ok||!proof.provenance.threats.length)throw Error('Previous engine failed');
const journal=(await planReview(emptyJournal(scope),scope,{operationId:'c32-compat-review',expectedSequence:0,binding:bindThreat(proof.provenance.threats[0]),state:f.review.state,rationale:f.review.rationale},first,bundledStrideText,JSON.stringify(proof),'2026-12-02T12:00:00.000Z')).journal;
const a=await planRevisionCommit({head:null,receipts:[],history:[]},scope,{operationId:'c32-compat-one',expectedGeneration:0,expectedParentRevisionId:null,text:first});
const model=JSON.stringify({...f.revision,revision_id:spec.head,flows:f.revision.flows.map(x=>x.id==='request'?{...x,authentication:'verified-client'}:x)});
const b=await planRevisionCommit(a.snapshot,scope,{operationId:'c32-compat-two',expectedGeneration:1,expectedParentRevisionId:f.revision.revision_id,text:model});
const nextProof=await evaluateThreats(model,bundledStrideText);if(!nextProof.ok)throw Error('Previous evaluation failed');
const report=await exportBundle(model,bundledStrideText,JSON.stringify(nextProof),journal,scope);if(!report.ok)throw Error('Previous report failed: '+report.code);
const archive=await exportProjectArchive(b.snapshot,report.text,scope);
console.log(JSON.stringify({model,report:report.text,reportDigest:report.digest,archive:archive.text,archiveDigest:archive.digest,head:b.snapshot.head.semanticHash.digest,history:b.snapshot.history}));
`;
  const raw=run(process.execPath,['--input-type=module','-e',source,JSON.stringify(spec)],{cwd:dir,encoding:'utf8'});
  const data=JSON.parse(raw.trim());
  return {...data,previous_commit:spec.commit,previous_tree:tree,model_sha256:sha(data.model),report_sha256:sha(data.report),archive_sha256:sha(data.archive),previous_fixture_sha256:sha(await readFile(join(dir,spec.fixture)))};
 }finally{await rm(dir,{recursive:true,force:true});}
}

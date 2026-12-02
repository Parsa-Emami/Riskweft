import { readFile, realpath, lstat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { resolve, relative, isAbsolute, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

const root = fileURLToPath(new URL('../', import.meta.url));
const prefix = 'tests/fixtures/riskweft/C01/';
const steps = ['open_model','add_boundary','evaluate','inspect_threat','edit_flow','semantic_diff','export_bundle','import_clean_browser','restart_restore'];
const invariants = ['Canvas is a projection','Stable IDs and semantic normalization','Threats retain matched facts and revision provenance'];
const cases = ['dangling-flow','duplicate-component','unknown-boundary','unsupported-version','corrupt-export','stale-revision'];
const required = {
  open_model: ['revision_id','component_ids','flow_ids','boundary_ids'],
  add_boundary: ['revision_id','boundary_id','component_ids','crossing_flow_ids'],
  evaluate: ['revision_id','finding_ids','repeat_digest_equal','repeat_findings_equal'],
  inspect_threat: ['finding_id','rule_id','rule_version','revision_id','flow_id','facts','mitigation','review_status'],
  edit_flow: ['revision_id','flow_id','authentication','active_finding_ids'],
  semantic_diff: ['from','to','changes','removed_finding_ids','added_finding_ids'],
  export_bundle: ['project_id','revision_ids','rule_pack_id','rule_pack_version','includes','digest_required'],
  import_clean_browser: ['project_id','current_revision_id','review_preserved','diff_preserved','digest_equal'],
  restart_restore: ['current_revision_id','revision_history_preserved','review_preserved','diff_preserved','restore_digest_equal','rejected_write_preserves_state']
};
const obj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const str = v => typeof v === 'string' && v.trim().length > 0;
const same = (a,b) => isDeepStrictEqual(a,b);
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const check = (condition, message) => { if (!condition) throw new Error(message); };
const within = (parent, child) => { const rel = relative(parent,child); return rel !== '' && !isAbsolute(rel) && rel !== '..' && !rel.startsWith('..'+sep); };
function provenance(p) {
  check(obj(p) && str(p.author) && p.origin === 'repository-authored synthetic specification' && p.license === 'Apache-2.0' && p.license_path === 'LICENSE' && p.contains_real_data === false,'Missing or invalid provenance/license');
}
function noExecutionClaims(v) {
  if (Array.isArray(v)) return v.forEach(noExecutionClaims);
  if (!obj(v)) return;
  for (const [k,x] of Object.entries(v)) {
    check(!/^(passed|engine_passed|engine_verified|runtime_verified|core_ready|engine_ready|executed)$/i.test(k),'Engine execution claim not allowed in specification');
    if (/^(engine_execution|status)$/i.test(k)) check(!/^(passed|verified|complete|success|executed|ready)$/i.test(String(x)),'Engine execution claim not allowed in specification');
    noExecutionClaims(x);
  }
}
function ids(items, label) {
  check(Array.isArray(items) && items.every(x => obj(x) && str(x.id)), 'Invalid '+label);
  const result = items.map(x=>x.id);
  check(new Set(result).size === result.length,'Duplicate '+label+' ID');
  return result;
}
export function validateScenario(s) {
  check(obj(s) && s.schema_version === 1 && s.project === 'RiskWeft','Unsupported scenario version/project');
  check(s.status === 'frozen specification; engine execution pending' && s.engine_execution === 'not_executed','Engine execution claim not allowed in specification');
  noExecutionClaims(s);
  provenance(s.provenance);
  check(obj(s.fixtures) && same(Object.keys(s.fixtures).sort(),['expected','invalid','positive']),'Missing fixture reference');
  for (const [key,path] of Object.entries(s.fixtures)) {
    check(typeof path === 'string' && path === prefix+key+'.json','Unsafe or unexpected fixture path');
  }
  check(Array.isArray(s.steps) && same(s.steps.map(x=>x?.id),steps),'Missing or unordered required action');
  for (const step of s.steps) {
    check(str(step.action) && str(step.expected_state) && str(step.on_error),'Missing action, expected state or error');
    check(same(step.expected_ref,{fixture:'expected',key:step.id}),'Missing expected result reference');
  }
  check(same(s.expected_invariants,invariants),'Missing required invariant');
  check(same(s.negative_cases,cases),'Missing required negative case');
  check(same(s.limits,{components:200,flows:500,import_max_mib:10,rule_deadline_seconds:5}),'Unexpected product limits');
  check(Array.isArray(s.clean_host_commands) && same(s.clean_host_commands,['git clone https://github.com/Parsa-Emami/Riskweft.git','cd Riskweft','npm run setup','npm start']),'Missing clean host workflow');
  check(same(s.requires_at_C30,['real engine and required local providers','the entire workflow','restart and restore','no paid/cloud account or sibling clone']),'Missing C30 boundaries');
  check(s.domain_contract === 'C01 fixture specification; final typed wire contracts are C04','Missing contract scope');
  return s;
}
export function validateFixtures(s, f) {
  validateScenario(s);
  for (const k of ['positive','invalid','expected']) {
    const v=f[k];
    check(obj(v) && v.schema_version===1 && v.kind===k,'Invalid fixture version/kind: '+k);
    provenance(v.provenance); noExecutionClaims(v);
  }
  const p=f.positive, m=p.model, o=f.expected.outputs, a=p.actions;
  check(obj(m) && str(m.project_id) && str(m.revision_id),'Missing model identity');
  const cs=ids(m.components,'component'), fs=ids(m.flows,'flow'), bs=ids(m.trust_boundaries,'boundary');
  check(cs.length>0 && cs.length<=s.limits.components && fs.length>0 && fs.length<=s.limits.flows,'Model size outside target');
  for (const c of m.components) check(str(c.kind)&&str(c.name)&&str(c.owner)&&(c.boundary_id===null||bs.includes(c.boundary_id)),'Invalid component ownership/boundary');
  for (const flow of m.flows) check(cs.includes(flow.source_id)&&cs.includes(flow.target_id)&&str(flow.protocol)&&str(flow.authentication)&&flow.data_classification==='synthetic','Invalid flow reference or classification');
  check(obj(p.rule_pack)&&str(p.rule_pack.id)&&str(p.rule_pack.version),'Missing rule pack');
  const rs=ids(p.rule_pack.rules,'rule'); check(rs.length===1,'Expected one synthetic rule');
  const rule=p.rule_pack.rules[0];
  check(str(rule.version)&&rule.category==='spoofing'&&obj(rule.match)&&str(rule.mitigation),'Invalid reference rule');
  check(obj(a)&&obj(a.add_boundary)&&obj(a.edit_flow)&&obj(a.review),'Missing reference mutations');
  const b=a.add_boundary, e=a.edit_flow, review=a.review;
  check(str(b.id)&&!bs.includes(b.id)&&str(b.owner)&&str(b.name)&&Array.isArray(b.component_ids)&&b.component_ids.length>0&&new Set(b.component_ids).size===b.component_ids.length&&b.component_ids.every(id=>cs.includes(id)),'Invalid boundary mutation');
  check(str(b.revision_id)&&str(e.revision_id)&&new Set([m.revision_id,b.revision_id,e.revision_id]).size===3,'Invalid revision identity');
  check(fs.includes(e.id)&&str(e.authentication)&&str(review.finding_id)&&str(review.status)&&str(review.reason),'Invalid flow edit/review');
  const flow=m.flows.find(x=>x.id===e.id), target=m.components.find(x=>x.id===flow.target_id);
  const crossing=m.flows.filter(x=>b.component_ids.includes(x.source_id)!==b.component_ids.includes(x.target_id)).map(x=>x.id);
  check(crossing.includes(e.id)&&same(rule.match,{crosses_boundary:true,authentication:flow.authentication,target_kind:target.kind})&&e.authentication!==flow.authentication,'Inconsistent reference rule/edit');
  check(obj(o)&&same(Object.keys(o).sort(),[...steps].sort()),'Missing expected output');
  for (const id of steps) check(obj(o[id])&&required[id].every(k=>Object.hasOwn(o[id],k)&&o[id][k]!==null&&o[id][k]!==undefined),'Missing expected output field: '+id);
  const revs=[m.revision_id,b.revision_id,e.revision_id], finding=review.finding_id;
  const expected={
    open_model:{revision_id:m.revision_id,component_ids:cs,flow_ids:fs,boundary_ids:bs},
    add_boundary:{revision_id:b.revision_id,boundary_id:b.id,component_ids:b.component_ids,crossing_flow_ids:crossing},
    evaluate:{revision_id:b.revision_id,finding_ids:[finding],repeat_digest_equal:true,repeat_findings_equal:true},
    inspect_threat:{finding_id:finding,rule_id:rule.id,rule_version:rule.version,revision_id:b.revision_id,flow_id:e.id,facts:rule.match,mitigation:rule.mitigation,review_status:review.status},
    edit_flow:{revision_id:e.revision_id,flow_id:e.id,authentication:e.authentication,active_finding_ids:[]},
    semantic_diff:{from:b.revision_id,to:e.revision_id,changes:[{entity_id:e.id,field:'authentication',before:flow.authentication,after:e.authentication}],removed_finding_ids:[finding],added_finding_ids:[]},
    export_bundle:{project_id:m.project_id,revision_ids:revs,rule_pack_id:p.rule_pack.id,rule_pack_version:p.rule_pack.version,includes:['model','rules','revisions','review','diff'],digest_required:true},
    import_clean_browser:{project_id:m.project_id,current_revision_id:e.revision_id,review_preserved:true,diff_preserved:true,digest_equal:true},
    restart_restore:{current_revision_id:e.revision_id,revision_history_preserved:true,review_preserved:true,diff_preserved:true,restore_digest_equal:true,rejected_write_preserves_state:true}
  };
  check(same(o,expected),'Expected outcomes conflict with fixture reference identities');
  const negative=f.invalid.cases;
  check(Array.isArray(negative)&&same(negative.map(x=>x?.id),cases),'Missing invalid fixture case');
  const descriptions=[
    {operation:'import',path:'flows/0/target_id',valid:v=>str(v)&&!cs.includes(v),code:'UNKNOWN_COMPONENT'},
    {operation:'import',path:'components/1/id',valid:v=>v===cs[0]&&cs.length>1,code:'DUPLICATE_ID'},
    {operation:'import',path:'components/1/boundary_id',valid:v=>str(v)&&!bs.includes(v)&&v!==b.id,code:'UNKNOWN_BOUNDARY'},
    {operation:'import-bundle',path:'schema_version',valid:v=>Number.isInteger(v)&&v!==1,code:'UNSUPPORTED_VERSION'},
    {operation:'restore',path:'digest',valid:v=>str(v)&&!/^[a-f0-9]{64}$/.test(v),code:'INTEGRITY_MISMATCH'},
    {operation:'commit',path:'base_revision_id',valid:v=>v===m.revision_id&&v!==e.revision_id,code:'STALE_REVISION'}
  ];
  for (const [i,c] of negative.entries()) {
    const d=descriptions[i];
    check(c.operation===d.operation&&obj(c.patch)&&c.patch.path===d.path&&d.valid(c.patch.value)&&c.error_code===d.code&&c.state_unchanged===true,'Invalid negative case: '+c.id);
  }
  return {steps:steps.length,negative_cases:cases.length,scope:'specification_only',engine_execution:'not_executed'};
}
async function readContained(repo, path) {
  check(typeof path==='string'&&!isAbsolute(path)&&!path.includes('\\')&&!path.split('/').some(x=>!x||x==='.'||x==='..'),'Unsafe path');
  const abs=resolve(repo,path);
  check(within(repo,abs),'Path outside repository');
  let current=repo;
  for (const segment of path.split('/')) {
    current=resolve(current,segment);
    check(!(await lstat(current)).isSymbolicLink(),'Symlink not allowed: '+path);
  }
  check(within(repo,await realpath(abs))&&(await lstat(abs)).isFile(),'Unsafe fixture file');
  const bytes=await readFile(abs);
  check(bytes.length<=1024*1024,'Reference file too large');
  return bytes;
}
export async function verifyReference(repository=root) {
  const repo=await realpath(repository), scenarioPath='tests/scenarios/clone-to-value.json';
  const bytes=await readContained(repo,scenarioPath), s=validateScenario(JSON.parse(bytes));
  const fixtures={}, hashes={[scenarioPath]:sha(bytes)};
  for (const [key,path] of Object.entries(s.fixtures)) {
    const raw=await readContained(repo,path); fixtures[key]=JSON.parse(raw); hashes[path]=sha(raw);
  }
  const license=await readContained(repo,'LICENSE');
  check(license.toString('utf8').includes('Apache License')&&license.toString('utf8').includes('Version 2.0'),'Missing Apache-2.0 license');
  hashes.LICENSE=sha(license);
  const product=JSON.parse(await readContained(repo,'product/project.json'));
  check(same(product.domain?.invariants,s.expected_invariants)&&same(product.limits,s.limits),'Product contract mismatch');
  return {...validateFixtures(s,fixtures),fixture_sha256:hashes};
}
if (process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  try { console.log(JSON.stringify(await verifyReference(),null,2)); }
  catch (error) { console.error('REFERENCE CONTRACT FAILED: '+error.message); process.exitCode=1; }
}

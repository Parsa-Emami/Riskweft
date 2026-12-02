import { readFile, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

const root=fileURLToPath(new URL('../',import.meta.url));
const check=(ok,msg)=>{if(!ok)throw new Error(msg);};
const equal=(a,b)=>isDeepStrictEqual(a,b);
const digest=(data,alg='sha256',encoding='hex')=>createHash(alg).update(data).digest(encoding);
const exact=v=>typeof v==='string'&&/^\d+\.\d+\.\d+$/.test(v);
const hex=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const sri=v=>typeof v==='string'&&/^sha512-[A-Za-z0-9+/]{86}==$/.test(v);
const https=(url,host)=>{try{const u=new URL(url);return u.protocol==='https:'&&u.hostname===host&&!u.username&&!u.password&&!u.search&&!u.hash&&!u.port;}catch{return false;}};
const licenseList=['MIT','Apache-2.0','MPL-2.0','ISC','BSD-3-Clause'];
const file=path=>readFile(resolve(root,path));
const read=async path=>JSON.parse(await file(path));
const npmRows=lock=>Object.entries(lock.packages).filter(([k])=>k).map(([path,v])=>({path,name:path.split('node_modules/').at(-1),version:v.version,integrity:v.integrity,artifact:v.resolved,license:v.license,dev:v.dev===true,optional:v.optional===true,os:v.os??[],cpu:v.cpu??[],libc:v.libc??[]}));
const composerRows=lock=>['packages','packages-dev'].flatMap(scope=>lock[scope].map(v=>({name:v.name,version:v.version,scope,licenses:v.license,source:v.source?.url??v.support?.source??v.dist?.url,reference:v.source?.reference??v.dist?.reference,dist:v.dist?.url??null,dist_sha1:v.dist?.shasum||null})));
export function verifyChecksum(bytes,wanted,algorithm='sha256'){
  const actual=algorithm==='sha512'?'sha512-'+digest(bytes,'sha512','base64'):digest(bytes);
  check(actual===wanted,'Artifact checksum mismatch');return actual;
}
export function validateResources(t,p,l,c,{platform={os:process.platform,arch:process.arch,libc:process.report.getReport().header.glibcVersionRuntime?'glibc':'other'}}={}){
  check(t.schema_version===2&&t.project==='RiskWeft','Unsupported resource lock schema');
  check(t.status==='locked','Resource pins not finalized');
  check(equal(t.platform,{os:'linux',arch:'x64',libc:'glibc'})&&equal(platform,t.platform),'Unsupported mandatory platform');
  const n=t.runtime.node,m=t.runtime.npm;
  check(exact(n.version)&&exact(m.version)&&p.packageManager==='npm@'+m.version,'Missing or mutable runtime version');
  check(n.artifact==='https://nodejs.org/dist/v'+n.version+'/node-v'+n.version+'-linux-x64.tar.xz'&&n.checksums==='https://nodejs.org/dist/v'+n.version+'/SHASUMS256.txt'&&n.source==='https://github.com/nodejs/node/tree/v'+n.version&&n.source_build==='https://github.com/nodejs/node/blob/v'+n.version+'/BUILDING.md'&&n.license==='MIT'&&!!n.redistribution,'Invalid Node source/license');
  check(m.metadata==='https://registry.npmjs.org/npm/'+m.version&&m.artifact==='https://registry.npmjs.org/npm/-/npm-'+m.version+'.tgz'&&m.source==='https://github.com/npm/cli/tree/v'+m.version&&m.source_build===m.source&&m.license==='Artistic-2.0'&&!!m.redistribution,'Invalid npm source/license');
  check(hex(n.sha256)&&sri(m.integrity)&&hex(t.lockfile_sha256)&&hex(t.composer_lock_sha256),'Missing immutable artifact or lockfile digest');
  check(t.c02_fixture?.path==='tests/fixtures/riskweft/C02/invalid.json'&&t.c02_fixture.license==='Apache-2.0'&&hex(t.c02_fixture.sha256),'Missing immutable C02 fixture digest');
  check(l.lockfileVersion===3&&t.lockfile==='package-lock.json'&&t.registry_source==='https://registry.npmjs.org/','Unsupported npm lockfile');
  for(const scope of ['dependencies','devDependencies']){
    check(equal(t[scope],p[scope])&&equal(l.packages[''][scope],p[scope]),'Manifest/lock mismatch: '+scope);
    for(const [name,version] of Object.entries(p[scope]))check(exact(version)&&l.packages['node_modules/'+name]?.version===version,'Floating or unresolved direct dependency: '+name);
  }
  const rows=npmRows(l);
  check(equal(t.npm_inventory,rows)&&rows.length>0,'npm inventory differs from lockfile');
  for(const x of rows){
    check(exact(x.version)&&sri(x.integrity)&&https(x.artifact,'registry.npmjs.org')&&x.artifact==='https://registry.npmjs.org/'+x.name+'/-/'+x.name.split('/').at(-1)+'-'+x.version+'.tgz','Mutable or invalid npm artifact: '+x.name);
    check(licenseList.includes(x.license)&&!!t.license_policy.redistribution[x.license],'Missing or unsupported npm license: '+x.name);
  }
  const optional=t.optional_api;
  check(optional.required_for_core===false&&optional.lockfile==='apps/control-plane/composer.lock'&&equal(optional.packages,composerRows(c)),'Optional API inventory mismatch');
  for(const x of optional.packages)check(typeof x.reference==='string'&&/^[a-f0-9]{40,64}$/.test(x.reference)&&typeof x.source==='string'&&x.source.startsWith('https://')&&Array.isArray(x.licenses)&&x.licenses.some(l=>['MIT','BSD-3-Clause','Apache-2.0'].includes(l)),'Missing optional Composer source/license: '+x.name);
  const e=t.engine_toolchain;
  check(e.language==='TypeScript'&&e.compiler==='typescript@'+p.devDependencies.typescript&&e.compiler_platform_package==='@typescript/typescript-linux-x64@'+p.devDependencies.typescript&&e.engine_implemented===false,'Invalid engine toolchain');
  check(equal(e.source_build_commands,['npm ci --ignore-scripts','npm run build']),'Missing reproducible source build');
  for(const k of ['external_provider','external_grammar','external_rules','external_dataset'])check(e[k]?.required===false&&typeof e[k].reason==='string'&&e[k].reason.length>0&&!e[k].image&&!e[k].paid,'Unsupported mandatory resource or floating provider/image: '+k);
  check(t.fixtures.license==='Apache-2.0'&&t.fixtures.source==='repository-authored synthetic specification'&&Object.keys(t.fixtures.sha256).length===5&&Object.values(t.fixtures.sha256).every(hex),'Missing fixture license or digest');
  return {npm_packages:rows.length,optional_composer_packages:optional.packages.length,platform:t.platform};
}
export function probe(command,args,expected,run=spawnSync){
  const r=run(command,args,{cwd:root,encoding:'utf8',timeout:30000});
  check(!r.error&&r.status===0,'Required tool unavailable: '+command);
  const value=r.stdout.trim();
  check(value===expected,'Required version mismatch: '+command+' expected '+expected+' got '+value);return value;
}
async function get(url){
  const r=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(90000),headers:{'user-agent':'RiskWeft-resource-verifier'}});
  check(r.ok,'Official artifact/source unavailable: '+url+' '+r.status);return r;
}
async function bytes(url,max=128*1024*1024){
  const r=await get(url);const reader=r.body.getReader();let size=0;const parts=[];
  try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;check(size<=max,'Official artifact exceeds size budget');parts.push(Buffer.from(value));}}finally{await reader.cancel().catch(()=>{});}
  return Buffer.concat(parts,size);
}
async function online(t){
  const n=t.runtime.node,m=t.runtime.npm;
  const sums=(await bytes(n.checksums,1024*1024)).toString('utf8');
  const filename=n.artifact.split('/').at(-1);
  const found=sums.split(/\r?\n/).map(x=>x.trim().split(/\s+/)).filter(x=>x[1]===filename);
  check(found.length===1&&hex(found[0][0]),'Missing official Node checksum');
  const nodeSha=found[0][0];if(n.sha256!==null)check(n.sha256===nodeSha,'Node pin differs from official checksum');
  const archive=await bytes(n.artifact);verifyChecksum(archive,nodeSha);
  const temp=await mkdtemp(join(tmpdir(),'riskweft-node-'));
  try{
    const path=join(temp,filename);await writeFile(path,archive);
    const member=filename.replace('.tar.xz','')+'/bin/node';
    const extracted=spawnSync('tar',['-xOf',path,member],{encoding:null,maxBuffer:256*1024*1024,timeout:60000});
    check(!extracted.error&&extracted.status===0&&extracted.stdout.length>0,'Cannot inspect official Node executable');
    check(digest(extracted.stdout)===digest(await readFile(process.execPath)),'Running Node binary differs from verified official archive');
  }finally{await rm(temp,{recursive:true,force:true});}
  const meta=JSON.parse(await bytes(m.metadata,8*1024*1024));
  check(meta.name==='npm'&&meta.version===m.version&&meta.license===m.license&&meta.dist.tarball===m.artifact&&sri(meta.dist.integrity),'Invalid official npm metadata');
  if(m.integrity!==null)check(m.integrity===meta.dist.integrity,'npm pin differs from official integrity');
  verifyChecksum(await bytes(m.artifact),meta.dist.integrity,'sha512');
  const rows=t.npm_inventory;
  let cursor=0;
  await Promise.all(Array.from({length:6},async()=>{
    while(cursor<rows.length){
      const x=rows[cursor++];
      const metadata=JSON.parse(await bytes('https://registry.npmjs.org/'+encodeURIComponent(x.name)+'/'+x.version,8*1024*1024));
      check(metadata.name===x.name&&metadata.version===x.version&&metadata.license===x.license&&metadata.dist.tarball===x.artifact&&metadata.dist.integrity===x.integrity,'Official npm metadata mismatch: '+x.name);
    }
  }));
  return {node_sha256:nodeSha,npm_integrity:meta.dist.integrity,official_registry_entries:rows.length,node_binary_matches_official_archive:true,npm_archive_checksum_verified:true};
}
export async function verifyResources({network=false}={}){
  const [t,p,l,c,nvm,lockBytes,composerBytes,ops,c01]=await Promise.all([read('docs/engineering/toolchain-lock.json'),read('package.json'),read('package-lock.json'),read('apps/control-plane/composer.lock'),file('.nvmrc'),file('package-lock.json'),file('apps/control-plane/composer.lock'),read('ops/runtime-requirements.json'),read('docs/evidence/C01.json')]);
  const inventory=validateResources(t,p,l,c);
  check(nvm.toString().trim()===t.runtime.node.version,'Node version differs from .nvmrc');
  const lockSha=digest(lockBytes),composerSha=digest(composerBytes);
  if(t.lockfile_sha256!==null)verifyChecksum(lockBytes,t.lockfile_sha256);
  if(t.composer_lock_sha256!==null)verifyChecksum(composerBytes,t.composer_lock_sha256);
  check(ops.paid_or_cloud_account_required===false&&ops.owned_domain_required===false&&ops.providers.length===0&&ops.required_providers.length===0&&ops.optional_providers.every(x=>x.required_for_core===false),'Mandatory paid/cloud or optional provider regression');
  check(c01.passed===true&&equal(c01.fixture_sha256,t.fixtures.sha256),'C01 fixture identity mismatch');
  for(const [path,hash] of Object.entries(t.fixtures.sha256)){
    check(path==='LICENSE'||path==='tests/scenarios/clone-to-value.json'||/^tests\/fixtures\/riskweft\/C01\/(positive|negative|invalid|expected)\.json$/.test(path),'Unsafe fixture path');
    verifyChecksum(await file(path),hash);
  }
  const fixturePath='tests/fixtures/riskweft/C02/invalid.json',fixtureBytes=await file(fixturePath),fixture=JSON.parse(fixtureBytes);
  check(fixture.schema_version===1&&fixture.provenance.license==='Apache-2.0'&&fixture.provenance.contains_real_data===false&&fixture.cases.length===9,'Invalid C02 fixture provenance');
  verifyChecksum(fixtureBytes,t.c02_fixture.sha256);
  const versions={node:probe(process.execPath,['--version'],'v'+t.runtime.node.version),npm:probe('npm',['--version'],t.runtime.npm.version),typescript:probe(resolve(root,'node_modules/.bin/tsc'),['--version'],'Version '+p.devDependencies.typescript),vite:probe(resolve(root,'node_modules/.bin/vite'),['--version'],'vite/'+p.devDependencies.vite+' linux-x64 node-v'+t.runtime.node.version),playwright:probe(resolve(root,'node_modules/.bin/playwright'),['--version'],'Version '+p.devDependencies['@playwright/test'])};
  const installed=[];
  for(const x of t.npm_inventory){
    const compatible=(!x.os.length||x.os.includes(t.platform.os))&&(!x.cpu.length||x.cpu.includes(t.platform.arch))&&(!x.libc.length||x.libc.includes(t.platform.libc));
    if(!compatible)continue;
    let manifest;
    try{manifest=JSON.parse(await file(x.path+'/package.json'));}
    catch(error){if(x.optional&&error.code==='ENOENT'&&x.name.includes('-musl'))continue;throw new Error('Required compatible package unavailable: '+x.name);}
    check(manifest.version===x.version&&manifest.name===x.name,'Installed package version mismatch: '+x.name);installed.push(x.name+'@'+x.version);
  }
  const upstream=network?await online(t):null;
  return {scope:'resource_lock_only',engine_execution:'not_executed',status:t.status,...inventory,versions,installed_packages:installed.length,installed,lockfile_sha256:lockSha,composer_lock_sha256:composerSha,c02_fixture_sha256:digest(fixtureBytes),upstream};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{
    const args=process.argv.slice(2);check(args.every(x=>x==='--online')&&args.length<=1,'Unsupported verifier option');
    console.log(JSON.stringify(await verifyResources({network:args.includes('--online')})));
  }catch(error){console.error('RESOURCE VERIFICATION FAILED: '+error.message);process.exitCode=1;}
}

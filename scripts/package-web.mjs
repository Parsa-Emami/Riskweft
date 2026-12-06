import {cp,mkdir,readdir,readFile,writeFile,rm,lstat} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {git} from './package-source.mjs';
import {json,sha,writeChecksums} from './release-integrity.mjs';
const read=async path=>JSON.parse(await readFile(path,'utf8'));
const demand=(ok,msg)=>{if(!ok)throw Error(msg);};
const licenseNames=/^(licen[cs]e|copying|notice|copyright)([._-].*)?$/i;
function component(row,scope){
 const digest=Buffer.from(row.integrity.slice(7),'base64').toString('hex');
 demand(/^sha512-[A-Za-z0-9+/]{86}==$/.test(row.integrity)&&digest.length===128,'Invalid dependency integrity: '+row.name);
 return {type:'library','bom-ref':row.path,name:row.name,version:row.version,scope,purl:'pkg:npm/'+row.name.split('/').map(encodeURIComponent).join('/')+'@'+row.version,hashes:[{alg:'SHA-512',content:digest}],licenses:[{license:{id:row.license}}],externalReferences:[{type:'distribution',url:row.artifact}],properties:[{name:'riskweft:distribution',value:scope==='required'?'bundled-runtime':'locked-build-or-platform-optional'}]};
}
export async function releaseInventory(){
 const lock=await read('docs/engineering/toolchain-lock.json'),npm=await read('package-lock.json');
 demand(sha(await readFile('package-lock.json'))===lock.lockfile_sha256,'Lockfile digest mismatch');
 const rows=lock.npm_inventory.slice().sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
 demand(rows.length===Object.keys(npm.packages).length-1,'Incomplete lock inventory');
 for(const row of rows){
  const p=npm.packages[row.path];
  demand(p&&p.version===row.version&&p.integrity===row.integrity&&p.resolved===row.artifact&&p.license===row.license&&lock.license_policy.accepted_npm.includes(row.license),'Unsupported or mismatched license/pin: '+row.name);
 }
 const runtime=rows.filter(x=>!x.dev);
 demand(runtime.length>0&&runtime.every(x=>!x.optional&&x.license==='MIT'),'Unexpected runtime dependency; review redistribution obligations');
 const bom=(selected,full)=>({bomFormat:'CycloneDX',specVersion:'1.6',version:1,metadata:{component:{type:'application',name:'RiskWeft',version:(npm.packages[''].version),'bom-ref':'riskweft',licenses:[{license:{id:'Apache-2.0'}}]},properties:[{name:'riskweft:scope',value:full?'locked-source-build-inventory-not-vendored':'bundled-browser-runtime'}]},components:selected.map(row=>component(row,full&&row.dev?'optional':'required'))});
 return {runtime,lock,runtimeBom:bom(runtime,false),buildBom:bom(rows,true),resources:{schema_version:1,scope:'Complete declared source-build and optional API inventory; no toolchain binaries or vendor dependencies redistributed',npm:rows,optional_api:lock.optional_api,runtime_tools:lock.runtime,engine_toolchain:lock.engine_toolchain,rules:{path:'packages/domain/src/rules/stride-pack.json',license:'Apache-2.0',sha256:sha(await readFile('packages/domain/src/rules/stride-pack.json'))},project_license:'Apache-2.0'}};
}
export async function stageWeb(output,{source=git(['rev-parse','HEAD']),dirty=false,inventory=undefined}={}){
 const data=inventory??await releaseInventory();
 await mkdir(output,{recursive:true});
 await cp('dist/web',join(output,'web'),{recursive:true,errorOnExist:true,force:false});
 for(const path of ['scripts/serve-web.mjs','apps/web/src/lib/diagnostics.mjs','apps/web/src/lib/runtime-config.mjs','ops/web','LICENSE','NOTICE','THIRD_PARTY_NOTICES.md','docs/release/SERVICE_POLICY.md','docs/release/MAINTENANCE.md']){
  const dest=join(output,path);await mkdir(resolve(dest,'..'),{recursive:true});await cp(path,dest,{recursive:true});
 }
 await cp('docs/engineering/WEB_RUNBOOK.md',join(output,'README.md'));
 await mkdir(join(output,'resources'),{recursive:true});
 await cp('packages/domain/src/rules/stride-pack.json',join(output,'resources/stride-pack.json'));
 const assets=await readdir(join(output,'web/assets'));
 for(const prefix of ['worker-','rule-worker-','stride-worker-','evaluate-','verify-evaluation-','report-','verify-report-','import-worker-','index-'])demand(assets.some(n=>n.startsWith(prefix)&&n.endsWith('.js')),'Missing actual compiled engine asset: '+prefix);
 await readFile(join(output,'web/sw.js'));await readFile(join(output,'web/index.html'));
 const notices=[];
 for(const row of data.runtime){
  const installed=await read(join(row.path,'package.json'));
  demand(installed.version===row.version&&installed.license===row.license,'Installed runtime dependency differs: '+row.name);
  const dir=join(output,'licenses',row.name.replaceAll('/','__')+'-'+row.version);await mkdir(dir,{recursive:true});
  const names=(await readdir(row.path)).filter(n=>licenseNames.test(n)).sort();
  demand(names.some(n=>/^licen[cs]e|^copying/i.test(n)),'Missing upstream license bytes: '+row.name);
  for(const name of names){const src=join(row.path,name);const st=await lstat(src);demand(st.isFile()&&!st.isSymbolicLink()&&st.size>0,'Invalid upstream notice: '+row.name);await cp(src,join(dir,name));notices.push({package:row.name,version:row.version,license:row.license,path:'licenses/'+row.name.replaceAll('/','__')+'-'+row.version+'/'+name,sha256:sha(await readFile(src))});}
 }
 await writeFile(join(output,'licenses','inventory.json'),json(notices));
 await writeFile(join(output,'SBOM.cdx.json'),json(data.runtimeBom));
 await writeFile(join(output,'release.json'),json({sourceCommit:source,dirty,scope:'browser-local-runtime',engineReady:false,browserWorkerIncluded:true,localDemoStorageIncluded:true,offlineShellIncluded:true,rulePackIncluded:true,serverApiEnabled:false}));
 await writeChecksums(output);
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 const output='dist/release';
 try{const dirty=!!git(['status','--porcelain','--untracked-files=normal']);await rm(output,{recursive:true,force:true});await stageWeb(output,{dirty});console.log('Packaged compatibility browser runtime; source dirty='+dirty+'; server engineReady=false. Complete release: npm run package:release.');}
 catch(e){console.error(e.message);process.exitCode=1;}
}

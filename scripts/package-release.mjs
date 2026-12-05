import {mkdtemp,rm,writeFile,readFile,mkdir,realpath} from 'node:fs/promises';
import {join,resolve,relative,sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import {command,git,gzip,packageSource} from './package-source.mjs';
import {stageWeb,releaseInventory} from './package-web.mjs';
import {sha,json,inventory,writeChecksums,verifyRelease,publishRelease,readCurrent} from './release-integrity.mjs';
const require=(ok,msg)=>{if(!ok)throw Error(msg);};
const root=process.cwd();
const read=async path=>JSON.parse(await readFile(path,'utf8'));
function run(cmd,args){command(cmd,args,{stdio:'inherit'});}
export async function packageRelease(output){
 const source=git(['rev-parse','HEAD']),tree=git(['rev-parse','HEAD^{tree}']),epoch=git(['show','-s','--format=%ct',source]);
 require(git(['status','--porcelain','--untracked-files=normal'])==='','Release requires clean committed source');
 const lock=await read('docs/engineering/toolchain-lock.json');
 require(process.platform==='linux'&&process.arch==='x64'&&process.version==='v'+lock.runtime.node.version,'Unsupported release build platform/toolchain');
 require(command('npm',['--version'],{encoding:'utf8'}).trim()===lock.runtime.npm.version,'Wrong npm version');
 const progress=await read('plans/progress.json'),gates=await read('plans/release-gates.json');
 require(progress.commits.slice(0,30).every(x=>x.status==='verified')&&gates.core_ready,'C30 acceptance required');
 run('node',['scripts/roadmap.mjs','validate']);
 // Reinstall from the exact npm lock and regenerate the build, never package a stale dist/web tree.
 run('npm',['ci','--ignore-scripts','--no-fund']);
 run('node',['scripts/verify-resources.mjs']);
 run('npm',['run','build']);
 require(git(['status','--porcelain','--untracked-files=normal'])===''&&git(['rev-parse','HEAD'])===source,'Source changed during release build');
 const data=await releaseInventory();
 const temp=await mkdtemp(join(root,'dist/.c31-build-'));
 try{
  const runtime=join(temp,'riskweft-runtime');await stageWeb(runtime,{source,inventory:data});
  const tar=command('tar',['--sort=name','--format=gnu','--mtime=@'+epoch,'--owner=0','--group=0','--numeric-owner','--mode=u+rwX,go+rX,go-w','-cf','-','-C',temp,'riskweft-runtime']);
  const runtimeBytes=gzip(tar);
  return await publishRelease(output,source,async stage=>{
   await writeFile(join(stage,'riskweft-runtime.tar.gz'),runtimeBytes);
   await packageSource(join(stage,'riskweft-source.tar.gz'),source);
   await writeFile(join(stage,'runtime-sbom.cdx.json'),json(data.runtimeBom));
   await writeFile(join(stage,'build-sbom.cdx.json'),json(data.buildBom));
   await writeFile(join(stage,'resource-inventory.json'),json(data.resources));
   await writeFile(join(stage,'THIRD_PARTY_NOTICES.md'),await readFile('THIRD_PARTY_NOTICES.md'));
   const subjects=await inventory(stage);
   await writeFile(join(stage,'provenance.json'),json({schema_version:1,scope:'Reproducible local build metadata; unsigned, not release attestation',source_commit:source,source_tree:tree,source_date_epoch:Number(epoch),platform:'linux-x64',toolchain:{node:process.version,npm:lock.runtime.npm.version,typescript:lock.devDependencies.typescript,vite:lock.devDependencies.vite,git:command('git',['--version'],{encoding:'utf8'}).trim(),tar:command('tar',['--version'],{encoding:'utf8'}).split('\n')[0],gzip:command('gzip',['--version'],{encoding:'utf8'}).split('\n')[0]},recipe:['npm ci --ignore-scripts --no-fund','node scripts/verify-resources.mjs','npm run build','git archive + gzip -n','normalized GNU tar + gzip -n'],lockfile_sha256:lock.lockfile_sha256,subjects}));
   const files=await inventory(stage);
   await writeFile(join(stage,'manifest.json'),json({schema_version:1,source_commit:source,source_tree:tree,files}));
   await writeChecksums(stage);
  });
 }finally{await rm(temp,{recursive:true,force:true});}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 try{
  const args=process.argv.slice(2),verify=args[0]==='--verify';if(verify)args.shift();
  require(args.length===0||(args.length===2&&args[0]==='--output'),'Usage: npm run package:release -- [--verify] [--output dist/releases]');
  const output=resolve(root,args[1]??'dist/releases'),dist=resolve(root,'dist');
  require(output.startsWith(dist+sep),'Release output must be below dist/');
  await mkdir(dist,{recursive:true});require(await realpath(dist)===dist,'Unsafe dist directory');
  const r=verify?await readCurrent(output):await packageRelease(output);
  console.log(JSON.stringify({scope:'C31 local release packaging',passed:true,source_commit:r.manifest.source_commit,source_tree:r.manifest.source_tree,manifest_sha256:r.digest,checksums_sha256:r.checksums,files:r.manifest.files}));
 }catch(e){console.error('RELEASE PACKAGING FAILED: '+e.message);process.exitCode=1;}
}

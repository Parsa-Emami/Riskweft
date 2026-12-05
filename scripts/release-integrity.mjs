import {createHash,randomUUID} from 'node:crypto';
import {readFile,mkdir,mkdtemp,readdir,lstat,open,rename,rm,writeFile,realpath} from 'node:fs/promises';
import {join,resolve,relative,sep} from 'node:path';
export const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
export const json=value=>JSON.stringify(value,null,2)+'\n';
const require=(ok,msg)=>{if(!ok)throw Error(msg);};
const id=value=>typeof value==='string'&&/^[0-9a-f]{40}$/.test(value);
const hex=value=>typeof value==='string'&&/^[0-9a-f]{64}$/.test(value);
const safe=name=>typeof name==='string'&&name.length>0&&name.length<=512&&name.split('/').every(x=>/^[A-Za-z0-9_.@+-]+$/.test(x)&&x!=='.'&&x!=='..');
export async function inventory(root){
 const rows=[];
 async function walk(dir,prefix=''){
  for(const entry of (await readdir(dir,{withFileTypes:true})).sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0)){
   const path=prefix+entry.name,full=join(dir,entry.name);
   require(safe(path),'Unsafe package path: '+path);
   const stat=await lstat(full);
   require(!stat.isSymbolicLink(),'Symlink refused: '+path);
   if(stat.isDirectory())await walk(full,path+'/');
   else{require(stat.isFile(),'Nonregular file: '+path);const bytes=await readFile(full);rows.push({path,bytes:bytes.length,sha256:sha(bytes)});}
  }
 }
 await walk(root);return rows.sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
}
export async function writeChecksums(root){
 const rows=(await inventory(root)).filter(x=>x.path!=='SHA256SUMS.txt');
 await writeFile(join(root,'SHA256SUMS.txt'),rows.map(x=>x.sha256+'  '+x.path).join('\n')+'\n');return rows;
}
export async function verifyChecksums(root){
 const rows=(await inventory(root)).filter(x=>x.path!=='SHA256SUMS.txt');
 require(rows.length>0,'Empty release');
 const text=await readFile(join(root,'SHA256SUMS.txt'),'utf8');
 require(text===rows.map(x=>x.sha256+'  '+x.path).join('\n')+'\n','Checksum or exact file inventory mismatch');
 return rows;
}
export async function verifyRelease(dir,expected){
 const rows=await verifyChecksums(dir),text=await readFile(join(dir,'manifest.json'),'utf8'),m=JSON.parse(text);
 require(m.schema_version===1&&id(m.source_commit)&&id(m.source_tree)&&(!expected||m.source_commit===expected),'Wrong release identity');
 require(Array.isArray(m.files)&&JSON.stringify(m.files)===JSON.stringify(rows.filter(x=>x.path!=='manifest.json')),'Release manifest inventory mismatch');
 const names=m.files.map(x=>x.path);
 for(const required of ['riskweft-runtime.tar.gz','riskweft-source.tar.gz','provenance.json','runtime-sbom.cdx.json','build-sbom.cdx.json','resource-inventory.json','THIRD_PARTY_NOTICES.md'])require(names.includes(required),'Missing release payload: '+required);
 require(names.length===7,'Unexpected release payload');
 return {manifest:m,digest:sha(Buffer.from(text)),checksums:sha(await readFile(join(dir,'SHA256SUMS.txt')))};
}
async function syncPath(path){const fd=await open(path,'r');try{await fd.sync();}finally{await fd.close();}}
async function syncTree(dir){for(const e of await readdir(dir,{withFileTypes:true})){const path=join(dir,e.name);if(e.isDirectory())await syncTree(path);else await syncPath(path);}await syncPath(dir);}
export async function readCurrent(root){
 const file=join(root,'current.json'),stat=await lstat(file);require(stat.isFile()&&!stat.isSymbolicLink(),'Invalid current release pointer');
 const pointer=JSON.parse(await readFile(file,'utf8'));
 require(pointer.schema_version===1&&id(pointer.source_commit)&&hex(pointer.manifest_sha256)&&hex(pointer.checksums_sha256),'Invalid current release pointer');
 const path=join(root,pointer.source_commit),info=await lstat(path);require(info.isDirectory()&&!info.isSymbolicLink(),'Invalid release directory');
 const result=await verifyRelease(path,pointer.source_commit);
 require(result.digest===pointer.manifest_sha256&&result.checksums===pointer.checksums_sha256,'Current pointer integrity mismatch');
 return {pointer,path,...result};
}
// A reader only trusts current.json and the checked immutable directory it references.
// Orphans after process death are deliberately non-authoritative; never repair by deleting a valid release.
export async function publishRelease(root,commit,produce,{checkpoint=async()=>{}}={}){
 require(id(commit),'Invalid source commit');await mkdir(root,{recursive:true});
 require((await lstat(root)).isDirectory()&&await realpath(root)===resolve(root),'Unsafe release root');
 const stage=await mkdtemp(join(root,'.stage-')),final=join(root,commit);let pending;
 try{
  await produce(stage);
  const candidate=await verifyRelease(stage,commit);
  await syncTree(stage);
  await checkpoint('staged');
  try{await rename(stage,final);}catch(e){
   if(!['EEXIST','ENOTEMPTY'].includes(e.code))throw e;
   const existingStat=await lstat(final);require(existingStat.isDirectory()&&!existingStat.isSymbolicLink(),'Existing version is not a release directory');
   const existing=await verifyRelease(final,commit);
   require(existing.digest===candidate.digest&&existing.checksums===candidate.checksums,'Immutable release differs; refusing overwrite');
  }
  await syncPath(root);
  const pointer={schema_version:1,source_commit:commit,manifest_sha256:candidate.digest,checksums_sha256:candidate.checksums};
  pending=join(root,'.current-'+randomUUID()+'.tmp');
  await writeFile(pending,json(pointer),{flag:'wx'});await syncPath(pending);
  await rename(pending,join(root,'current.json'));pending=undefined;await syncPath(root);
  await checkpoint('published');
  return await readCurrent(root);
 }finally{await rm(stage,{recursive:true,force:true});if(pending)await rm(pending,{force:true});}
}

import {execFileSync} from 'node:child_process';
import {writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const cap=128*1024*1024;
export function command(cmd,args,options={}){return execFileSync(cmd,args,{maxBuffer:cap,timeout:180000,...options});}
export function git(args){return command('git',args,{encoding:'utf8'}).trim();}
export function gzip(bytes){return command('gzip',['-n','-9'],{input:bytes});}
export async function packageSource(path,commit){
 if(!/^[a-f0-9]{40}$/.test(commit)||git(['rev-parse','HEAD'])!==commit)throw Error('Source commit mismatch');
 if(git(['status','--porcelain','--untracked-files=normal']))throw Error('Source archive requires a clean checkout');
 // git archive uses the commit timestamp and includes tracked source, lockfiles and build recipes, never local dependencies or ignored data.
 const tar=command('git',['archive','--format=tar','--prefix=riskweft-source/',commit]);
 await writeFile(path,gzip(tar),{flag:'wx'});
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 try{if(process.argv.length!==3)throw Error('Usage: node scripts/package-source.mjs <new-output.tar.gz>');await packageSource(resolve(process.argv[2]),git(['rev-parse','HEAD']));}
 catch(e){console.error(e.message);process.exitCode=1;}
}

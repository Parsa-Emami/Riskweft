import {readFile,readdir,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {stripTypeScriptTypes} from 'node:module';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
export async function buildOfflineShell(root='dist/web',source=undefined){
 const ts=source??await readFile(new URL('../apps/web/src/sw.ts',import.meta.url),'utf8');
 const brand=JSON.parse(await readFile(new URL('../ops/web/brand.json',import.meta.url),'utf8'));
 const paths=['/index.html','/icon.svg','/manifest.webmanifest','/icon-192.png','/icon-512.png'];
 for(const entry of await readdir(join(root,'assets'),{withFileTypes:true})){
  if(!entry.isFile()||!/^[-A-Za-z0-9_.]+\.(js|css)$/.test(entry.name))throw Error('Unexpected shell asset: '+entry.name);
  paths.push('/assets/'+entry.name);
 }
 const assets=Object.fromEntries(await Promise.all(paths.sort().map(async path=>[path,hash(await readFile(join(root,path.slice(1))))])));
 const version=hash(JSON.stringify({assets,source:ts,projectId:brand.slug}));
 // Source uses only erasable TypeScript syntax. Classic worker, no module imports.
 const js=stripTypeScriptTypes(ts,{mode:'strip'}).replace(/^export\s*\{\s*\}\s*;?/m,'');
 await writeFile(join(root,'sw.js'),'const SHELL='+JSON.stringify({version,assets,projectId:brand.slug})+';\n'+js);
 return {version,assets};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)console.log(JSON.stringify({scope:'offline shell',...await buildOfflineShell()}));

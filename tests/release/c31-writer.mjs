import {cp} from 'node:fs/promises';
import {publishRelease} from '../../scripts/release-integrity.mjs';
const [root,source,commit,stop]=process.argv.slice(2);
try{
 await publishRelease(root,commit,async stage=>{await cp(source,stage,{recursive:true});},{checkpoint:async where=>{
  if(where===stop){process.send?.({where});await new Promise(()=>{setInterval(()=>{},1000);});}
 }});
}catch(e){console.error(e.message);process.exitCode=1;}

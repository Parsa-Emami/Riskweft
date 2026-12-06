import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { mkdtemp, mkdir, writeFile, rm, readFile, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setup, inspectBuiltShell } from '../../scripts/oss-bootstrap.mjs';

test('missing Node prerequisite is an explicit failure before setup',()=>{
  assert.throws(()=>setup([],()=>{throw new Error('must not run');},'v23.0.0'),/Use Node/);
});
test('partial setup fails without returning a successful capability',()=>{
  const prior=process.env.npm_execpath;process.env.npm_execpath='test-npm';
  let calls=0;
  try{assert.throws(()=>setup([],()=>({status:++calls===1?0:1})),/Setup failed at npm run build/);assert.equal(calls,2);}
  finally{if(prior===undefined)delete process.env.npm_execpath;else process.env.npm_execpath=prior;}
});
test('real occupied loopback port rejects launch with nonzero exit',async t=>{
  const occupied=createServer();occupied.listen(0,'127.0.0.1');await once(occupied,'listening');
  t.after(()=>new Promise(resolve=>occupied.close(resolve)));
  const child=spawn(process.execPath,['scripts/serve-web.mjs','--port',String(occupied.address().port)],{cwd:new URL('../../',import.meta.url),stdio:['ignore','pipe','pipe']});
  let stderr='',stdout='';child.stderr.on('data',x=>stderr+=x);child.stdout.on('data',x=>stdout+=x);
  const timer=setTimeout(()=>child.kill('SIGKILL'),5000);
  try{const [code]=await once(child,'exit');assert.equal(code,1);assert.match(stderr,/EADDRINUSE/);assert.equal(stdout,'');}finally{clearTimeout(timer);}
});

test('C37 doctor detects the observed missing-fingerprinted-asset startup class', async t=>{
 const root=await mkdtemp(join(tmpdir(),'riskweft-c37-shell-'));t.after(()=>rm(root,{recursive:true,force:true}));
 const f=JSON.parse(await readFile('tests/fixtures/riskweft/C37/positive.json','utf8')),n=JSON.parse(await readFile('tests/fixtures/riskweft/C37/negative.json','utf8'));
 const entry=join(root,'index.html'),assets=join(root,'assets');await mkdir(assets);
 assert.equal((await inspectBuiltShell(root)).code,n.expected.missing_entry);
 await writeFile(entry,'<h1>shell</h1>');assert.equal((await inspectBuiltShell(root)).code,n.expected.missing_references);
 const html='<script type="module" src="/assets/'+f.shell.js+'"></script><link rel="stylesheet" href="/assets/'+f.shell.css+'">';
 await writeFile(entry,html);assert.equal((await inspectBuiltShell(root)).code,n.expected.missing_asset);
 await writeFile(join(assets,f.shell.js),'export const ready=true;');await writeFile(join(assets,f.shell.css),'body{}');
 assert.deepEqual(await inspectBuiltShell(root),{ready:true,code:'SHELL_ENTRY_ASSETS_PRESENT',missing:[]});
 await rm(join(assets,f.shell.js));await symlink(join(assets,f.shell.css),join(assets,f.shell.js));
 assert.equal((await inspectBuiltShell(root)).code,n.expected.missing_asset);
 await writeFile(entry,html.replace(f.shell.js,'../outside.js'));assert.equal((await inspectBuiltShell(root)).code,n.expected.bad_asset);
});
test('C37 actual built doctor never asserts live browser or storage readiness',()=>{
 const r=spawnSync(process.execPath,['scripts/oss-bootstrap.mjs','doctor'],{encoding:'utf8',timeout:10000});
 assert.equal(r.status,0,r.stderr);const report=JSON.parse(r.stdout);
 assert.equal(report.webAssetsBuilt,true);assert.equal(report.engineReady,false);
 assert.equal(report.workerHealth,'browser-not-observed');assert.equal(report.storageHealth,'browser-not-observed');assert.equal(typeof report.coreReady,'boolean');
});

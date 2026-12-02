import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { setup } from '../../scripts/oss-bootstrap.mjs';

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

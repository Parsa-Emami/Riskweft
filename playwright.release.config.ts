import {defineConfig} from '@playwright/test';
import {isAbsolute} from 'node:path';
const runtime=process.env.RISKWEFT_RELEASE_RUNTIME;
if(!runtime||!isAbsolute(runtime))throw Error('Absolute extracted runtime directory required');
export default defineConfig({
 testDir:'./tests/browser',testMatch:'clone-to-value.spec.ts',timeout:30000,workers:1,retries:0,
 use:{baseURL:'http://127.0.0.1:4173',browserName:'chromium',headless:true},
 webServer:{cwd:runtime,command:'node scripts/serve-web.mjs --root web --port 4173 --config ops/web/runtime-config.json',url:'http://127.0.0.1:4173/readyz',reuseExistingServer:false,timeout:15000},
 reporter:'list',
});

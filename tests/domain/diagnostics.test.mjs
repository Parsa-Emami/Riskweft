import test from 'node:test';
import assert from 'node:assert/strict';
import {createDiagnosticLog,diagnosticDocument,safeCode,DIAGNOSTIC_LIMIT} from '../../apps/web/src/lib/diagnostics.mjs';
import {readFileSync} from 'node:fs';
const fixture=JSON.parse(readFileSync(new URL('../fixtures/riskweft/C29/negative.json',import.meta.url),'utf8'));
test('C29 closed code log rejects arbitrary values and bounds memory',()=>{
 const log=createDiagnosticLog();for(let i=0;i<100;i++)log.record(i%2?'ENGINE_READY':fixture.sentinels[0]);assert.equal(log.snapshot().length,DIAGNOSTIC_LIMIT);assert.equal(log.snapshot()[0],'CHECK_FAILED');const copied=log.snapshot();copied.push('secret');assert.equal(log.snapshot().length,32);assert.equal(safeCode({code:'ENGINE_READY'}),'CHECK_FAILED');
});
test('C29 fixed diagnostic schema never serializes injected extra fields or raw error strings',()=>{
 const log=createDiagnosticLog();log.record(fixture.sentinels[1]);const value=diagnosticDocument({web:fixture.sentinels[0],engine:'ENGINE_READY',crypto:'PROVIDER_READY',storage:'STORAGE_READ_VERIFIED',quota:'PROVIDER_READY',secret:fixture.sentinels[2]},log);assert.equal(value.web,'CHECK_FAILED');assert.equal(value.engine,'ENGINE_READY');assert.equal(value.core_ready,false);assert.equal(value.private_identity_enabled,false);assert.equal(value.server_engine_enabled,false);assert.equal(Object.keys(value).length,11);for(const s of fixture.sentinels)assert.ok(!JSON.stringify(value).includes(s));
});

import {compileRulePack} from '../../../../packages/domain/src/rules/compiler.ts';
const scope=globalThis as unknown as {onmessage:((event:MessageEvent)=>void)|null;postMessage:(value:unknown)=>void};
scope.onmessage=async event=>{
  const value=event.data;
  if(!value||!Number.isSafeInteger(value.id)||value.id<1)return;
  const result=Object.keys(value).length===2&&typeof value.text==='string'?await compileRulePack(value.text):{ok:false,code:'INVALID_REQUEST',message:'Invalid compilation request.'};
  scope.postMessage({id:value.id,result});
};

import {inspectStride} from '../../../../packages/domain/src/rules/stride.ts';
const scope=globalThis as unknown as {onmessage:((event:MessageEvent)=>void)|null;postMessage:(value:unknown)=>void};
scope.onmessage=async event=>{
  const data=event.data;
  if(!data||!Number.isSafeInteger(data.id)||data.id<1)return;
  const result=Object.keys(data).length===3?await inspectStride(data.text,data.flowId):{ok:false,code:'INVALID_REQUEST',message:'Invalid context request.'};
  scope.postMessage({id:data.id,result});
};

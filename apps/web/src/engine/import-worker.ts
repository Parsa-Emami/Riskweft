import {importModel} from '../../../../packages/domain/src/import.ts';
const scope=globalThis as unknown as {onmessage:((event:MessageEvent)=>void)|null;postMessage:(value:unknown)=>void};
scope.onmessage=async event=>{
  const value=event.data;
  if(!value||!Number.isSafeInteger(value.id)||value.id<1)return;
  const result=Object.keys(value).length===3&&typeof value.name==='string'&&value.bytes instanceof ArrayBuffer?await importModel(value.name,new Uint8Array(value.bytes)):{ok:false,code:'INVALID_REQUEST'};
  scope.postMessage({id:value.id,result});
};

import {exportBundle} from '../../../../packages/domain/src/export.ts';
import {buildPrintableReport,type PrintableResult} from '../../../../packages/domain/src/report.ts';
import type {Scope} from '../../../../packages/domain/src/storage.ts';
const scope:Scope={owner:'local-demo',project:'project-c03'};
const port=globalThis as unknown as {onmessage:((event:MessageEvent)=>void)|null;postMessage:(value:unknown)=>void};
port.onmessage=async({data})=>{
 if(!data||typeof data.id!=='number'||!Number.isSafeInteger(data.id)||data.id<1)return;
 let result:PrintableResult;
 try{
  if(data.kind==='portable'&&typeof data.text==='string')result=await buildPrintableReport(data.text,scope,typeof data.expected==='string'?data.expected:undefined);
  else if(data.kind==='live'&&typeof data.revision==='string'&&typeof data.pack==='string'&&typeof data.proof==='string'){
   const exported=await exportBundle(data.revision,data.pack,data.proof,data.reviews,scope);
   result=exported.ok?await buildPrintableReport(exported.text,scope,exported.digest):exported;
  }else result={ok:false,code:'INVALID_REQUEST',message:'Unsupported report request.'};
 }catch{result={ok:false,code:'REPORT_FAILED',message:'Report worker rejected the request.'};}
 port.postMessage({id:data.id,result});
};

import {importBundle,importedReviewRows} from './export.ts';
import {readDraft} from './editor.ts';
import {digestText,type Scope} from './storage.ts';
import {renderReportDocument,REPORT_FORMAT} from './report-document.ts';
export type PrintableReport={format:typeof REPORT_FORMAT;html:string;digest:string;bundleDigest:string;semanticDigest:string;revisionId:string;threats:number;reviews:number};
export type PrintableResult={ok:true;report:PrintableReport}|{ok:false;code:string;message:string};
export async function buildPrintableReport(bundleText:string,scope:Scope,expectedDigest?:string):Promise<PrintableResult>{
 const result=await importBundle(bundleText,scope,expectedDigest);
 if(!result.ok)return result;
 try{
  const bundle=result.bundle,model=readDraft(bundle.revisionText);
  if(!model.ok)return {ok:false,code:'INVALID_MODEL',message:'Portable model invalid.'};
  const html=renderReportDocument(bundle,model.revision,importedReviewRows(bundle));
  return {ok:true,report:{format:REPORT_FORMAT,html,digest:await digestText(html),bundleDigest:bundle.digest,semanticDigest:bundle.semanticHash.digest,revisionId:bundle.proof.report.revision_id,threats:bundle.proof.provenance.threats.length,reviews:bundle.reviews.decisions.length}};
 }catch(error){return {ok:false,code:error instanceof Error&&error.message==='REPORT_TOO_LARGE'?'REPORT_TOO_LARGE':'REPORT_FAILED',message:'Printable report could not be generated; no partial file.'};}
}

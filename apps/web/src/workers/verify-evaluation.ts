import {dispatchEvaluation,type EvaluationEnvelope} from '../../../../packages/domain/src/evaluation.ts';
const scope=globalThis as unknown as {onmessage:((event:MessageEvent)=>void)|null;postMessage:(message:EvaluationEnvelope)=>void};
scope.onmessage=event=>{void dispatchEvaluation(event.data,message=>scope.postMessage(message),false);};

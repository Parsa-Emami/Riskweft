import type {EvaluationEnvelope} from '../../../../packages/domain/src/evaluation.ts';
import {dispatchThreatEvaluation} from '../../../../packages/domain/src/threats.ts';
const scope=globalThis as unknown as {onmessage:((event:MessageEvent)=>void)|null;postMessage:(message:EvaluationEnvelope)=>void};
scope.onmessage=event=>{void dispatchThreatEvaluation(event.data,message=>scope.postMessage(message),false);};

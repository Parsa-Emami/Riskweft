import { dispatchHashedRequest, type Response } from '../../../../packages/domain/src/index';
const scope = globalThis as unknown as { onmessage: ((event: MessageEvent<unknown>) => void) | null; postMessage: (message: Response) => void };
scope.onmessage = async event => {
  const response = await dispatchHashedRequest(event.data);
  if (response !== null) scope.postMessage(response);
};

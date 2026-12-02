import { dispatchRequest, type Response } from '../../../../packages/domain/src/index';
const scope = globalThis as unknown as { onmessage: ((event: MessageEvent<unknown>) => void) | null; postMessage: (message: Response) => void };
scope.onmessage = event => {
  const response = dispatchRequest(event.data);
  if (response !== null) scope.postMessage(response);
};

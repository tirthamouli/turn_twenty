import type { KociembaWorkerRequest, KociembaWorkerResponse } from '../types';
import type { KociembaSearchOptions } from './search';
import { isAbortError, KociembaSolverError, solveKociemba } from './search';
import { getKociembaTables } from './tables';

export interface KociembaWorkerScope {
  addEventListener(
    type: 'message',
    listener: (event: { readonly data: KociembaWorkerRequest }) => void,
  ): void;
  removeEventListener(
    type: 'message',
    listener: (event: { readonly data: KociembaWorkerRequest }) => void,
  ): void;
  postMessage(message: KociembaWorkerResponse): void;
}

export function createKociembaWorkerHandler(
  postMessage: (message: KociembaWorkerResponse) => void,
): (request: KociembaWorkerRequest) => void {
  const cancelledRequestIds = new Set<number>();

  return (request: KociembaWorkerRequest): void => {
    switch (request.type) {
      case 'cancel': {
        cancelledRequestIds.add(request.requestId);
        return;
      }

      case 'init': {
        const startTime = performance.now();
        postMessage({
          type: 'progress',
          requestId: request.requestId,
          progress: {
            phase: 'initializing',
            currentDepth: 0,
            nodesExplored: 0,
            elapsedMs: 0,
          },
        });

        try {
          getKociembaTables();
          postMessage({
            type: 'ready',
            requestId: request.requestId,
            initTimeMs: Math.max(0, performance.now() - startTime),
          });
        } catch (error: unknown) {
          postMessage({
            type: 'error',
            requestId: request.requestId,
            message: error instanceof Error ? error.message : String(error),
            code: 'WORKER_ERROR',
          });
        }
        return;
      }

      case 'solve': {
        if (cancelledRequestIds.has(request.requestId)) {
          cancelledRequestIds.delete(request.requestId);
          postMessage({ type: 'cancelled', requestId: request.requestId });
          return;
        }

        const options: KociembaSearchOptions = {
          shouldAbort: () => cancelledRequestIds.has(request.requestId),
          onProgress: (progress) => {
            if (!cancelledRequestIds.has(request.requestId)) {
              postMessage({
                type: 'progress',
                requestId: request.requestId,
                progress,
              });
            }
          },
          ...(request.targetMaxMoves !== undefined
            ? { targetMaxMoves: request.targetMaxMoves }
            : {}),
          ...(request.maxTimeMs !== undefined
            ? { maxTimeMs: request.maxTimeMs }
            : {}),
        };

        try {
          const result = solveKociemba(request.facelets, options);
          if (cancelledRequestIds.has(request.requestId)) {
            postMessage({ type: 'cancelled', requestId: request.requestId });
          } else {
            postMessage({
              type: 'result',
              requestId: request.requestId,
              result,
            });
          }
        } catch (error: unknown) {
          if (isAbortError(error)) {
            postMessage({ type: 'cancelled', requestId: request.requestId });
          } else if (error instanceof KociembaSolverError) {
            postMessage({
              type: 'error',
              requestId: request.requestId,
              message: error.message,
              code: error.code,
            });
          } else {
            postMessage({
              type: 'error',
              requestId: request.requestId,
              message: error instanceof Error ? error.message : String(error),
              code: 'WORKER_ERROR',
            });
          }
        } finally {
          cancelledRequestIds.delete(request.requestId);
        }
        return;
      }
    }
  };
}

export function attachKociembaWorker(scope: KociembaWorkerScope): () => void {
  const handler = createKociembaWorkerHandler((message) => {
    scope.postMessage(message);
  });
  const onMessage = (event: { readonly data: KociembaWorkerRequest }): void => {
    handler(event.data);
  };
  scope.addEventListener('message', onMessage);
  return () => {
    scope.removeEventListener('message', onMessage);
  };
}

const candidateScope = globalThis as Partial<KociembaWorkerScope>;
if (
  typeof self !== 'undefined' &&
  typeof candidateScope.addEventListener === 'function' &&
  typeof candidateScope.postMessage === 'function'
) {
  attachKociembaWorker(globalThis);
}

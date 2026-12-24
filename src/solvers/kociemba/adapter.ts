import type {
  FaceletString,
  SolveProgress,
  SolveResult,
  SolverMode,
} from '../../core';
import { SOLVED_FACELETS, validateFacelets } from '../../core';
import type {
  KociembaWorkerRequest,
  KociembaWorkerResponse,
  SolveOptions,
  SolverAdapter,
} from '../types';
import { createAbortError, KociembaSolverError } from './search';

export interface WorkerLike {
  postMessage(message: KociembaWorkerRequest): void;
  addEventListener(
    type: 'message',
    listener: (event: { readonly data: KociembaWorkerResponse }) => void,
  ): void;
  addEventListener(
    type: 'error',
    listener: (event: { readonly message?: string; readonly error?: unknown }) => void,
  ): void;
  removeEventListener(
    type: 'message',
    listener: (event: { readonly data: KociembaWorkerResponse }) => void,
  ): void;
  removeEventListener(
    type: 'error',
    listener: (event: { readonly message?: string; readonly error?: unknown }) => void,
  ): void;
  terminate(): void;
}

export interface KociembaAdapterOptions {
  readonly createWorker?: () => WorkerLike;
}

interface PendingInit {
  readonly requestId: number;
  readonly promise: Promise<void>;
  readonly resolve: () => void;
  readonly reject: (error: unknown) => void;
  readonly progressListeners: Set<(progress: SolveProgress) => void>;
}

interface ActiveSolve {
  readonly requestId: number;
  readonly resolve: (result: SolveResult) => void;
  readonly reject: (error: unknown) => void;
  readonly onProgress?: (progress: SolveProgress) => void;
  readonly cleanupAbort: () => void;
}

function createDefaultKociembaWorker(): WorkerLike {
  return new Worker(new URL('./kociemba.worker.ts', import.meta.url), {
    type: 'module',
  });
}

function isSignalAborted(signal: AbortSignal): boolean {
  return signal.aborted;
}

function formatWorkerErrorEvent(event: {
  readonly message?: string;
  readonly error?: unknown;
}): string {
  if (typeof event.message === 'string' && event.message.length > 0) {
    return event.message;
  }
  if (event.error instanceof Error && event.error.message.length > 0) {
    return event.error.message;
  }
  return 'Kociemba worker encountered an unexpected error';
}

export class KociembaSolverAdapter implements SolverAdapter {
  readonly mode: SolverMode = 'fast';

  private readonly createWorker: () => WorkerLike;
  private worker: WorkerLike | null = null;
  private messageListener:
    | ((event: { readonly data: KociembaWorkerResponse }) => void)
    | null = null;
  private errorListener:
    | ((event: { readonly message?: string; readonly error?: unknown }) => void)
    | null = null;
  private initialized = false;
  private disposed = false;
  private nextRequestId = 1;
  private pendingInit: PendingInit | null = null;
  private activeSolve: ActiveSolve | null = null;

  constructor(options?: KociembaAdapterOptions) {
    this.createWorker = options?.createWorker ?? createDefaultKociembaWorker;
  }

  init(onProgress?: (progress: SolveProgress) => void): Promise<void> {
    if (this.disposed) {
      return Promise.reject(
        new KociembaSolverError(
          'WORKER_ERROR',
          'Kociemba solver adapter has been disposed',
        ),
      );
    }

    if (this.initialized) {
      return Promise.resolve();
    }

    if (this.pendingInit !== null) {
      if (onProgress !== undefined) {
        this.pendingInit.progressListeners.add(onProgress);
      }
      return this.pendingInit.promise;
    }

    let worker: WorkerLike;
    try {
      worker = this.ensureWorker();
    } catch (error: unknown) {
      return Promise.reject(
        new KociembaSolverError(
          'WORKER_ERROR',
          error instanceof Error ? error.message : 'Failed to create Kociemba worker',
          undefined,
          { cause: error },
        ),
      );
    }

    const requestId = this.nextRequestId;
    this.nextRequestId += 1;

    const progressListeners = new Set<(progress: SolveProgress) => void>();
    if (onProgress !== undefined) {
      progressListeners.add(onProgress);
    }

    let resolvePromise!: () => void;
    let rejectPromise!: (error: unknown) => void;
    const promise = new Promise<void>((resolve, reject) => {
      resolvePromise = resolve;
      rejectPromise = reject;
    });

    this.pendingInit = {
      requestId,
      promise,
      resolve: resolvePromise,
      reject: rejectPromise,
      progressListeners,
    };

    try {
      worker.postMessage({ type: 'init', requestId });
    } catch (error: unknown) {
      this.pendingInit = null;
      this.initialized = false;
      this.teardownWorker();
      rejectPromise(
        new KociembaSolverError(
          'WORKER_ERROR',
          error instanceof Error ? error.message : 'Failed to initialize Kociemba worker',
          undefined,
          { cause: error },
        ),
      );
    }

    return promise;
  }

  async solve(facelets: FaceletString, options: SolveOptions): Promise<SolveResult> {
    if (this.disposed) {
      throw new KociembaSolverError(
        'WORKER_ERROR',
        'Kociemba solver adapter has been disposed',
      );
    }

    if (options.signal.aborted) {
      throw createAbortError();
    }

    const validation = validateFacelets(facelets);
    if (!validation.valid) {
      throw new KociembaSolverError(
        'INVALID_FACELETS',
        validation.error ?? 'Invalid facelets',
        validation.code,
      );
    }

    if (facelets === SOLVED_FACELETS) {
      options.onProgress?.({
        phase: 'done',
        currentDepth: 0,
        nodesExplored: 0,
        bestMoveCount: 0,
        elapsedMs: 0,
      });
      return {
        mode: 'fast',
        moves: [],
        moveCount: 0,
        solveTimeMs: 0,
        isProvablyOptimal: false,
      };
    }

    await this.awaitInitWithAbort(options.signal, options.onProgress);

    if (this.isDisposed()) {
      throw new KociembaSolverError(
        'WORKER_ERROR',
        'Kociemba solver adapter has been disposed',
      );
    }

    if (isSignalAborted(options.signal)) {
      throw createAbortError();
    }

    if (this.activeSolve !== null) {
      this.cancelActiveSolve('Superseded by a newer solve request', true);
    }

    const worker = this.ensureWorker();
    const requestId = this.nextRequestId;
    this.nextRequestId += 1;

    return new Promise<SolveResult>((resolve, reject) => {
      const onAbort = (): void => {
        if (this.activeSolve?.requestId === requestId) {
          this.cancelActiveSolve('Solve aborted', true);
        }
      };

      options.signal.addEventListener('abort', onAbort, { once: true });
      const cleanupAbort = (): void => {
        options.signal.removeEventListener('abort', onAbort);
      };

      this.activeSolve =
        options.onProgress !== undefined
          ? {
              requestId,
              resolve,
              reject,
              onProgress: options.onProgress,
              cleanupAbort,
            }
          : {
              requestId,
              resolve,
              reject,
              cleanupAbort,
            };

      const request: KociembaWorkerRequest = {
        type: 'solve',
        requestId,
        facelets,
        ...(options.targetMaxMoves !== undefined
          ? { targetMaxMoves: options.targetMaxMoves }
          : {}),
        ...(options.maxTimeMs !== undefined
          ? { maxTimeMs: options.maxTimeMs }
          : {}),
      };

      try {
        worker.postMessage(request);
      } catch (error: unknown) {
        this.clearActiveSolveIfMatching(requestId);
        cleanupAbort();
        reject(
          new KociembaSolverError(
            'WORKER_ERROR',
            error instanceof Error ? error.message : 'Failed to post solve request',
            undefined,
            { cause: error },
          ),
        );
      }
    });
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }

    this.disposed = true;
    this.initialized = false;

    const pendingInit = this.pendingInit;
    this.pendingInit = null;
    if (pendingInit !== null) {
      pendingInit.reject(
        new KociembaSolverError(
          'WORKER_ERROR',
          'Kociemba solver adapter has been disposed',
        ),
      );
    }

    if (this.activeSolve !== null) {
      this.cancelActiveSolve('Kociemba solver adapter has been disposed', false);
    }

    this.teardownWorker();
  }

  private awaitInitWithAbort(
    signal: AbortSignal,
    onProgress?: (progress: SolveProgress) => void,
  ): Promise<void> {
    if (signal.aborted) {
      return Promise.reject(createAbortError('Solve aborted'));
    }

    const initProgressForwarder =
      onProgress !== undefined
        ? (progress: SolveProgress): void => {
            onProgress(progress);
          }
        : undefined;

    const initPromise = this.init(initProgressForwarder);
    const trackedPendingInit = this.pendingInit;

    if (this.initialized || trackedPendingInit === null) {
      return initPromise;
    }

    return new Promise<void>((resolve, reject) => {
      let settled = false;

      const cleanup = (): void => {
        signal.removeEventListener('abort', onAbort);
        if (initProgressForwarder !== undefined) {
          trackedPendingInit.progressListeners.delete(initProgressForwarder);
        }
      };

      const onAbort = (): void => {
        if (settled) {
          return;
        }
        settled = true;
        cleanup();
        reject(createAbortError('Solve aborted'));
      };

      signal.addEventListener('abort', onAbort, { once: true });

      if (signal.aborted) {
        onAbort();
        return;
      }

      initPromise.then(
        () => {
          if (settled) {
            return;
          }
          settled = true;
          cleanup();
          resolve();
        },
        (error: unknown) => {
          if (settled) {
            return;
          }
          settled = true;
          cleanup();
          reject(error instanceof Error ? error : new Error(String(error)));
        },
      );
    });
  }

  private isDisposed(): boolean {
    return this.disposed;
  }

  private clearActiveSolveIfMatching(requestId: number): void {
    if (this.activeSolve?.requestId === requestId) {
      this.activeSolve = null;
    }
  }

  private ensureWorker(): WorkerLike {
    if (this.worker !== null) {
      return this.worker;
    }

    const worker = this.createWorker();
    const onMessage = (event: { readonly data: KociembaWorkerResponse }): void => {
      this.handleWorkerMessage(event.data);
    };
    const onError = (event: {
      readonly message?: string;
      readonly error?: unknown;
    }): void => {
      this.handleWorkerError(event);
    };

    worker.addEventListener('message', onMessage);
    worker.addEventListener('error', onError);
    this.worker = worker;
    this.messageListener = onMessage;
    this.errorListener = onError;
    return worker;
  }

  private teardownWorker(): void {
    const worker = this.worker;
    const onMessage = this.messageListener;
    const onError = this.errorListener;

    this.worker = null;
    this.messageListener = null;
    this.errorListener = null;

    if (worker === null) {
      return;
    }

    if (onMessage !== null) {
      worker.removeEventListener('message', onMessage);
    }
    if (onError !== null) {
      worker.removeEventListener('error', onError);
    }
    worker.terminate();
  }

  private cancelActiveSolve(reason: string, notifyWorker: boolean): void {
    const active = this.activeSolve;
    if (active === null) {
      return;
    }

    this.activeSolve = null;
    active.cleanupAbort();

    if (notifyWorker && this.worker !== null) {
      try {
        this.worker.postMessage({ type: 'cancel', requestId: active.requestId });
      } catch {
        // Worker may already be terminating; caller still receives AbortError.
      }
    }

    active.reject(createAbortError(reason));
  }

  private handleWorkerMessage(message: KociembaWorkerResponse): void {
    switch (message.type) {
      case 'progress': {
        if (this.pendingInit?.requestId === message.requestId) {
          for (const listener of this.pendingInit.progressListeners) {
            listener(message.progress);
          }
          return;
        }
        if (this.activeSolve?.requestId === message.requestId) {
          this.activeSolve.onProgress?.(message.progress);
        }
        return;
      }

      case 'ready': {
        if (this.pendingInit?.requestId !== message.requestId) {
          return;
        }
        const pendingInit = this.pendingInit;
        this.pendingInit = null;
        this.initialized = true;
        pendingInit.resolve();
        return;
      }

      case 'result': {
        if (this.activeSolve?.requestId !== message.requestId) {
          return;
        }
        const active = this.activeSolve;
        this.activeSolve = null;
        active.cleanupAbort();
        active.resolve(message.result);
        return;
      }

      case 'cancelled': {
        if (this.activeSolve?.requestId !== message.requestId) {
          return;
        }
        const active = this.activeSolve;
        this.activeSolve = null;
        active.cleanupAbort();
        active.reject(createAbortError());
        return;
      }

      case 'error': {
        if (this.pendingInit?.requestId === message.requestId) {
          const pendingInit = this.pendingInit;
          this.pendingInit = null;
          this.initialized = false;
          this.teardownWorker();
          pendingInit.reject(
            new KociembaSolverError(
              message.code ?? 'WORKER_ERROR',
              message.message,
            ),
          );
          return;
        }
        if (this.activeSolve?.requestId === message.requestId) {
          const active = this.activeSolve;
          this.activeSolve = null;
          active.cleanupAbort();
          active.reject(
            new KociembaSolverError(
              message.code ?? 'SEARCH_FAILED',
              message.message,
            ),
          );
        }
        return;
      }
    }
  }

  private handleWorkerError(event: {
    readonly message?: string;
    readonly error?: unknown;
  }): void {
    const message = formatWorkerErrorEvent(event);
    const pendingInit = this.pendingInit;
    const active = this.activeSolve;

    this.pendingInit = null;
    this.activeSolve = null;
    this.initialized = false;
    this.teardownWorker();

    if (pendingInit !== null) {
      pendingInit.reject(new KociembaSolverError('WORKER_ERROR', message));
    }

    if (active !== null) {
      active.cleanupAbort();
      active.reject(new KociembaSolverError('WORKER_ERROR', message));
    }
  }
}

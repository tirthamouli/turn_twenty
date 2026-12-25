import type {
  FaceletString,
  SolveProgress,
  SolveResult,
  SolverMode,
} from '../../core';
import { SOLVED_FACELETS, validateFacelets } from '../../core';
import { createAbortError } from '../kociemba/search';
import type {
  OptimalCapabilities,
  OptimalWorkerRequest,
  OptimalWorkerResponse,
  SolveOptions,
  SolverAdapter,
  WasmTier,
} from '../types';
import { checkOptimalCapabilities, OptimalSolverError } from './protocol';

export interface OptimalWorkerLike {
  postMessage(message: OptimalWorkerRequest): void;
  addEventListener(
    type: 'message',
    listener: (event: { readonly data: OptimalWorkerResponse }) => void,
  ): void;
  addEventListener(
    type: 'error',
    listener: (event: { readonly message?: string; readonly error?: unknown }) => void,
  ): void;
  removeEventListener(
    type: 'message',
    listener: (event: { readonly data: OptimalWorkerResponse }) => void,
  ): void;
  removeEventListener(
    type: 'error',
    listener: (event: { readonly message?: string; readonly error?: unknown }) => void,
  ): void;
  terminate(): void;
}

export interface OptimalAdapterOptions {
  readonly createWorker?: () => OptimalWorkerLike;
  readonly capabilities?: OptimalCapabilities;
  readonly checkCapabilities?: () => OptimalCapabilities;
  readonly defaultTier?: WasmTier;
  readonly threads?: number;
}

interface PendingInit {
  readonly requestId: number;
  readonly tier: WasmTier;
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

function createDefaultOptimalWorker(): OptimalWorkerLike {
  return new Worker(new URL('./optimal.worker.ts', import.meta.url), {
    type: 'module',
  });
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
  return 'Optimal WASM worker encountered an unexpected error';
}

function createUnsupportedError(caps: OptimalCapabilities): OptimalSolverError {
  return new OptimalSolverError(
    'OPTIMAL_UNSUPPORTED',
    `Optimal WASM solver is unavailable: ${caps.reason ?? 'UNSUPPORTED_ENVIRONMENT'}`,
    caps.reason !== undefined ? { unsupportedReason: caps.reason } : undefined,
  );
}

export class OptimalSolverAdapter implements SolverAdapter {
  readonly mode: SolverMode = 'optimal';

  private readonly createWorker: () => OptimalWorkerLike;
  private readonly capabilitiesProvider: () => OptimalCapabilities;
  private readonly defaultTierOverride: WasmTier | undefined;
  private readonly configuredThreads: number | undefined;

  private worker: OptimalWorkerLike | null = null;
  private messageListener:
    | ((event: { readonly data: OptimalWorkerResponse }) => void)
    | null = null;
  private errorListener:
    | ((event: { readonly message?: string; readonly error?: unknown }) => void)
    | null = null;

  private initializedTier: WasmTier | null = null;
  private activeTier: WasmTier;
  private tableCachedInIndexedDb: boolean | null = null;
  private disposed = false;
  private nextRequestId = 1;
  private pendingInit: PendingInit | null = null;
  private activeSolve: ActiveSolve | null = null;

  constructor(options?: OptimalAdapterOptions) {
    this.createWorker = options?.createWorker ?? createDefaultOptimalWorker;
    if (options?.checkCapabilities !== undefined) {
      this.capabilitiesProvider = options.checkCapabilities;
    } else if (options?.capabilities !== undefined) {
      const staticCaps = options.capabilities;
      this.capabilitiesProvider = () => staticCaps;
    } else {
      this.capabilitiesProvider = checkOptimalCapabilities;
    }
    this.defaultTierOverride = options?.defaultTier;
    this.configuredThreads = options?.threads;
    this.activeTier =
      this.defaultTierOverride ?? this.capabilitiesProvider().defaultTier;
  }

  getCapabilities(): OptimalCapabilities {
    return this.capabilitiesProvider();
  }

  getTableCacheState(tier?: WasmTier): boolean | null {
    if (tier !== undefined && this.activeTier !== tier) {
      return null;
    }
    return this.tableCachedInIndexedDb;
  }

  isTableCachedInIndexedDb(): boolean {
    return this.tableCachedInIndexedDb === true;
  }

  getActiveTier(): WasmTier {
    return this.activeTier;
  }

  init(
    onProgress?: (progress: SolveProgress) => void,
    tierOverride?: WasmTier,
  ): Promise<void> {
    if (this.disposed) {
      return Promise.reject(
        new OptimalSolverError(
          'WORKER_ERROR',
          'Optimal solver adapter has been disposed',
        ),
      );
    }

    const caps = this.getCapabilities();
    if (!caps.supported) {
      return Promise.reject(createUnsupportedError(caps));
    }

    const targetTier =
      tierOverride ?? this.defaultTierOverride ?? caps.defaultTier;
    if (this.activeTier !== targetTier) {
      this.tableCachedInIndexedDb = null;
    }
    this.activeTier = targetTier;

    if (this.initializedTier === targetTier && this.worker !== null) {
      return Promise.resolve();
    }

    if (this.pendingInit !== null) {
      if (this.pendingInit.tier === targetTier) {
        if (onProgress !== undefined) {
          this.pendingInit.progressListeners.add(onProgress);
        }
        return this.pendingInit.promise;
      }
      const superseded = this.pendingInit;
      this.pendingInit = null;
      this.teardownWorker();
      superseded.reject(createAbortError('Superseded by tier change'));
    } else if (this.worker !== null && this.initializedTier !== targetTier) {
      this.teardownWorker();
    }

    let worker: OptimalWorkerLike;
    try {
      worker = this.ensureWorker();
    } catch (error: unknown) {
      return Promise.reject(
        new OptimalSolverError(
          'WORKER_ERROR',
          error instanceof Error
            ? error.message
            : 'Failed to create optimal WASM worker',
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
      tier: targetTier,
      promise,
      resolve: resolvePromise,
      reject: rejectPromise,
      progressListeners,
    };

    const request: OptimalWorkerRequest = {
      type: 'init',
      requestId,
      tier: targetTier,
      ...(this.configuredThreads !== undefined
        ? { threads: this.configuredThreads }
        : {}),
    };

    try {
      worker.postMessage(request);
    } catch (error: unknown) {
      this.pendingInit = null;
      this.teardownWorker();
      rejectPromise(
        new OptimalSolverError(
          'WORKER_ERROR',
          error instanceof Error
            ? error.message
            : 'Failed to initialize optimal WASM worker',
          { cause: error },
        ),
      );
    }

    return promise;
  }

  solve(facelets: FaceletString, options: SolveOptions): Promise<SolveResult> {
    if (this.disposed) {
      return Promise.reject(
        new OptimalSolverError(
          'WORKER_ERROR',
          'Optimal solver adapter has been disposed',
        ),
      );
    }

    const caps = this.getCapabilities();
    if (!caps.supported) {
      return Promise.reject(createUnsupportedError(caps));
    }

    if (options.signal.aborted) {
      return Promise.reject(createAbortError());
    }

    const validation = validateFacelets(facelets);
    if (!validation.valid) {
      return Promise.reject(
        new OptimalSolverError(
          'INVALID_FACELETS',
          validation.error ?? 'Invalid facelets',
          { validationCode: validation.code },
        ),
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
      return Promise.resolve({
        mode: 'optimal',
        moves: [],
        moveCount: 0,
        solveTimeMs: 0,
        isProvablyOptimal: true,
      });
    }

    if (this.activeSolve !== null) {
      this.hardCancel('Superseded by a newer solve request');
    }

    const targetTier =
      options.wasmTier ?? this.defaultTierOverride ?? caps.defaultTier;
    if (this.activeTier !== targetTier) {
      this.tableCachedInIndexedDb = null;
    }
    this.activeTier = targetTier;

    const requestId = this.nextRequestId;
    this.nextRequestId += 1;

    return new Promise<SolveResult>((resolve, reject) => {
      const onAbort = (): void => {
        if (this.activeSolve?.requestId === requestId) {
          this.hardCancel('Solve aborted');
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

      void this.init(options.onProgress, targetTier).then(
        () => {
          if (this.activeSolve?.requestId !== requestId) {
            return;
          }
          if (this.disposed) {
            const active = this.activeSolve;
            this.activeSolve = null;
            active.cleanupAbort();
            active.reject(
              new OptimalSolverError(
                'WORKER_ERROR',
                'Optimal solver adapter has been disposed',
              ),
            );
            return;
          }
          if (options.signal.aborted) {
            this.hardCancel('Solve aborted');
            return;
          }

          let worker: OptimalWorkerLike;
          try {
            worker = this.ensureWorker();
          } catch (error: unknown) {
            const active = this.activeSolve;
            this.activeSolve = null;
            active.cleanupAbort();
            active.reject(
              new OptimalSolverError(
                'WORKER_ERROR',
                error instanceof Error
                  ? error.message
                  : 'Failed to create optimal WASM worker',
                { cause: error },
              ),
            );
            return;
          }

          const request: OptimalWorkerRequest = {
            type: 'solve',
            requestId,
            facelets,
            tier: targetTier,
            ...(this.configuredThreads !== undefined
              ? { threads: this.configuredThreads }
              : {}),
          };

          try {
            worker.postMessage(request);
          } catch (error: unknown) {
            const active = this.activeSolve;
            this.activeSolve = null;
            active.cleanupAbort();
            this.teardownWorker();
            active.reject(
              new OptimalSolverError(
                'WORKER_ERROR',
                error instanceof Error
                  ? error.message
                  : 'Failed to post optimal solve request',
                { cause: error },
              ),
            );
          }
        },
        (error: unknown) => {
          if (this.activeSolve?.requestId !== requestId) {
            return;
          }
          const active = this.activeSolve;
          this.activeSolve = null;
          active.cleanupAbort();
          active.reject(error);
        },
      );
    });
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;

    const pendingInit = this.pendingInit;
    this.pendingInit = null;
    if (pendingInit !== null) {
      pendingInit.reject(
        new OptimalSolverError(
          'WORKER_ERROR',
          'Optimal solver adapter has been disposed',
        ),
      );
    }

    const activeSolve = this.activeSolve;
    this.activeSolve = null;
    if (activeSolve !== null) {
      activeSolve.cleanupAbort();
      activeSolve.reject(
        createAbortError('Optimal solver adapter has been disposed'),
      );
    }

    this.teardownWorker();
  }

  private ensureWorker(): OptimalWorkerLike {
    if (this.worker !== null) {
      return this.worker;
    }

    const worker = this.createWorker();
    const onMessage = (event: { readonly data: OptimalWorkerResponse }): void => {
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
    this.initializedTier = null;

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

  private hardCancel(reason: string): void {
    const active = this.activeSolve;
    const pendingInit = this.pendingInit;

    this.activeSolve = null;
    this.pendingInit = null;

    this.teardownWorker();

    const abortErr = createAbortError(reason);

    if (pendingInit !== null) {
      pendingInit.reject(abortErr);
    }

    if (active !== null) {
      active.cleanupAbort();
      active.reject(abortErr);
    }
  }

  private handleWorkerMessage(message: OptimalWorkerResponse): void {
    switch (message.type) {
      case 'progress': {
        if (message.cachedInIndexedDb !== undefined) {
          this.tableCachedInIndexedDb = message.cachedInIndexedDb;
        }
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
        this.initializedTier = message.tier;
        this.tableCachedInIndexedDb = message.cachedInIndexedDb;
        pendingInit.resolve();
        return;
      }

      case 'result': {
        if (this.activeSolve?.requestId !== message.requestId) {
          return;
        }
        const active = this.activeSolve;
        this.activeSolve = null;
        this.tableCachedInIndexedDb = message.cachedInIndexedDb;
        active.cleanupAbort();
        active.resolve(message.result);
        return;
      }

      case 'error': {
        if (this.pendingInit?.requestId === message.requestId) {
          const pendingInit = this.pendingInit;
          this.pendingInit = null;
          this.teardownWorker();
          pendingInit.reject(
            new OptimalSolverError(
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
            new OptimalSolverError(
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
    this.teardownWorker();

    if (pendingInit !== null) {
      pendingInit.reject(new OptimalSolverError('WORKER_ERROR', message));
    }

    if (active !== null) {
      active.cleanupAbort();
      active.reject(new OptimalSolverError('WORKER_ERROR', message));
    }
  }
}

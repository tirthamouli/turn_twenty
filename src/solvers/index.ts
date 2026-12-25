import type {
  FaceletString,
  SolveProgress,
  SolveResult,
  SolverMode,
} from '../core';
import type { WorkerLike } from './kociemba/adapter';
import { KociembaSolverAdapter } from './kociemba/adapter';
import { createAbortError } from './kociemba/search';
import type { OptimalWorkerLike } from './optimal/adapter';
import { OptimalSolverAdapter } from './optimal/adapter';
import { checkOptimalCapabilities, OptimalSolverError } from './optimal/protocol';
import type {
  OptimalCapabilities,
  SolveOptions,
  SolverAdapter,
  SolverCapabilities,
  WasmTier,
} from './types';

export type {
  FaceletString,
  Move,
  SolvePhase,
  SolveProgress,
  SolveResult,
  SolverMode,
  SolveSubPhase,
  WasmTier,
  SolverErrorCode,
  SolveOptions,
  SolverAdapter,
  OptimalUnsupportedReason,
  OptimalCapabilities,
  SolverCapabilities,
  KociembaWorkerRequest,
  KociembaWorkerResponse,
  OptimalWorkerRequest,
  OptimalWorkerResponse,
} from './types';

export type { KociembaAdapterOptions, WorkerLike } from './kociemba/adapter';
export { KociembaSolverAdapter } from './kociemba/adapter';

export {
  createAbortError,
  isAbortError,
  KociembaSolverError,
} from './kociemba/search';

export type {
  OptimalAdapterOptions,
  OptimalWorkerLike,
} from './optimal/adapter';
export { OptimalSolverAdapter } from './optimal/adapter';

export type {
  Cube48OptModule,
  Cube48OptModuleFactory,
  Cube48OptModuleOptions,
  OptimalCapabilityEnv,
  ParsedCube48OptLine,
  PinnedCube48OptTableSpec,
  SelectWasmTierOptions,
} from './optimal/protocol';
export {
  checkOptimalCapabilities,
  CUBE48OPT_INIT_MODE_FULL,
  CUBE48OPT_INIT_MODE_LOAD,
  CUBE48OPT_INIT_MODE_STATUS,
  CUBE48OPT_PINNED_TABLES,
  getPinnedTableExpectedChecksum,
  getPinnedTableSpec,
  OPTIMAL_MOBILE_MAX_THREADS,
  OPTIMAL_WASM_TIERS,
  OptimalSolverError,
  parseCube48OptOutputLine,
  readDefaultIsMobile,
  selectDefaultOptimalThreadCount,
  selectDefaultWasmTier,
  selectOptimalThreadCount,
} from './optimal/protocol';

export type {
  TableCache,
  TableCacheMetadata,
  TableCacheOptions,
} from './optimal/tableCache';
export {
  createIndexedDbTableCache,
  makeTableCacheKey,
  TABLE_CACHE_CHUNK_BYTES,
  TABLE_CACHE_DB_NAME,
  TABLE_CACHE_DB_VERSION,
} from './optimal/tableCache';

export interface SolverOrchestratorOptions {
  readonly fastAdapter?: SolverAdapter;
  readonly optimalAdapter?: SolverAdapter;
  readonly createFastWorker?: () => WorkerLike;
  readonly createOptimalWorker?: () => OptimalWorkerLike;
  readonly capabilities?: OptimalCapabilities;
  readonly checkCapabilities?: () => OptimalCapabilities;
  readonly defaultWasmTier?: WasmTier;
  readonly optimalThreads?: number;
}

export interface OrchestratorSolveOptions {
  readonly signal?: AbortSignal;
  readonly onProgress?: (progress: SolveProgress) => void;
  readonly targetMaxMoves?: number;
  readonly maxTimeMs?: number;
  readonly wasmTier?: WasmTier;
}

interface ActiveOrchestratorSolve {
  readonly mode: SolverMode;
  readonly controller: AbortController;
}

export class SolverOrchestrator {
  private readonly options: SolverOrchestratorOptions;
  private fastAdapter: SolverAdapter | null;
  private optimalAdapter: SolverAdapter | null;
  private activeSolve: ActiveOrchestratorSolve | null = null;
  private disposed = false;

  constructor(options?: SolverOrchestratorOptions) {
    this.options = options ?? {};
    this.fastAdapter = options?.fastAdapter ?? null;
    this.optimalAdapter = options?.optimalAdapter ?? null;
  }

  getCapabilities(): SolverCapabilities {
    let optimal: OptimalCapabilities;
    if (this.options.checkCapabilities !== undefined) {
      optimal = this.options.checkCapabilities();
    } else if (this.options.capabilities !== undefined) {
      optimal = this.options.capabilities;
    } else if (this.optimalAdapter instanceof OptimalSolverAdapter) {
      optimal = this.optimalAdapter.getCapabilities();
    } else {
      optimal = checkOptimalCapabilities();
    }

    return {
      fast: { supported: true },
      optimal,
    };
  }

  isSolving(): boolean {
    return this.activeSolve !== null;
  }

  getActiveMode(): SolverMode | null {
    return this.activeSolve?.mode ?? null;
  }

  getOptimalTableCacheState(tier?: WasmTier): boolean | null {
    if (this.optimalAdapter instanceof OptimalSolverAdapter) {
      return this.optimalAdapter.getTableCacheState(tier);
    }
    return null;
  }

  isOptimalTableCached(): boolean {
    if (this.optimalAdapter instanceof OptimalSolverAdapter) {
      return this.optimalAdapter.isTableCachedInIndexedDb();
    }
    return false;
  }

  init(
    mode: SolverMode,
    onProgress?: (progress: SolveProgress) => void,
  ): Promise<void> {
    if (this.disposed) {
      return Promise.reject(
        new OptimalSolverError(
          'WORKER_ERROR',
          'Solver orchestrator has been disposed',
        ),
      );
    }

    if (mode === 'optimal') {
      const { optimal } = this.getCapabilities();
      if (!optimal.supported) {
        return Promise.reject(
          new OptimalSolverError(
            'OPTIMAL_UNSUPPORTED',
            `Optimal WASM solver is unavailable: ${optimal.reason ?? 'UNSUPPORTED_ENVIRONMENT'}`,
            optimal.reason !== undefined
              ? { unsupportedReason: optimal.reason }
              : undefined,
          ),
        );
      }
      return this.getOptimalAdapter().init(onProgress);
    }

    return this.getFastAdapter().init(onProgress);
  }

  async solve(
    mode: SolverMode,
    facelets: FaceletString,
    options?: OrchestratorSolveOptions,
  ): Promise<SolveResult> {
    if (this.disposed) {
      throw new OptimalSolverError(
        'WORKER_ERROR',
        'Solver orchestrator has been disposed',
      );
    }

    if (options?.signal?.aborted === true) {
      throw createAbortError();
    }

    if (mode === 'optimal') {
      const { optimal } = this.getCapabilities();
      if (!optimal.supported) {
        throw new OptimalSolverError(
          'OPTIMAL_UNSUPPORTED',
          `Optimal WASM solver is unavailable: ${optimal.reason ?? 'UNSUPPORTED_ENVIRONMENT'}`,
          optimal.reason !== undefined
            ? { unsupportedReason: optimal.reason }
            : undefined,
        );
      }
    }

    // Single-flight: cancel any prior active solve before dispatching the new one.
    this.cancelActiveSolve();

    const controller = new AbortController();
    const entry: ActiveOrchestratorSolve = { mode, controller };
    this.activeSolve = entry;

    const externalSignal = options?.signal;
    const onExternalAbort = (): void => {
      if (this.activeSolve === entry) {
        this.activeSolve = null;
      }
      controller.abort();
    };

    if (externalSignal !== undefined) {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }

    const solveOptions: SolveOptions = {
      signal: controller.signal,
      ...(options?.onProgress !== undefined
        ? { onProgress: options.onProgress }
        : {}),
      ...(options?.targetMaxMoves !== undefined
        ? { targetMaxMoves: options.targetMaxMoves }
        : {}),
      ...(options?.maxTimeMs !== undefined
        ? { maxTimeMs: options.maxTimeMs }
        : {}),
      ...(options?.wasmTier !== undefined ? { wasmTier: options.wasmTier } : {}),
    };

    const adapter =
      mode === 'optimal' ? this.getOptimalAdapter() : this.getFastAdapter();

    try {
      return await adapter.solve(facelets, solveOptions);
    } finally {
      if (externalSignal !== undefined) {
        externalSignal.removeEventListener('abort', onExternalAbort);
      }
      if (this.activeSolve === entry) {
        this.activeSolve = null;
      }
    }
  }

  cancelActiveSolve(): void {
    const active = this.activeSolve;
    if (active === null) {
      return;
    }
    this.activeSolve = null;
    active.controller.abort();
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.cancelActiveSolve();
    this.fastAdapter?.dispose();
    this.optimalAdapter?.dispose();
  }

  private getFastAdapter(): SolverAdapter {
    if (this.fastAdapter === null) {
      this.fastAdapter = new KociembaSolverAdapter(
        this.options.createFastWorker !== undefined
          ? { createWorker: this.options.createFastWorker }
          : undefined,
      );
    }
    return this.fastAdapter;
  }

  private getOptimalAdapter(): SolverAdapter {
    if (this.optimalAdapter === null) {
      this.optimalAdapter = new OptimalSolverAdapter({
        ...(this.options.createOptimalWorker !== undefined
          ? { createWorker: this.options.createOptimalWorker }
          : {}),
        ...(this.options.capabilities !== undefined
          ? { capabilities: this.options.capabilities }
          : {}),
        ...(this.options.checkCapabilities !== undefined
          ? { checkCapabilities: this.options.checkCapabilities }
          : {}),
        ...(this.options.defaultWasmTier !== undefined
          ? { defaultTier: this.options.defaultWasmTier }
          : {}),
        ...(this.options.optimalThreads !== undefined
          ? { threads: this.options.optimalThreads }
          : {}),
      });
    }
    return this.optimalAdapter;
  }
}

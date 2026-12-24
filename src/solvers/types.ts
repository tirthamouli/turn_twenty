import type { FaceletString, SolveProgress, SolveResult, SolverMode } from '../core';

export type {
  FaceletString,
  Move,
  SolvePhase,
  SolveProgress,
  SolveResult,
  SolverMode,
  SolveSubPhase,
} from '../core';

export type WasmTier = 'cube48opt1' | 'cube48opt3';

export type SolverErrorCode =
  | 'INVALID_FACELETS'
  | 'OPTIMAL_UNSUPPORTED'
  | 'WORKER_ERROR'
  | 'SEARCH_FAILED'
  | 'TIMEOUT';

export interface SolveOptions {
  readonly signal: AbortSignal;
  readonly onProgress?: (progress: SolveProgress) => void;
  readonly targetMaxMoves?: number;
  readonly maxTimeMs?: number;
  readonly wasmTier?: WasmTier;
}

export interface SolverAdapter {
  readonly mode: SolverMode;
  init(onProgress?: (progress: SolveProgress) => void): Promise<void>;
  solve(facelets: FaceletString, options: SolveOptions): Promise<SolveResult>;
  dispose(): void;
}

export type OptimalUnsupportedReason =
  | 'CROSS_ORIGIN_ISOLATION_REQUIRED'
  | 'WEBASSEMBLY_UNAVAILABLE'
  | 'WORKER_UNAVAILABLE';

export interface OptimalCapabilities {
  readonly supported: boolean;
  readonly reason?: OptimalUnsupportedReason;
  readonly crossOriginIsolated: boolean;
  readonly sharedArrayBufferAvailable: boolean;
  readonly defaultTier: WasmTier;
  readonly hardwareConcurrency: number;
  readonly deviceMemoryGb?: number;
}

export interface SolverCapabilities {
  readonly fast: {
    readonly supported: true;
  };
  readonly optimal: OptimalCapabilities;
}

export type KociembaWorkerRequest =
  | {
      readonly type: 'init';
      readonly requestId: number;
    }
  | {
      readonly type: 'solve';
      readonly requestId: number;
      readonly facelets: FaceletString;
      readonly targetMaxMoves?: number;
      readonly maxTimeMs?: number;
    }
  | {
      readonly type: 'cancel';
      readonly requestId: number;
    };

export type KociembaWorkerResponse =
  | {
      readonly type: 'ready';
      readonly requestId: number;
      readonly initTimeMs: number;
    }
  | {
      readonly type: 'progress';
      readonly requestId: number;
      readonly progress: SolveProgress;
    }
  | {
      readonly type: 'result';
      readonly requestId: number;
      readonly result: SolveResult;
    }
  | {
      readonly type: 'cancelled';
      readonly requestId: number;
    }
  | {
      readonly type: 'error';
      readonly requestId: number;
      readonly message: string;
      readonly code?: SolverErrorCode;
    };

export type OptimalWorkerRequest =
  | {
      readonly type: 'init';
      readonly requestId: number;
      readonly tier: WasmTier;
      readonly threads?: number;
    }
  | {
      readonly type: 'solve';
      readonly requestId: number;
      readonly facelets: FaceletString;
      readonly tier: WasmTier;
      readonly threads?: number;
    };

export type OptimalWorkerResponse =
  | {
      readonly type: 'ready';
      readonly requestId: number;
      readonly tier: WasmTier;
      readonly cachedInIndexedDb: boolean;
      readonly initTimeMs: number;
    }
  | {
      readonly type: 'progress';
      readonly requestId: number;
      readonly progress: SolveProgress;
      readonly cachedInIndexedDb?: boolean;
    }
  | {
      readonly type: 'result';
      readonly requestId: number;
      readonly result: SolveResult;
      readonly tier: WasmTier;
      readonly cachedInIndexedDb: boolean;
    }
  | {
      readonly type: 'error';
      readonly requestId: number;
      readonly message: string;
      readonly code?: SolverErrorCode;
    };

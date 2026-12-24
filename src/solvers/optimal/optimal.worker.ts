import type { FaceletString, Move } from '../../core';
import {
  applyMoves,
  formatMoves,
  fromFacelets,
  invertMoves,
  isSolved,
  SOLVED_FACELETS,
  validateFacelets,
} from '../../core';
import { solveKociemba } from '../kociemba/search';
import type {
  OptimalWorkerRequest,
  OptimalWorkerResponse,
  WasmTier,
} from '../types';
import type { Cube48OptModule, Cube48OptModuleFactory } from './protocol';
import {
  CUBE48OPT_INIT_MODE_FULL,
  getPinnedTableExpectedChecksum,
  OPTIMAL_MIN_THREADS,
  OptimalSolverError,
  parseCube48OptOutputLine,
  selectOptimalThreadCount,
} from './protocol';
import type { TableCache } from './tableCache';
import { createIndexedDbTableCache } from './tableCache';

const DEFAULT_VERBOSITY = 2;

export interface OptimalWorkerScope {
  addEventListener(
    type: 'message',
    listener: (event: { readonly data: OptimalWorkerRequest }) => void,
  ): void;
  removeEventListener(
    type: 'message',
    listener: (event: { readonly data: OptimalWorkerRequest }) => void,
  ): void;
  postMessage(message: OptimalWorkerResponse): void;
}

export interface OptimalWorkerDependencies {
  readonly loadModuleFactory?: (tier: WasmTier) => Promise<Cube48OptModuleFactory>;
  readonly tableCache?: TableCache;
  readonly getOrigin?: () => string;
  readonly solveFastForBridge?: (facelets: FaceletString) => readonly Move[];
  readonly now?: () => number;
  readonly hardwareConcurrency?: number;
  readonly verbosity?: number;
}

function normalizeBasePath(basePath: string): string {
  const trimmed = basePath.trim();
  if (trimmed.length === 0 || trimmed === '/') {
    return '/';
  }
  const withLeadingSlash = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  return withLeadingSlash.endsWith('/') ? withLeadingSlash : `${withLeadingSlash}/`;
}

function getDefaultBasePath(): string {
  return normalizeBasePath(import.meta.env.BASE_URL);
}

export function resolveOptimalModuleUrl(
  tier: WasmTier,
  origin: string,
  basePath: string = getDefaultBasePath(),
): string {
  const normalizedBase = normalizeBasePath(basePath);
  return new URL(`${normalizedBase}wasm/cubeopt/${tier}.mjs`, origin).href;
}

export function createOptimalLocateFile(
  origin: string,
  basePath: string = getDefaultBasePath(),
): (file: string) => string {
  const normalizedBase = normalizeBasePath(basePath);
  const baseUrl = new URL(`${normalizedBase}wasm/cubeopt/`, origin).href;
  return (file: string): string => new URL(file, baseUrl).href;
}

function getDefaultOrigin(): string {
  if (
    typeof self !== 'undefined' &&
    typeof self.location === 'object' &&
    typeof self.location.origin === 'string' &&
    self.location.origin.length > 0
  ) {
    return self.location.origin;
  }
  return 'http://localhost';
}

function getDefaultHardwareConcurrency(): number {
  if (
    typeof navigator !== 'undefined' &&
    typeof navigator.hardwareConcurrency === 'number' &&
    Number.isFinite(navigator.hardwareConcurrency) &&
    navigator.hardwareConcurrency >= 1
  ) {
    return Math.floor(navigator.hardwareConcurrency);
  }
  return 1;
}

function isModuleFactory(value: unknown): value is Cube48OptModuleFactory {
  return typeof value === 'function';
}

async function defaultLoadModuleFactory(
  tier: WasmTier,
  origin: string,
): Promise<Cube48OptModuleFactory> {
  const moduleUrl = resolveOptimalModuleUrl(tier, origin);
  const loaded: unknown = await import(/* @vite-ignore */ moduleUrl);
  if (
    typeof loaded === 'object' &&
    loaded !== null &&
    'default' in loaded &&
    isModuleFactory(loaded.default)
  ) {
    return loaded.default;
  }
  throw new OptimalSolverError(
    'WORKER_ERROR',
    `cubeopt WASM module "${tier}" did not export a default factory function`,
  );
}

export function createOptimalWorkerHandler(
  postMessage: (message: OptimalWorkerResponse) => void,
  deps?: OptimalWorkerDependencies,
): (request: OptimalWorkerRequest) => Promise<void> {
  const getOrigin = deps?.getOrigin ?? getDefaultOrigin;
  const loadModuleFactory =
    deps?.loadModuleFactory ??
    ((tier: WasmTier) => defaultLoadModuleFactory(tier, getOrigin()));
  const tableCache = deps?.tableCache ?? createIndexedDbTableCache();
  const solveFastForBridge =
    deps?.solveFastForBridge ??
    ((facelets: FaceletString) => solveKociemba(facelets).moves);
  const now = deps?.now ?? (() => performance.now());
  const rawHardwareConcurrency =
    deps?.hardwareConcurrency ?? getDefaultHardwareConcurrency();
  const defaultHardwareConcurrency =
    Number.isFinite(rawHardwareConcurrency) &&
    rawHardwareConcurrency >= OPTIMAL_MIN_THREADS
      ? Math.floor(rawHardwareConcurrency)
      : OPTIMAL_MIN_THREADS;
  const verbosity = deps?.verbosity ?? DEFAULT_VERBOSITY;

  let activeTier: WasmTier | null = null;
  let activeModule: Cube48OptModule | null = null;
  let activeCachedInIndexedDb = false;
  let currentPrintHandler: ((line: string) => void) | null = null;

  interface InitHealthResult {
    readonly healthy: boolean;
    readonly initCode: number;
    readonly checksumMismatch: boolean;
    readonly checksum?: string;
    readonly avg?: number;
  }

  function instantiateModule(
    factory: Cube48OptModuleFactory,
    origin: string,
  ): Promise<Cube48OptModule> {
    return factory({
      locateFile: createOptimalLocateFile(origin),
      print: (line: string) => {
        currentPrintHandler?.(line);
      },
      printErr: (line: string) => {
        currentPrintHandler?.(line);
      },
    });
  }

  function runAndVerifyModuleInit(
    mod: Cube48OptModule,
    threads: number,
    expectedChecksum: string | undefined,
  ): InitHealthResult {
    const status: {
      checksumMismatch: boolean;
      checksum?: string;
      avg?: number;
    } = {
      checksumMismatch: false,
    };

    currentPrintHandler = (line: string) => {
      const parsed = parseCube48OptOutputLine(line);
      if (parsed.kind !== 'table-status') {
        return;
      }
      if (parsed.checksumOk === false) {
        status.checksumMismatch = true;
      }
      if (parsed.checksum !== undefined) {
        status.checksum = parsed.checksum;
      }
      if (parsed.avg !== undefined) {
        status.avg = parsed.avg;
      }
    };

    let initCode: number;
    try {
      initCode = mod.init(CUBE48OPT_INIT_MODE_FULL, threads);
    } finally {
      currentPrintHandler = null;
    }

    const avgValid =
      status.avg !== undefined &&
      Number.isFinite(status.avg) &&
      status.avg > 0;
    const pinnedChecksumValid =
      expectedChecksum === undefined ||
      (status.checksum !== undefined &&
        status.checksum.toLowerCase() === expectedChecksum.toLowerCase());
    const healthy =
      initCode === 0 &&
      !status.checksumMismatch &&
      avgValid &&
      pinnedChecksumValid;

    return {
      healthy,
      initCode,
      checksumMismatch: status.checksumMismatch,
      ...(status.checksum !== undefined ? { checksum: status.checksum } : {}),
      ...(status.avg !== undefined ? { avg: status.avg } : {}),
    };
  }

  function formatUnhealthyInitDetail(
    result: InitHealthResult,
    expectedChecksum: string | undefined,
  ): string {
    const issues: string[] = [];
    if (result.initCode !== 0) {
      issues.push(`initCode=${String(result.initCode)}`);
    }
    if (result.checksumMismatch) {
      issues.push('checksum mismatch');
    }
    if (
      result.avg === undefined ||
      !Number.isFinite(result.avg) ||
      result.avg <= 0
    ) {
      issues.push(`invalid Avg=${String(result.avg)}`);
    }
    if (
      expectedChecksum !== undefined &&
      (result.checksum === undefined ||
        result.checksum.toLowerCase() !== expectedChecksum.toLowerCase())
    ) {
      issues.push(
        `checksum=${String(result.checksum)} (expected ${expectedChecksum})`,
      );
    }
    return issues.join(', ') || 'unhealthy table state';
  }

  async function ensureInitialized(
    requestId: number,
    tier: WasmTier,
    requestedThreads?: number,
  ): Promise<{
    readonly mod: Cube48OptModule;
    readonly threads: number;
    readonly cachedInIndexedDb: boolean;
  }> {
    const threads = selectOptimalThreadCount(
      requestedThreads ?? defaultHardwareConcurrency,
      defaultHardwareConcurrency,
    );

    if (activeTier === tier && activeModule !== null) {
      return {
        mod: activeModule,
        threads,
        cachedInIndexedDb: activeCachedInIndexedDb,
      };
    }

    postMessage({
      type: 'progress',
      requestId,
      progress: {
        phase: 'initializing',
        currentDepth: 0,
        nodesExplored: 0,
        elapsedMs: 0,
      },
      cachedInIndexedDb: false,
    });

    const factory = await loadModuleFactory(tier);
    const origin = getOrigin();
    const mod = await instantiateModule(factory, origin);

    const tableName = mod.get_table_name();
    const tableSize = Number(mod.get_table_size());
    if (!Number.isSafeInteger(tableSize) || tableSize < 0) {
      throw new OptimalSolverError(
        'WORKER_ERROR',
        `cubeopt WASM reported invalid table size ${String(tableSize)} for tier "${tier}"`,
      );
    }
    const expectedChecksum = getPinnedTableExpectedChecksum(tableName, tableSize);

    // Probe cache presence BEFORE calling mod._get_mem_ptr() so cold starts never
    // allocate an external zeroed buffer that poisons cube48opt init().
    const hasCached = await tableCache.has(tableName, tableSize);

    let finalModule: Cube48OptModule;
    let cachedInIndexedDb: boolean;

    if (!hasCached) {
      const coldInit = runAndVerifyModuleInit(mod, threads, expectedChecksum);
      if (!coldInit.healthy) {
        throw new OptimalSolverError(
          'WORKER_ERROR',
          `cubeopt WASM cold-start init failed for tier "${tier}": ${formatUnhealthyInitDetail(coldInit, expectedChecksum)}`,
        );
      }

      const persistPtr = mod._get_mem_ptr();
      // Always re-read mod.HEAPU8 after _get_mem_ptr() because linear memory can grow.
      cachedInIndexedDb = await tableCache.persistFrom(
        tableName,
        mod.HEAPU8,
        persistPtr,
        tableSize,
      );
      finalModule = mod;
    } else {
      const memPtr = mod._get_mem_ptr();
      // Always re-read mod.HEAPU8 after _get_mem_ptr() because linear memory can grow.
      const restored = await tableCache.restoreInto(
        tableName,
        tableSize,
        mod.HEAPU8,
        memPtr,
      );

      let warmHealthy = false;
      if (restored) {
        const warmInit = runAndVerifyModuleInit(mod, threads, expectedChecksum);
        warmHealthy = warmInit.healthy;
      }

      if (warmHealthy) {
        finalModule = mod;
        cachedInIndexedDb = true;
      } else {
        await tableCache.delete(tableName, tableSize);
        const freshMod = await instantiateModule(factory, origin);
        const freshInit = runAndVerifyModuleInit(
          freshMod,
          threads,
          expectedChecksum,
        );
        if (!freshInit.healthy) {
          throw new OptimalSolverError(
            'WORKER_ERROR',
            `cubeopt WASM recovery init failed for tier "${tier}": ${formatUnhealthyInitDetail(freshInit, expectedChecksum)}`,
          );
        }

        const persistPtr = freshMod._get_mem_ptr();
        // Always re-read freshMod.HEAPU8 after _get_mem_ptr() because linear memory can grow.
        cachedInIndexedDb = await tableCache.persistFrom(
          tableName,
          freshMod.HEAPU8,
          persistPtr,
          tableSize,
        );
        finalModule = freshMod;
      }
    }

    activeTier = tier;
    activeModule = finalModule;
    activeCachedInIndexedDb = cachedInIndexedDb;

    return { mod: finalModule, threads, cachedInIndexedDb };
  }

  return async (request: OptimalWorkerRequest): Promise<void> => {
    if (request.type === 'init') {
      const initStart = now();
      try {
        const { cachedInIndexedDb } = await ensureInitialized(
          request.requestId,
          request.tier,
          request.threads,
        );
        postMessage({
          type: 'ready',
          requestId: request.requestId,
          tier: request.tier,
          cachedInIndexedDb,
          initTimeMs: Math.max(0, now() - initStart),
        });
      } catch (error: unknown) {
        if (error instanceof OptimalSolverError) {
          postMessage({
            type: 'error',
            requestId: request.requestId,
            code: error.code,
            message: error.message,
          });
        } else {
          postMessage({
            type: 'error',
            requestId: request.requestId,
            code: 'WORKER_ERROR',
            message: error instanceof Error ? error.message : String(error),
          });
        }
      }
      return;
    }

    const validation = validateFacelets(request.facelets);
    if (!validation.valid) {
      postMessage({
        type: 'error',
        requestId: request.requestId,
        code: 'INVALID_FACELETS',
        message: validation.error ?? 'Invalid facelets',
      });
      return;
    }

    if (request.facelets === SOLVED_FACELETS) {
      const cachedInIndexedDb =
        activeTier === request.tier ? activeCachedInIndexedDb : false;
      postMessage({
        type: 'progress',
        requestId: request.requestId,
        progress: {
          phase: 'done',
          currentDepth: 0,
          nodesExplored: 0,
          bestMoveCount: 0,
          elapsedMs: 0,
        },
        cachedInIndexedDb,
      });
      postMessage({
        type: 'result',
        requestId: request.requestId,
        tier: request.tier,
        cachedInIndexedDb,
        result: {
          mode: 'optimal',
          moves: [],
          moveCount: 0,
          solveTimeMs: 0,
          isProvablyOptimal: true,
        },
      });
      return;
    }

    try {
      const { mod, threads, cachedInIndexedDb } = await ensureInitialized(
        request.requestId,
        request.tier,
        request.threads,
      );

      const solveStart = now();
      const fastMoves = solveFastForBridge(request.facelets);
      const canonicalScramble = formatMoves(invertMoves(fastMoves));

      const solveState: {
        solution: readonly Move[] | null;
        latestNodes: number;
      } = {
        solution: null,
        latestNodes: 0,
      };

      currentPrintHandler = (line: string) => {
        const parsed = parseCube48OptOutputLine(line);
        if (parsed.kind === 'searching') {
          if (parsed.nodesExplored !== undefined) {
            solveState.latestNodes = parsed.nodesExplored;
          }
          postMessage({
            type: 'progress',
            requestId: request.requestId,
            progress: {
              phase: 'searching',
              currentDepth: parsed.depth,
              nodesExplored: solveState.latestNodes,
              elapsedMs: parsed.elapsedMs ?? Math.max(0, now() - solveStart),
            },
            cachedInIndexedDb,
          });
          return;
        }
        if (parsed.kind === 'solution') {
          solveState.solution = parsed.moves;
          return;
        }
        if (parsed.kind === 'finished' && parsed.nodesExplored !== undefined) {
          solveState.latestNodes = parsed.nodesExplored;
        }
      };

      try {
        // maxSolutions MUST be >= 1 (0 causes divide-by-zero in cubeopt-wasm).
        mod.solve_scramble(canonicalScramble, threads, 1, verbosity);
      } finally {
        currentPrintHandler = null;
      }

      if (solveState.solution === null) {
        postMessage({
          type: 'error',
          requestId: request.requestId,
          code: 'SEARCH_FAILED',
          message: 'Optimal solver did not emit a solution',
        });
        return;
      }

      const optMoves: readonly Move[] = solveState.solution;
      const verified = isSolved(applyMoves(fromFacelets(request.facelets), optMoves));
      if (!verified) {
        postMessage({
          type: 'error',
          requestId: request.requestId,
          code: 'SEARCH_FAILED',
          message: 'Optimal solver output failed Core cube verification',
        });
        return;
      }

      const solveTimeMs = Math.max(0, now() - solveStart);
      postMessage({
        type: 'progress',
        requestId: request.requestId,
        progress: {
          phase: 'done',
          currentDepth: optMoves.length,
          nodesExplored: solveState.latestNodes,
          bestMoveCount: optMoves.length,
          elapsedMs: solveTimeMs,
        },
        cachedInIndexedDb,
      });
      postMessage({
        type: 'result',
        requestId: request.requestId,
        tier: request.tier,
        cachedInIndexedDb,
        result: {
          mode: 'optimal',
          moves: optMoves,
          moveCount: optMoves.length,
          solveTimeMs,
          isProvablyOptimal: true,
        },
      });
    } catch (error: unknown) {
      if (error instanceof OptimalSolverError) {
        postMessage({
          type: 'error',
          requestId: request.requestId,
          code: error.code,
          message: error.message,
        });
      } else {
        postMessage({
          type: 'error',
          requestId: request.requestId,
          code: 'WORKER_ERROR',
          message: error instanceof Error ? error.message : String(error),
        });
      }
    }
  };
}

export function attachOptimalWorker(
  scope: OptimalWorkerScope,
  deps?: OptimalWorkerDependencies,
): () => void {
  const handler = createOptimalWorkerHandler((message) => {
    scope.postMessage(message);
  }, deps);

  const onMessage = (event: { readonly data: OptimalWorkerRequest }): void => {
    void handler(event.data);
  };

  scope.addEventListener('message', onMessage);
  return () => {
    scope.removeEventListener('message', onMessage);
  };
}

const candidateScope = globalThis as Partial<OptimalWorkerScope>;
if (
  typeof self !== 'undefined' &&
  typeof candidateScope.addEventListener === 'function' &&
  typeof candidateScope.postMessage === 'function'
) {
  attachOptimalWorker(globalThis);
}

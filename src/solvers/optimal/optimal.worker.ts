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
import type {
  Cube48OptModule,
  Cube48OptModuleFactory,
  PinnedCube48OptTableSpec,
} from './protocol';
import {
  CUBE48OPT_INIT_MODE_FULL,
  CUBE48OPT_INIT_MODE_LOAD,
  CUBE48OPT_INIT_MODE_STATUS,
  CUBE48OPT_PINNED_TABLES,
  getPinnedTableExpectedChecksum,
  OPTIMAL_MIN_THREADS,
  OptimalSolverError,
  parseCube48OptOutputLine,
  readDefaultIsMobile,
  selectDefaultOptimalThreadCount,
  selectOptimalThreadCount,
} from './protocol';
import type { TableCache } from './tableCache';
import { createIndexedDbTableCache } from './tableCache';

const DEFAULT_VERBOSITY = 2;
const TABLE_SANITY_MAX_SAMPLES = 1024;
const ACTIVE_SEARCHING_DEPTH_RE = /^searching depth (\d+)\.\.\.$/;

function hasNonZeroTableBytes(
  heap: Uint8Array,
  byteOffset: number,
  byteLength: number,
): boolean {
  if (
    !Number.isSafeInteger(byteOffset) ||
    !Number.isSafeInteger(byteLength) ||
    byteOffset < 0 ||
    byteLength < 0 ||
    byteOffset + byteLength > heap.byteLength
  ) {
    return false;
  }
  if (byteLength === 0) {
    return true;
  }
  if (byteLength <= TABLE_SANITY_MAX_SAMPLES) {
    for (let i = 0; i < byteLength; i += 1) {
      const byte = heap[byteOffset + i];
      if (byte !== undefined && byte !== 0) {
        return true;
      }
    }
    return false;
  }
  const firstByte = heap[byteOffset];
  const lastByte = heap[byteOffset + byteLength - 1];
  if (
    (firstByte !== undefined && firstByte !== 0) ||
    (lastByte !== undefined && lastByte !== 0)
  ) {
    return true;
  }
  const span = byteLength - 1;
  for (let sample = 1; sample < TABLE_SANITY_MAX_SAMPLES - 1; sample += 1) {
    const idx =
      byteOffset + Math.floor((sample * span) / (TABLE_SANITY_MAX_SAMPLES - 1));
    const byte = heap[idx];
    if (byte !== undefined && byte !== 0) {
      return true;
    }
  }
  return false;
}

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
  readonly isMobile?: boolean;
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
  const isMobile = deps?.isMobile ?? readDefaultIsMobile();
  const verbosity = deps?.verbosity ?? DEFAULT_VERBOSITY;

  let activeTier: WasmTier | null = null;
  let activeModule: Cube48OptModule | null = null;
  let activeCachedInIndexedDb = false;
  let currentPrintHandler: ((line: string) => void) | null = null;
  let currentActiveDepthHandler: ((depth: number) => void) | null = null;
  const clearModuleStdout = new WeakMap<Cube48OptModule, () => void>();

  interface InitHealthResult {
    readonly healthy: boolean;
    readonly initCode: number;
    readonly checksumMismatch: boolean;
    readonly usesUnchecksummedHashTableColdStart: boolean;
    readonly hashTableInit: boolean;
    readonly progressObserved: boolean;
    readonly statusCheckCode?: number;
    readonly checksum?: string;
    readonly avg?: number;
  }

  async function instantiateModule(
    factory: Cube48OptModuleFactory,
    origin: string,
  ): Promise<Cube48OptModule> {
    const stdoutBytes: number[] = [];
    const stdoutDecoder = new TextDecoder('utf-8');
    const clearStdout = (): void => {
      stdoutBytes.length = 0;
    };

    const mod = await factory({
      locateFile: createOptimalLocateFile(origin),
      print: (line: string) => {
        currentPrintHandler?.(line);
      },
      printErr: (line: string) => {
        currentPrintHandler?.(line);
      },
      stdout: (ch: number | null) => {
        if (ch === null || ch === 10) {
          if (stdoutBytes.length > 0) {
            const line = stdoutDecoder.decode(new Uint8Array(stdoutBytes));
            stdoutBytes.length = 0;
            currentPrintHandler?.(line);
          } else {
            stdoutBytes.length = 0;
          }
          return;
        }
        if (ch === 13) {
          if (stdoutBytes.length > 0) {
            const line = stdoutDecoder.decode(new Uint8Array(stdoutBytes));
            stdoutBytes.length = 0;
            currentPrintHandler?.(line);
          }
          return;
        }
        if (ch !== 0) {
          stdoutBytes.push(ch & 0xff);
          const len = stdoutBytes.length;
          if (
            len >= 3 &&
            stdoutBytes[len - 3] === 46 &&
            stdoutBytes[len - 2] === 46 &&
            stdoutBytes[len - 1] === 46
          ) {
            const partial = stdoutDecoder.decode(new Uint8Array(stdoutBytes));
            const match = ACTIVE_SEARCHING_DEPTH_RE.exec(partial);
            const depthStr = match?.[1];
            if (depthStr !== undefined) {
              const depth = Number.parseInt(depthStr, 10);
              if (Number.isFinite(depth)) {
                currentActiveDepthHandler?.(depth);
              }
            }
          }
        }
      },
    });
    clearModuleStdout.set(mod, clearStdout);
    return mod;
  }

  function runAndVerifyModuleInit(
    mod: Cube48OptModule,
    initMode: number,
    threads: number,
    tierSpec: PinnedCube48OptTableSpec,
    expectedChecksum: string | undefined,
    onTableProgress?: (percent: number, nodesExplored: number) => void,
  ): InitHealthResult {
    const status: {
      checksumMismatch: boolean;
      hashTableInit: boolean;
      progressObserved: boolean;
      lastEmittedPercent: number | undefined;
      nodesExplored: number;
      checksum?: string;
      avg?: number;
    } = {
      checksumMismatch: false,
      hashTableInit: false,
      progressObserved: false,
      lastEmittedPercent: undefined,
      nodesExplored: 0,
    };

    currentPrintHandler = (line: string) => {
      const parsed = parseCube48OptOutputLine(line);
      if (parsed.kind === 'table-progress') {
        status.hashTableInit = true;
        if (parsed.nodesExplored !== undefined) {
          status.nodesExplored = parsed.nodesExplored;
        }
        if (parsed.percent !== undefined) {
          status.progressObserved = true;
          if (parsed.percent !== status.lastEmittedPercent) {
            status.lastEmittedPercent = parsed.percent;
            onTableProgress?.(parsed.percent, status.nodesExplored);
          }
        }
        return;
      }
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
      initCode = mod.init(initMode, threads);
    } finally {
      currentPrintHandler = null;
      currentActiveDepthHandler = null;
      clearModuleStdout.get(mod)?.();
    }

    const isWarmLoad = initMode === CUBE48OPT_INIT_MODE_LOAD;
    const hasTableStatus =
      status.avg !== undefined || status.checksum !== undefined;
    const requiresChecksumOutput =
      isWarmLoad || tierSpec.emitsColdStartChecksum;
    const usesUnchecksummedHashTableColdStart =
      !requiresChecksumOutput && !hasTableStatus;

    let statusCheckCode: number | undefined;
    let healthy: boolean;
    if (usesUnchecksummedHashTableColdStart) {
      if (
        initCode === 0 &&
        !status.checksumMismatch &&
        status.hashTableInit &&
        status.progressObserved
      ) {
        statusCheckCode = mod.init(CUBE48OPT_INIT_MODE_STATUS, 1);
      }
      healthy =
        initCode === 0 &&
        !status.checksumMismatch &&
        status.hashTableInit &&
        status.progressObserved &&
        statusCheckCode === 0;
    } else {
      const avgValid =
        status.avg !== undefined &&
        Number.isFinite(status.avg) &&
        status.avg > 0;
      const pinnedChecksumValid =
        expectedChecksum === undefined ||
        (status.checksum !== undefined &&
          status.checksum.toLowerCase() === expectedChecksum.toLowerCase());
      healthy =
        initCode === 0 &&
        !status.checksumMismatch &&
        avgValid &&
        pinnedChecksumValid;
    }

    return {
      healthy,
      initCode,
      checksumMismatch: status.checksumMismatch,
      usesUnchecksummedHashTableColdStart,
      hashTableInit: status.hashTableInit,
      progressObserved: status.progressObserved,
      ...(statusCheckCode !== undefined ? { statusCheckCode } : {}),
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
    if (result.usesUnchecksummedHashTableColdStart) {
      if (!result.hashTableInit) {
        issues.push('missing hash-table init output');
      } else if (!result.progressObserved) {
        issues.push('missing hash-table progress output');
      }
      if (
        result.statusCheckCode !== undefined &&
        result.statusCheckCode !== 0
      ) {
        issues.push(`statusCheck=${String(result.statusCheckCode)}`);
      }
    } else {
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
    const threads =
      requestedThreads !== undefined
        ? selectOptimalThreadCount(requestedThreads, defaultHardwareConcurrency)
        : selectDefaultOptimalThreadCount(defaultHardwareConcurrency, isMobile);

    if (activeTier === tier && activeModule !== null) {
      return {
        mod: activeModule,
        threads,
        cachedInIndexedDb: activeCachedInIndexedDb,
      };
    }

    const initStart = now();
    const emitTableProgress = (percent: number, nodesExplored: number): void => {
      postMessage({
        type: 'progress',
        requestId,
        progress: {
          phase: 'initializing',
          currentDepth: 0,
          nodesExplored,
          elapsedMs: Math.max(0, now() - initStart),
          message: `Building table ${String(percent)}%`,
        },
        cachedInIndexedDb: false,
      });
    };

    postMessage({
      type: 'progress',
      requestId,
      progress: {
        phase: 'initializing',
        currentDepth: 0,
        nodesExplored: 0,
        elapsedMs: 0,
      },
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
    const tierSpec = CUBE48OPT_PINNED_TABLES[tier];
    const expectedChecksum = getPinnedTableExpectedChecksum(tableName, tableSize);

    // Probe cache presence BEFORE calling mod._get_mem_ptr() so cold starts never
    // allocate an external zeroed buffer that poisons cube48opt init().
    const hasCached = await tableCache.has(tableName, tableSize);

    let finalModule: Cube48OptModule;
    let cachedInIndexedDb: boolean;

    if (!hasCached) {
      const coldInit = runAndVerifyModuleInit(
        mod,
        CUBE48OPT_INIT_MODE_FULL,
        threads,
        tierSpec,
        expectedChecksum,
        emitTableProgress,
      );
      if (!coldInit.healthy) {
        throw new OptimalSolverError(
          'WORKER_ERROR',
          `cubeopt WASM cold-start init failed for tier "${tier}": ${formatUnhealthyInitDetail(coldInit, expectedChecksum)}`,
        );
      }

      const persistPtr = mod._get_mem_ptr();
      // Always re-read mod.HEAPU8 after _get_mem_ptr() because linear memory can grow.
      if (
        coldInit.usesUnchecksummedHashTableColdStart &&
        !hasNonZeroTableBytes(mod.HEAPU8, persistPtr, tableSize)
      ) {
        throw new OptimalSolverError(
          'WORKER_ERROR',
          `cubeopt WASM cold-start init failed for tier "${tier}": empty or out-of-bounds table buffer`,
        );
      }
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
        const warmInit = runAndVerifyModuleInit(
          mod,
          CUBE48OPT_INIT_MODE_LOAD,
          threads,
          tierSpec,
          expectedChecksum,
        );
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
          CUBE48OPT_INIT_MODE_FULL,
          threads,
          tierSpec,
          expectedChecksum,
          emitTableProgress,
        );
        if (!freshInit.healthy) {
          throw new OptimalSolverError(
            'WORKER_ERROR',
            `cubeopt WASM recovery init failed for tier "${tier}": ${formatUnhealthyInitDetail(freshInit, expectedChecksum)}`,
          );
        }

        const persistPtr = freshMod._get_mem_ptr();
        // Always re-read freshMod.HEAPU8 after _get_mem_ptr() because linear memory can grow.
        if (
          freshInit.usesUnchecksummedHashTableColdStart &&
          !hasNonZeroTableBytes(freshMod.HEAPU8, persistPtr, tableSize)
        ) {
          throw new OptimalSolverError(
            'WORKER_ERROR',
            `cubeopt WASM recovery init failed for tier "${tier}": empty or out-of-bounds table buffer`,
          );
        }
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
        completedDepth: number | null;
        cumulativeNodes: number;
        lastEmittedActiveDepth: number | null;
      } = {
        solution: null,
        completedDepth: null,
        cumulativeNodes: 0,
        lastEmittedActiveDepth: null,
      };

      currentActiveDepthHandler = (depth: number) => {
        if (solveState.lastEmittedActiveDepth === depth) {
          return;
        }
        solveState.lastEmittedActiveDepth = depth;
        postMessage({
          type: 'progress',
          requestId: request.requestId,
          progress: {
            phase: 'searching',
            currentDepth: depth,
            nodesExplored: solveState.cumulativeNodes,
            elapsedMs: Math.max(0, now() - solveStart),
            message:
              solveState.completedDepth !== null
                ? `Completed depth ${String(solveState.completedDepth)} · exploring depth ${String(depth)}…`
                : `Exploring depth ${String(depth)}…`,
          },
          cachedInIndexedDb,
        });
      };

      currentPrintHandler = (line: string) => {
        const parsed = parseCube48OptOutputLine(line);
        if (parsed.kind === 'searching') {
          if (
            parsed.nodesExplored === undefined &&
            solveState.lastEmittedActiveDepth === parsed.depth
          ) {
            return;
          }
          if (parsed.nodesExplored !== undefined) {
            solveState.cumulativeNodes += parsed.nodesExplored;
            solveState.completedDepth = parsed.depth;
            const message =
              parsed.depth < 20
                ? `Completed depth ${String(parsed.depth)} · exploring depth ${String(parsed.depth + 1)}…`
                : `Completed depth ${String(parsed.depth)}…`;
            postMessage({
              type: 'progress',
              requestId: request.requestId,
              progress: {
                phase: 'searching',
                currentDepth: parsed.depth,
                nodesExplored: solveState.cumulativeNodes,
                elapsedMs: parsed.elapsedMs ?? Math.max(0, now() - solveStart),
                message,
              },
              cachedInIndexedDb,
            });
            return;
          }
          solveState.lastEmittedActiveDepth = parsed.depth;
          postMessage({
            type: 'progress',
            requestId: request.requestId,
            progress: {
              phase: 'searching',
              currentDepth: parsed.depth,
              nodesExplored: solveState.cumulativeNodes,
              elapsedMs: parsed.elapsedMs ?? Math.max(0, now() - solveStart),
              message:
                solveState.completedDepth !== null
                  ? `Completed depth ${String(solveState.completedDepth)} · exploring depth ${String(parsed.depth)}…`
                  : `Exploring depth ${String(parsed.depth)}…`,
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
          solveState.cumulativeNodes = Math.max(
            solveState.cumulativeNodes,
            parsed.nodesExplored,
          );
        }
      };

      try {
        // nGroup MUST evenly divide nThreads; nGroup = 1 is optimal for single-cube solves.
        mod.solve_scramble(canonicalScramble, threads, 1, verbosity);
      } finally {
        currentPrintHandler = null;
        currentActiveDepthHandler = null;
        clearModuleStdout.get(mod)?.();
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
          nodesExplored: solveState.cumulativeNodes,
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

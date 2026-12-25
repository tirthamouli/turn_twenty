import type { Move, ValidationErrorCode } from '../../core';
import { parseMoves } from '../../core';
import type {
  OptimalCapabilities,
  OptimalUnsupportedReason,
  SolverErrorCode,
  WasmTier,
} from '../types';

export const OPTIMAL_WASM_TIERS: readonly WasmTier[] = ['cube48opt1', 'cube48opt3'];
export const OPTIMAL_DEFAULT_DESKTOP_MEMORY_GB = 8;
export const OPTIMAL_MIN_THREADS = 1;
export const OPTIMAL_MAX_THREADS = 16;
export const OPTIMAL_MOBILE_MAX_THREADS = 4;
export const CUBE48OPT_INIT_MODE_STATUS = -1;
export const CUBE48OPT_INIT_MODE_LOAD = 0;
export const CUBE48OPT_INIT_MODE_FULL = 1;

export interface PinnedCube48OptTableSpec {
  readonly tableName: string;
  readonly byteLength: number;
  readonly expectedChecksum: string;
  readonly emitsColdStartChecksum: boolean;
}

export const CUBE48OPT_PINNED_TABLES: Readonly<
  Record<WasmTier, PinnedCube48OptTableSpec>
> = {
  cube48opt1: {
    tableName: 'h48prun01.dat',
    byteLength: 30_401_280,
    expectedChecksum: '0x780e1cba',
    emitsColdStartChecksum: true,
  },
  cube48opt3: {
    tableName: 'h48prun31h3.dat',
    byteLength: 243_210_240,
    expectedChecksum: '0x8185c3b4',
    emitsColdStartChecksum: false,
  },
};

export function getPinnedTableSpec(
  tableName: string,
  byteLength: number,
): PinnedCube48OptTableSpec | undefined {
  for (const tier of OPTIMAL_WASM_TIERS) {
    const spec = CUBE48OPT_PINNED_TABLES[tier];
    if (tableName === spec.tableName && byteLength === spec.byteLength) {
      return spec;
    }
  }
  return undefined;
}

export function getPinnedTableExpectedChecksum(
  tableName: string,
  byteLength: number,
): string | undefined {
  return getPinnedTableSpec(tableName, byteLength)?.expectedChecksum;
}

const DEFAULT_HARDWARE_CONCURRENCY = 4;

const SOLUTION_LINE_RE = /\bSolution(?:\s+found!?)?\s*:\s*(.*)$/i;
const SEARCHING_DEPTH_RE = /searching\s+depth\s+(\d+)/gi;
const FINISHED_LINE_RE = /Cube\d+\s+finished\s+in\s+(\d+)/i;
const UNSOLVED_LINE_RE = /Cube\d+\s+unsolved\s+in\s+(\d+)/i;
const NODES_RE = /(\d+)(?:\/\d+)?\s+node\(s\)/i;
const ELAPSED_RE = /tt\s*=\s*([0-9]+(?:\.[0-9]+)?)\s*(ms|s)\b/i;
const AVG_RE = /\bAvg:\s*([0-9]+(?:\.[0-9]+)?)/i;
const CHECKSUM_RE = /checksum=(0x[0-9a-f]+)\s+(ok|mismatch)/i;
const DEPTH_SIZE_RE = /depth=(\d+),\s*size=(\d+)/i;
const USE_HASH_TABLE_RE = /^use\s+hash\s+table$/i;
const SMALL_TABLE_INIT_END_RE = /^small\s+table\s+init\s+end\b/i;
const HANDLED_PROGRESS_RE = /^handled\s+(\d+)%(?:,\s*node_cnt=(\d+))?$/i;
const MOBILE_UA_RE = /Android|iPhone|iPad|iPod|Mobile/i;

export interface Cube48OptModule {
  readonly HEAPU8: Uint8Array;
  _get_mem_ptr(): number;
  get_table_name(): string;
  get_table_size(): bigint | number;
  init(mode: number, nThreads: number): number;
  /**
   * Solves a scramble string. `nGroup` must evenly divide `nThreads`
   * (`nThreads % nGroup === 0`); `nGroup = 1` is optimal for single-cube solves.
   */
  solve_scramble(
    scramble: string,
    nThreads: number,
    nGroup: number,
    verbose: number,
  ): string;
}

export interface Cube48OptModuleOptions {
  readonly locateFile?: (file: string, scriptDirectory?: string) => string;
  readonly print?: (line: string) => void;
  readonly printErr?: (line: string) => void;
  readonly stdout?: (ch: number | null) => void;
}

export type Cube48OptModuleFactory = (
  options?: Cube48OptModuleOptions,
) => Promise<Cube48OptModule>;

export interface SelectWasmTierOptions {
  readonly override?: WasmTier | 'opt1' | 'opt3';
  readonly deviceMemoryGb?: number;
  readonly hardwareConcurrency?: number;
  readonly isMobile?: boolean;
}

export interface OptimalCapabilityEnv {
  readonly crossOriginIsolated?: boolean;
  readonly sharedArrayBufferAvailable?: boolean;
  readonly webAssemblyAvailable?: boolean;
  readonly workerAvailable?: boolean;
  readonly hardwareConcurrency?: number;
  readonly deviceMemoryGb?: number;
  readonly isMobile?: boolean;
  readonly tierOverride?: WasmTier | 'opt1' | 'opt3';
}

export type ParsedCube48OptLine =
  | {
      readonly kind: 'searching';
      readonly depth: number;
      readonly nodesExplored?: number;
      readonly elapsedMs?: number;
      readonly raw: string;
    }
  | {
      readonly kind: 'solution';
      readonly moves: readonly Move[];
      readonly raw: string;
    }
  | {
      readonly kind: 'finished';
      readonly depth: number;
      readonly nodesExplored?: number;
      readonly elapsedMs?: number;
      readonly raw: string;
    }
  | {
      readonly kind: 'unsolved';
      readonly depth: number;
      readonly raw: string;
    }
  | {
      readonly kind: 'table-progress';
      readonly hashTableInit: true;
      readonly percent?: number;
      readonly nodesExplored?: number;
      readonly raw: string;
    }
  | {
      readonly kind: 'table-status';
      readonly avg?: number;
      readonly checksum?: string;
      readonly checksumOk?: boolean;
      readonly depth?: number;
      readonly entryCount?: number;
      readonly raw: string;
    }
  | {
      readonly kind: 'ignored';
      readonly raw: string;
    };

export interface OptimalSolverErrorOptions {
  readonly validationCode?: ValidationErrorCode;
  readonly unsupportedReason?: OptimalUnsupportedReason;
  readonly cause?: unknown;
}

export class OptimalSolverError extends Error {
  readonly code: SolverErrorCode;
  readonly validationCode?: ValidationErrorCode;
  readonly unsupportedReason?: OptimalUnsupportedReason;

  constructor(
    code: SolverErrorCode,
    message: string,
    options?: OptimalSolverErrorOptions,
  ) {
    super(
      message,
      options?.cause !== undefined ? { cause: options.cause } : undefined,
    );
    this.name = 'OptimalSolverError';
    this.code = code;
    if (options?.validationCode !== undefined) {
      this.validationCode = options.validationCode;
    }
    if (options?.unsupportedReason !== undefined) {
      this.unsupportedReason = options.unsupportedReason;
    }
  }
}

interface NavigatorLike {
  readonly hardwareConcurrency?: number;
  readonly deviceMemory?: number;
  readonly userAgent?: string;
}

function getNavigatorLike(): NavigatorLike | undefined {
  if (typeof navigator === 'undefined') {
    return undefined;
  }
  return navigator;
}

function readDefaultCrossOriginIsolated(): boolean {
  const scope: { readonly crossOriginIsolated?: unknown } = globalThis;
  return scope.crossOriginIsolated === true;
}

function readDefaultHardwareConcurrency(): number {
  const nav = getNavigatorLike();
  const value = nav?.hardwareConcurrency;
  if (typeof value === 'number' && Number.isFinite(value) && value >= 1) {
    return Math.floor(value);
  }
  return DEFAULT_HARDWARE_CONCURRENCY;
}

function readDefaultDeviceMemoryGb(): number | undefined {
  const nav = getNavigatorLike();
  const value = nav?.deviceMemory;
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return value;
  }
  return undefined;
}

export function readDefaultIsMobile(): boolean {
  const nav = getNavigatorLike();
  const ua = nav?.userAgent;
  if (typeof ua !== 'string') {
    return false;
  }
  return MOBILE_UA_RE.test(ua);
}

export function selectDefaultOptimalThreadCount(
  hardwareConcurrency?: number,
  isMobile?: boolean,
): number {
  let hc: number;
  if (
    typeof hardwareConcurrency !== 'number' ||
    !Number.isFinite(hardwareConcurrency)
  ) {
    hc = DEFAULT_HARDWARE_CONCURRENCY;
  } else if (hardwareConcurrency <= 0) {
    return OPTIMAL_MIN_THREADS;
  } else {
    hc = Math.max(OPTIMAL_MIN_THREADS, Math.floor(hardwareConcurrency));
  }

  if (isMobile === true) {
    return Math.min(OPTIMAL_MOBILE_MAX_THREADS, Math.max(OPTIMAL_MIN_THREADS, Math.floor(hc / 2)));
  }

  if (hc <= 2) {
    return OPTIMAL_MIN_THREADS;
  }
  if (hc <= 9) {
    return hc - 1;
  }
  return Math.min(OPTIMAL_MAX_THREADS, hc - 2);
}

export function selectOptimalThreadCount(
  requestedThreads?: number,
  hardwareConcurrency?: number,
): number {
  const ceiling =
    typeof hardwareConcurrency === 'number' &&
    Number.isFinite(hardwareConcurrency)
      ? Math.max(
          OPTIMAL_MIN_THREADS,
          Math.min(OPTIMAL_MAX_THREADS, Math.floor(hardwareConcurrency)),
        )
      : OPTIMAL_MAX_THREADS;

  if (
    typeof requestedThreads !== 'number' ||
    !Number.isFinite(requestedThreads)
  ) {
    return OPTIMAL_MIN_THREADS;
  }
  const rounded = Math.floor(requestedThreads);
  if (rounded < OPTIMAL_MIN_THREADS) {
    return OPTIMAL_MIN_THREADS;
  }
  if (rounded > ceiling) {
    return ceiling;
  }
  return rounded;
}

export function selectDefaultWasmTier(
  options?: SelectWasmTierOptions,
): WasmTier {
  const override = options?.override;
  if (override === 'cube48opt1' || override === 'opt1') {
    return 'cube48opt1';
  }
  if (override === 'cube48opt3' || override === 'opt3') {
    return 'cube48opt3';
  }

  if (options?.isMobile === true) {
    return 'cube48opt1';
  }

  const deviceMemoryGb = options?.deviceMemoryGb;
  if (typeof deviceMemoryGb === 'number' && Number.isFinite(deviceMemoryGb)) {
    return deviceMemoryGb >= OPTIMAL_DEFAULT_DESKTOP_MEMORY_GB
      ? 'cube48opt3'
      : 'cube48opt1';
  }

  const hardwareConcurrency = options?.hardwareConcurrency;
  if (
    typeof hardwareConcurrency === 'number' &&
    Number.isFinite(hardwareConcurrency) &&
    hardwareConcurrency >= OPTIMAL_DEFAULT_DESKTOP_MEMORY_GB
  ) {
    return 'cube48opt3';
  }

  return 'cube48opt1';
}

export function checkOptimalCapabilities(
  env?: OptimalCapabilityEnv,
): OptimalCapabilities {
  const webAssemblyAvailable =
    env?.webAssemblyAvailable ??
    (typeof WebAssembly === 'object' &&
      typeof WebAssembly.compile === 'function');
  const crossOriginIsolated =
    env?.crossOriginIsolated ?? readDefaultCrossOriginIsolated();
  const sharedArrayBufferAvailable =
    env?.sharedArrayBufferAvailable ?? typeof SharedArrayBuffer === 'function';
  const workerAvailable = env?.workerAvailable ?? typeof Worker === 'function';

  const hardwareConcurrency =
    env?.hardwareConcurrency ?? readDefaultHardwareConcurrency();
  const deviceMemoryGb =
    env?.deviceMemoryGb !== undefined
      ? env.deviceMemoryGb
      : readDefaultDeviceMemoryGb();
  const isMobile = env?.isMobile ?? readDefaultIsMobile();

  const defaultTier = selectDefaultWasmTier({
    ...(env?.tierOverride !== undefined ? { override: env.tierOverride } : {}),
    ...(deviceMemoryGb !== undefined ? { deviceMemoryGb } : {}),
    hardwareConcurrency,
    isMobile,
  });

  const base = {
    crossOriginIsolated,
    sharedArrayBufferAvailable,
    defaultTier,
    hardwareConcurrency,
    ...(deviceMemoryGb !== undefined ? { deviceMemoryGb } : {}),
  };

  if (!webAssemblyAvailable) {
    return {
      supported: false,
      reason: 'WEBASSEMBLY_UNAVAILABLE',
      ...base,
    };
  }

  if (!crossOriginIsolated || !sharedArrayBufferAvailable) {
    return {
      supported: false,
      reason: 'CROSS_ORIGIN_ISOLATION_REQUIRED',
      ...base,
    };
  }

  if (!workerAvailable) {
    return {
      supported: false,
      reason: 'WORKER_UNAVAILABLE',
      ...base,
    };
  }

  return {
    supported: true,
    ...base,
  };
}

function extractNodesExplored(segment: string): number | undefined {
  const match = NODES_RE.exec(segment);
  const raw = match?.[1];
  if (raw === undefined) {
    return undefined;
  }
  const value = Number.parseInt(raw, 10);
  return Number.isFinite(value) ? value : undefined;
}

function extractElapsedMs(segment: string): number | undefined {
  const match = ELAPSED_RE.exec(segment);
  const rawNumber = match?.[1];
  const rawUnit = match?.[2];
  if (rawNumber === undefined || rawUnit === undefined) {
    return undefined;
  }
  const value = Number.parseFloat(rawNumber);
  if (!Number.isFinite(value)) {
    return undefined;
  }
  return rawUnit.toLowerCase() === 's' ? value * 1000 : value;
}

export function parseCube48OptOutputLine(line: string): ParsedCube48OptLine {
  const trimmed = line.trim();
  if (trimmed.length === 0) {
    return { kind: 'ignored', raw: line };
  }

  const solutionMatch = SOLUTION_LINE_RE.exec(trimmed);
  if (solutionMatch !== null) {
    const rest = (solutionMatch[1] ?? '').trim();
    if (rest.length === 0) {
      return { kind: 'solution', moves: [], raw: line };
    }
    try {
      const moves = parseMoves(rest);
      return { kind: 'solution', moves, raw: line };
    } catch {
      return { kind: 'ignored', raw: line };
    }
  }

  SEARCHING_DEPTH_RE.lastIndex = 0;
  let lastDepthMatch: RegExpExecArray | null = null;
  let match = SEARCHING_DEPTH_RE.exec(line);
  while (match !== null) {
    lastDepthMatch = match;
    match = SEARCHING_DEPTH_RE.exec(line);
  }
  if (lastDepthMatch !== null) {
    const depthStr = lastDepthMatch[1];
    if (depthStr !== undefined) {
      const depth = Number.parseInt(depthStr, 10);
      const tail = line.slice(lastDepthMatch.index);
      const nodesExplored = extractNodesExplored(tail);
      const elapsedMs = extractElapsedMs(tail);
      return {
        kind: 'searching',
        depth,
        ...(nodesExplored !== undefined ? { nodesExplored } : {}),
        ...(elapsedMs !== undefined ? { elapsedMs } : {}),
        raw: line,
      };
    }
  }

  const finishedMatch = FINISHED_LINE_RE.exec(trimmed);
  if (finishedMatch !== null) {
    const depthStr = finishedMatch[1];
    if (depthStr !== undefined) {
      const depth = Number.parseInt(depthStr, 10);
      const nodesExplored = extractNodesExplored(trimmed);
      const elapsedMs = extractElapsedMs(trimmed);
      return {
        kind: 'finished',
        depth,
        ...(nodesExplored !== undefined ? { nodesExplored } : {}),
        ...(elapsedMs !== undefined ? { elapsedMs } : {}),
        raw: line,
      };
    }
  }

  const unsolvedMatch = UNSOLVED_LINE_RE.exec(trimmed);
  if (unsolvedMatch !== null) {
    const depthStr = unsolvedMatch[1];
    if (depthStr !== undefined) {
      return {
        kind: 'unsolved',
        depth: Number.parseInt(depthStr, 10),
        raw: line,
      };
    }
  }

  if (
    USE_HASH_TABLE_RE.test(trimmed) ||
    SMALL_TABLE_INIT_END_RE.test(trimmed)
  ) {
    return {
      kind: 'table-progress',
      hashTableInit: true,
      raw: line,
    };
  }

  const handledMatch = HANDLED_PROGRESS_RE.exec(trimmed);
  if (handledMatch !== null) {
    const percentStr = handledMatch[1];
    if (percentStr !== undefined) {
      const percent = Number.parseInt(percentStr, 10);
      const nodeCntStr = handledMatch[2];
      const nodesExplored =
        nodeCntStr !== undefined ? Number.parseInt(nodeCntStr, 10) : undefined;
      return {
        kind: 'table-progress',
        hashTableInit: true,
        ...(Number.isFinite(percent) ? { percent } : {}),
        ...(nodesExplored !== undefined && Number.isFinite(nodesExplored)
          ? { nodesExplored }
          : {}),
        raw: line,
      };
    }
  }

  const checksumMatch = CHECKSUM_RE.exec(trimmed);
  const depthSizeMatch = DEPTH_SIZE_RE.exec(trimmed);
  const avgMatch = AVG_RE.exec(trimmed);
  if (checksumMatch !== null || depthSizeMatch !== null || avgMatch !== null) {
    const checksum = checksumMatch?.[1];
    const checksumStatus = checksumMatch?.[2];
    const depthStr = depthSizeMatch?.[1];
    const sizeStr = depthSizeMatch?.[2];
    const avgStr = avgMatch?.[1];
    const parsedAvg = avgStr !== undefined ? Number.parseFloat(avgStr) : undefined;
    return {
      kind: 'table-status',
      ...(parsedAvg !== undefined && Number.isFinite(parsedAvg)
        ? { avg: parsedAvg }
        : {}),
      ...(checksum !== undefined ? { checksum } : {}),
      ...(checksumStatus !== undefined
        ? { checksumOk: checksumStatus.toLowerCase() === 'ok' }
        : {}),
      ...(depthStr !== undefined ? { depth: Number.parseInt(depthStr, 10) } : {}),
      ...(sizeStr !== undefined
        ? { entryCount: Number.parseInt(sizeStr, 10) }
        : {}),
      raw: line,
    };
  }

  return { kind: 'ignored', raw: line };
}

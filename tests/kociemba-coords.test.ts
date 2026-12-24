import { describe, expect, expectTypeOf, it } from 'vitest';
import type {
  CubieState,
  FaceletString as CoreFaceletString,
  Move as CoreMove,
  Rng,
  SolvePhase as CoreSolvePhase,
  SolveProgress as CoreSolveProgress,
  SolveResult as CoreSolveResult,
  SolverMode as CoreSolverMode,
  SolveSubPhase as CoreSolveSubPhase,
} from '../src/core';
import {
  ALL_MOVES,
  applyMove,
  applyMoves,
  cloneCube,
  createClassicPresetCube,
  createSolvedCube,
  cubiesEqual,
  generateRandomStateCube,
} from '../src/core';
import type {
  FaceletString,
  KociembaWorkerRequest,
  KociembaWorkerResponse,
  Move,
  OptimalCapabilities,
  OptimalUnsupportedReason,
  OptimalWorkerRequest,
  OptimalWorkerResponse,
  SolveOptions,
  SolvePhase,
  SolveProgress,
  SolverAdapter,
  SolverCapabilities,
  SolverErrorCode,
  SolveResult,
  SolverMode,
  SolveSubPhase,
  WasmTier,
} from '../src/solvers/types';
import type { Phase1Coords, Phase2Coords } from '../src/solvers/kociemba/coords';
import {
  extractPhase1Coords,
  extractPhase2Coords,
  G1_MOVE_TO_PHASE1_INDEX,
  G1_MOVES,
  getCornerPerm,
  getFlip,
  getSlice,
  getSlicePerm,
  getTwist,
  getUDEdgePerm,
  isInG1,
  N_CP,
  N_FLIP,
  N_G1_MOVES,
  N_PHASE1_MOVES,
  N_SLICE,
  N_SP,
  N_TWIST,
  N_UDEP,
  PHASE1_MOVE_TO_G1_INDEX,
  PHASE1_MOVES,
  setCornerPerm,
  setFlip,
  setSlice,
  setSlicePerm,
  setTwist,
  setUDEdgePerm,
  SLICE_EDGE_COUNT,
  SLICE_EDGE_START,
  UD_EDGE_COUNT,
} from '../src/solvers/kociemba/coords';

type AllKeysOfUnion<T> = T extends unknown ? keyof T : never;

function createMulberry32(seed: number): Rng {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function readByte(arr: Uint8Array, index: number, label: string): number {
  const value = arr[index];
  if (value === undefined) {
    throw new Error(`Missing ${label}[${String(index)}]`);
  }
  return value;
}

function readIndex(arr: readonly number[], index: number, label: string): number {
  const value = arr[index];
  if (value === undefined) {
    throw new Error(`Missing ${label}[${String(index)}]`);
  }
  return value;
}

function uint8Equal(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) {
    return false;
  }
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) {
      return false;
    }
  }
  return true;
}

function isPermutationOfRange(
  arr: Uint8Array,
  startIndex: number,
  length: number,
  minValue: number,
): boolean {
  let seenMask = 0;
  for (let i = 0; i < length; i += 1) {
    const val = arr[startIndex + i];
    if (val === undefined) {
      return false;
    }
    const offset = val - minValue;
    if (offset < 0 || offset >= length) {
      return false;
    }
    const bit = 1 << offset;
    if ((seenMask & bit) !== 0) {
      return false;
    }
    seenMask |= bit;
  }
  return seenMask === (1 << length) - 1;
}

function sliceSlotMask(ep: Uint8Array): number {
  let mask = 0;
  for (let slot = 0; slot < 12; slot += 1) {
    const edge = readByte(ep, slot, 'ep');
    if (edge >= SLICE_EDGE_START) {
      mask |= 1 << slot;
    }
  }
  return mask;
}

function popcount(mask: number): number {
  let x = mask;
  let count = 0;
  while (x !== 0) {
    count += x & 1;
    x >>>= 1;
  }
  return count;
}

describe('T01: SolverAdapter, capabilities, and worker type contracts (src/solvers/types.ts)', () => {
  it('re-exports core solver types identically from src/solvers/types.ts', () => {
    expectTypeOf<FaceletString>().toEqualTypeOf<CoreFaceletString>();
    expectTypeOf<Move>().toEqualTypeOf<CoreMove>();
    expectTypeOf<SolverMode>().toEqualTypeOf<CoreSolverMode>();
    expectTypeOf<SolvePhase>().toEqualTypeOf<CoreSolvePhase>();
    expectTypeOf<SolveSubPhase>().toEqualTypeOf<CoreSolveSubPhase>();
    expectTypeOf<SolveProgress>().toEqualTypeOf<CoreSolveProgress>();
    expectTypeOf<SolveResult>().toEqualTypeOf<CoreSolveResult>();
  });

  it('enforces FaceletString-only SolverAdapter.solve and SolveOptions assignability', () => {
    expectTypeOf<WasmTier>().toEqualTypeOf<'cube48opt1' | 'cube48opt3'>();
    expectTypeOf<SolverErrorCode>().toEqualTypeOf<
      'INVALID_FACELETS' | 'OPTIMAL_UNSUPPORTED' | 'WORKER_ERROR' | 'SEARCH_FAILED' | 'TIMEOUT'
    >();
    expectTypeOf<SolveOptions>().toEqualTypeOf<{
      readonly signal: AbortSignal;
      readonly onProgress?: (progress: SolveProgress) => void;
      readonly targetMaxMoves?: number;
      readonly maxTimeMs?: number;
      readonly wasmTier?: WasmTier;
    }>();

    expectTypeOf<{ signal: AbortSignal }>().toExtend<SolveOptions>();
    expectTypeOf<{
      signal: AbortSignal;
      onProgress: (progress: SolveProgress) => void;
    }>().toExtend<SolveOptions>();

    expectTypeOf<SolverAdapter['mode']>().toEqualTypeOf<SolverMode>();
    expectTypeOf<SolverAdapter['init']>().toEqualTypeOf<
      (onProgress?: (progress: SolveProgress) => void) => Promise<void>
    >();
    expectTypeOf<SolverAdapter['solve']>().toEqualTypeOf<
      (facelets: FaceletString, options: SolveOptions) => Promise<SolveResult>
    >();
    expectTypeOf<SolverAdapter['dispose']>().toEqualTypeOf<() => void>();
  });

  it('exports exact capability types and discriminated worker protocols with zero history keys', () => {
    expectTypeOf<OptimalUnsupportedReason>().toEqualTypeOf<
      'CROSS_ORIGIN_ISOLATION_REQUIRED' | 'WEBASSEMBLY_UNAVAILABLE' | 'WORKER_UNAVAILABLE'
    >();
    expectTypeOf<OptimalCapabilities>().toEqualTypeOf<{
      readonly supported: boolean;
      readonly reason?: OptimalUnsupportedReason;
      readonly crossOriginIsolated: boolean;
      readonly sharedArrayBufferAvailable: boolean;
      readonly defaultTier: WasmTier;
      readonly hardwareConcurrency: number;
      readonly deviceMemoryGb?: number;
    }>();
    expectTypeOf<SolverCapabilities>().toEqualTypeOf<{
      readonly fast: { readonly supported: true };
      readonly optimal: OptimalCapabilities;
    }>();

    expectTypeOf<KociembaWorkerRequest['type']>().toEqualTypeOf<'init' | 'solve' | 'cancel'>();
    expectTypeOf<Extract<KociembaWorkerRequest, { type: 'init' }>>().toEqualTypeOf<{
      readonly type: 'init';
      readonly requestId: number;
    }>();
    expectTypeOf<Extract<KociembaWorkerRequest, { type: 'solve' }>>().toEqualTypeOf<{
      readonly type: 'solve';
      readonly requestId: number;
      readonly facelets: FaceletString;
      readonly targetMaxMoves?: number;
      readonly maxTimeMs?: number;
    }>();
    expectTypeOf<Extract<KociembaWorkerRequest, { type: 'cancel' }>>().toEqualTypeOf<{
      readonly type: 'cancel';
      readonly requestId: number;
    }>();

    expectTypeOf<KociembaWorkerResponse['type']>().toEqualTypeOf<
      'ready' | 'progress' | 'result' | 'cancelled' | 'error'
    >();
    expectTypeOf<Extract<KociembaWorkerResponse, { type: 'ready' }>>().toEqualTypeOf<{
      readonly type: 'ready';
      readonly requestId: number;
      readonly initTimeMs: number;
    }>();
    expectTypeOf<Extract<KociembaWorkerResponse, { type: 'progress' }>>().toEqualTypeOf<{
      readonly type: 'progress';
      readonly requestId: number;
      readonly progress: SolveProgress;
    }>();
    expectTypeOf<Extract<KociembaWorkerResponse, { type: 'result' }>>().toEqualTypeOf<{
      readonly type: 'result';
      readonly requestId: number;
      readonly result: SolveResult;
    }>();
    expectTypeOf<Extract<KociembaWorkerResponse, { type: 'cancelled' }>>().toEqualTypeOf<{
      readonly type: 'cancelled';
      readonly requestId: number;
    }>();
    expectTypeOf<Extract<KociembaWorkerResponse, { type: 'error' }>>().toEqualTypeOf<{
      readonly type: 'error';
      readonly requestId: number;
      readonly message: string;
      readonly code?: SolverErrorCode;
    }>();

    expectTypeOf<OptimalWorkerRequest['type']>().toEqualTypeOf<'init' | 'solve'>();
    expectTypeOf<Extract<OptimalWorkerRequest, { type: 'init' }>>().toEqualTypeOf<{
      readonly type: 'init';
      readonly requestId: number;
      readonly tier: WasmTier;
      readonly threads?: number;
    }>();
    expectTypeOf<Extract<OptimalWorkerRequest, { type: 'solve' }>>().toEqualTypeOf<{
      readonly type: 'solve';
      readonly requestId: number;
      readonly facelets: FaceletString;
      readonly tier: WasmTier;
      readonly threads?: number;
    }>();

    expectTypeOf<OptimalWorkerResponse['type']>().toEqualTypeOf<
      'ready' | 'progress' | 'result' | 'error'
    >();
    expectTypeOf<Extract<OptimalWorkerResponse, { type: 'ready' }>>().toEqualTypeOf<{
      readonly type: 'ready';
      readonly requestId: number;
      readonly tier: WasmTier;
      readonly cachedInIndexedDb: boolean;
      readonly initTimeMs: number;
    }>();
    expectTypeOf<Extract<OptimalWorkerResponse, { type: 'progress' }>>().toEqualTypeOf<{
      readonly type: 'progress';
      readonly requestId: number;
      readonly progress: SolveProgress;
      readonly cachedInIndexedDb?: boolean;
    }>();
    expectTypeOf<Extract<OptimalWorkerResponse, { type: 'result' }>>().toEqualTypeOf<{
      readonly type: 'result';
      readonly requestId: number;
      readonly result: SolveResult;
      readonly tier: WasmTier;
      readonly cachedInIndexedDb: boolean;
    }>();
    expectTypeOf<Extract<OptimalWorkerResponse, { type: 'error' }>>().toEqualTypeOf<{
      readonly type: 'error';
      readonly requestId: number;
      readonly message: string;
      readonly code?: SolverErrorCode;
    }>();

    // Anti-cheat contract: no scrambleMoves or moveHistory keys anywhere in solver contracts
    expectTypeOf<
      Extract<AllKeysOfUnion<SolveOptions>, 'scrambleMoves' | 'moveHistory'>
    >().toBeNever();
    expectTypeOf<
      Extract<AllKeysOfUnion<KociembaWorkerRequest>, 'scrambleMoves' | 'moveHistory'>
    >().toBeNever();
    expectTypeOf<
      Extract<AllKeysOfUnion<KociembaWorkerResponse>, 'scrambleMoves' | 'moveHistory'>
    >().toBeNever();
    expectTypeOf<
      Extract<AllKeysOfUnion<OptimalWorkerRequest>, 'scrambleMoves' | 'moveHistory'>
    >().toBeNever();
    expectTypeOf<
      Extract<AllKeysOfUnion<OptimalWorkerResponse>, 'scrambleMoves' | 'moveHistory'>
    >().toBeNever();

    // Phase1Coords / Phase2Coords type shapes
    expectTypeOf<Phase1Coords>().toEqualTypeOf<{
      readonly twist: number;
      readonly flip: number;
      readonly slice: number;
    }>();
    expectTypeOf<Phase2Coords>().toEqualTypeOf<{
      readonly cp: number;
      readonly udep: number;
      readonly sp: number;
    }>();
  });
});

describe('T02: Coordinate constants and Phase 1 / G1 move index maps', () => {
  it('exports exact Kociemba coordinate space cardinalities and edge partition bounds', () => {
    expect(N_TWIST).toBe(2187);
    expect(N_FLIP).toBe(2048);
    expect(N_SLICE).toBe(495);
    expect(N_CP).toBe(40320);
    expect(N_UDEP).toBe(40320);
    expect(N_SP).toBe(24);
    expect(N_PHASE1_MOVES).toBe(18);
    expect(N_G1_MOVES).toBe(10);
    expect(SLICE_EDGE_START).toBe(8);
    expect(SLICE_EDGE_COUNT).toBe(4);
    expect(UD_EDGE_COUNT).toBe(8);
  });

  it('aligns PHASE1_MOVES, G1_MOVES, and bidirectional index lookup tables as exact inverses', () => {
    expect(PHASE1_MOVES).toHaveLength(N_PHASE1_MOVES);
    expect(Array.from(PHASE1_MOVES)).toEqual(Array.from(ALL_MOVES));

    expect(G1_MOVES).toHaveLength(N_G1_MOVES);
    expect(Array.from(G1_MOVES)).toEqual([
      'U',
      "U'",
      'U2',
      'D',
      "D'",
      'D2',
      'R2',
      'L2',
      'F2',
      'B2',
    ]);

    expect(Array.from(G1_MOVE_TO_PHASE1_INDEX)).toEqual([0, 1, 2, 9, 10, 11, 5, 14, 8, 17]);
    expect(Array.from(PHASE1_MOVE_TO_G1_INDEX)).toEqual([
      0, 1, 2, -1, -1, 6, -1, -1, 8, 3, 4, 5, -1, -1, 7, -1, -1, 9,
    ]);

    for (let g1Idx = 0; g1Idx < N_G1_MOVES; g1Idx += 1) {
      const p1Idx = readIndex(G1_MOVE_TO_PHASE1_INDEX, g1Idx, 'G1_MOVE_TO_PHASE1_INDEX');
      expect(p1Idx).toBeGreaterThanOrEqual(0);
      expect(p1Idx).toBeLessThan(N_PHASE1_MOVES);
      expect(PHASE1_MOVES[p1Idx]).toBe(G1_MOVES[g1Idx]);
      expect(readIndex(PHASE1_MOVE_TO_G1_INDEX, p1Idx, 'PHASE1_MOVE_TO_G1_INDEX')).toBe(g1Idx);
    }

    const g1MoveSet = new Set<Move>(G1_MOVES);
    let mappedCount = 0;
    for (let p1Idx = 0; p1Idx < N_PHASE1_MOVES; p1Idx += 1) {
      const g1Idx = readIndex(PHASE1_MOVE_TO_G1_INDEX, p1Idx, 'PHASE1_MOVE_TO_G1_INDEX');
      if (g1Idx === -1) {
        const move = PHASE1_MOVES[p1Idx];
        expect(move).toBeDefined();
        if (move !== undefined) {
          expect(g1MoveSet.has(move)).toBe(false);
        }
      } else {
        mappedCount += 1;
        expect(readIndex(G1_MOVE_TO_PHASE1_INDEX, g1Idx, 'G1_MOVE_TO_PHASE1_INDEX')).toBe(p1Idx);
        expect(G1_MOVES[g1Idx]).toBe(PHASE1_MOVES[p1Idx]);
      }
    }
    expect(mappedCount).toBe(N_G1_MOVES);
  });
});

describe('T03: Solved cube and known reference states', () => {
  it('maps solved cube to 0 across all 6 coordinates with isInG1 === true', () => {
    const solved = createSolvedCube();
    expect(getTwist(solved)).toBe(0);
    expect(getFlip(solved)).toBe(0);
    expect(getSlice(solved)).toBe(0);
    expect(getCornerPerm(solved)).toBe(0);
    expect(getUDEdgePerm(solved)).toBe(0);
    expect(getSlicePerm(solved)).toBe(0);
    expect(isInG1(solved)).toBe(true);
    expect(extractPhase1Coords(solved)).toEqual({ twist: 0, flip: 0, slice: 0 });
    expect(extractPhase2Coords(solved)).toEqual({ cp: 0, udep: 0, sp: 0 });
  });

  it('matches exact verified coordinates for single U and single F moves', () => {
    const afterU = applyMove(createSolvedCube(), 'U');
    expect(extractPhase1Coords(afterU)).toEqual({ twist: 0, flip: 0, slice: 0 });
    expect(extractPhase2Coords(afterU)).toEqual({ cp: 15120, udep: 15120, sp: 0 });
    expect(isInG1(afterU)).toBe(true);

    const afterF = applyMove(createSolvedCube(), 'F');
    expect(extractPhase1Coords(afterF)).toEqual({ twist: 1236, flip: 550, slice: 230 });
    expect(getCornerPerm(afterF)).toBe(8064);
    expect(isInG1(afterF)).toBe(false);
    expect(() => getUDEdgePerm(afterF)).toThrow(RangeError);
    expect(() => getSlicePerm(afterF)).toThrow(RangeError);
    expect(() => extractPhase2Coords(afterF)).toThrow(RangeError);
  });

  it('matches exact verified coordinates for Superflip and Checkerboard presets', () => {
    const superflip = createClassicPresetCube('superflip').state;
    expect(extractPhase1Coords(superflip)).toEqual({ twist: 0, flip: 2047, slice: 0 });
    expect(extractPhase2Coords(superflip)).toEqual({ cp: 0, udep: 0, sp: 0 });
    expect(isInG1(superflip)).toBe(false);

    const checkerboard = createClassicPresetCube('checkerboard').state;
    expect(extractPhase1Coords(checkerboard)).toEqual({ twist: 0, flip: 0, slice: 0 });
    expect(isInG1(checkerboard)).toBe(true);
    const p2 = extractPhase2Coords(checkerboard);
    expect(Number.isInteger(p2.cp) && p2.cp >= 0 && p2.cp < N_CP).toBe(true);
    expect(Number.isInteger(p2.udep) && p2.udep >= 0 && p2.udep < N_UDEP).toBe(true);
    expect(Number.isInteger(p2.sp) && p2.sp >= 0 && p2.sp < N_SP).toBe(true);
  });
});

describe('T04: Exhaustive twist bijection (0..2186)', () => {
  it('round-trips all 2,187 twist coordinates with valid parity, preserved arrays, and immutability', () => {
    const base = applyMoves(createSolvedCube(), ['U', 'R2', 'F2', "D'"]);
    const baseSnapshot = cloneCube(base);

    let checked = 0;
    for (let t = 0; t < N_TWIST; t += 1) {
      const encoded = setTwist(base, t);
      const decoded = getTwist(encoded);
      if (decoded !== t) {
        throw new Error(`Twist round-trip failed for ${String(t)}: got ${String(decoded)}`);
      }

      let sum = 0;
      for (let i = 0; i < 8; i += 1) {
        const ori = readByte(encoded.co, i, 'encoded.co');
        if (ori > 2) {
          throw new Error(`Invalid co[${String(i)}]=${String(ori)} for twist=${String(t)}`);
        }
        sum += ori;
      }
      if (sum % 3 !== 0) {
        throw new Error(`Corner orientation parity violated for twist=${String(t)}: sum=${String(sum)}`);
      }

      if (
        !uint8Equal(encoded.cp, baseSnapshot.cp) ||
        !uint8Equal(encoded.ep, baseSnapshot.ep) ||
        !uint8Equal(encoded.eo, baseSnapshot.eo)
      ) {
        throw new Error(`setTwist(${String(t)}) modified non-co arrays`);
      }
      checked += 1;
    }

    expect(checked).toBe(N_TWIST);
    expect(cubiesEqual(base, baseSnapshot)).toBe(true);

    const zeroCube = setTwist(createSolvedCube(), 0);
    expect(Array.from(zeroCube.co)).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
    expect(zeroCube.co).not.toBe(base.co);
  });
});

describe('T05: Exhaustive flip bijection (0..2047)', () => {
  it('round-trips all 2,048 flip coordinates with valid parity, preserved arrays, and immutability', () => {
    const base = applyMoves(createSolvedCube(), ['U', 'R2', 'F2', "D'"]);
    const baseSnapshot = cloneCube(base);

    let checked = 0;
    for (let f = 0; f < N_FLIP; f += 1) {
      const encoded = setFlip(base, f);
      const decoded = getFlip(encoded);
      if (decoded !== f) {
        throw new Error(`Flip round-trip failed for ${String(f)}: got ${String(decoded)}`);
      }

      let sum = 0;
      for (let i = 0; i < 12; i += 1) {
        const ori = readByte(encoded.eo, i, 'encoded.eo');
        if (ori > 1) {
          throw new Error(`Invalid eo[${String(i)}]=${String(ori)} for flip=${String(f)}`);
        }
        sum += ori;
      }
      if (sum % 2 !== 0) {
        throw new Error(`Edge orientation parity violated for flip=${String(f)}: sum=${String(sum)}`);
      }

      if (
        !uint8Equal(encoded.cp, baseSnapshot.cp) ||
        !uint8Equal(encoded.co, baseSnapshot.co) ||
        !uint8Equal(encoded.ep, baseSnapshot.ep)
      ) {
        throw new Error(`setFlip(${String(f)}) modified non-eo arrays`);
      }
      checked += 1;
    }

    expect(checked).toBe(N_FLIP);
    expect(cubiesEqual(base, baseSnapshot)).toBe(true);

    expect(Array.from(setFlip(createSolvedCube(), 0).eo)).toEqual([
      0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
    ]);
    expect(Array.from(setFlip(createSolvedCube(), 2047).eo)).toEqual([
      1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1,
    ]);
  });
});

describe('T06: Exhaustive slice bijection (0..494)', () => {
  it('round-trips all 495 slice coordinates with distinct 4-slot masks, valid 12-edge perms, and endpoints', () => {
    const base = applyMoves(createSolvedCube(), ['R', 'U', "F'"]);
    const baseSnapshot = cloneCube(base);
    const masks = new Set<number>();

    for (let s = 0; s < N_SLICE; s += 1) {
      const encoded = setSlice(base, s);
      const decoded = getSlice(encoded);
      if (decoded !== s) {
        throw new Error(`Slice round-trip failed for ${String(s)}: got ${String(decoded)}`);
      }
      if (!isPermutationOfRange(encoded.ep, 0, 12, 0)) {
        throw new Error(`setSlice(${String(s)}) did not produce a valid 12-edge permutation`);
      }
      const mask = sliceSlotMask(encoded.ep);
      if (popcount(mask) !== SLICE_EDGE_COUNT) {
        throw new Error(`setSlice(${String(s)}) mask popcount !== 4`);
      }
      masks.add(mask);

      if (
        !uint8Equal(encoded.cp, baseSnapshot.cp) ||
        !uint8Equal(encoded.co, baseSnapshot.co) ||
        !uint8Equal(encoded.eo, baseSnapshot.eo)
      ) {
        throw new Error(`setSlice(${String(s)}) modified non-ep arrays`);
      }
    }

    expect(masks.size).toBe(N_SLICE);
    expect(cubiesEqual(base, baseSnapshot)).toBe(true);

    const solved = createSolvedCube();
    const sliceZero = setSlice(solved, 0);
    expect(Array.from(sliceZero.ep)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    expect(sliceSlotMask(sliceZero.ep)).toBe(0b111100000000);

    const sliceMax = setSlice(solved, N_SLICE - 1);
    expect(sliceSlotMask(sliceMax.ep)).toBe(0b000000001111);
    expect(Array.from(sliceMax.ep)).toEqual([8, 9, 10, 11, 0, 1, 2, 3, 4, 5, 6, 7]);
  });
});

describe('T07: Exhaustive corner permutation bijection (0..40319)', () => {
  it('round-trips all 40,320 cp coordinates with valid permutations, endpoints, preserved arrays, and immutability', () => {
    const base = applyMoves(createSolvedCube(), ['R', 'U', "F'"]);
    const baseSnapshot = cloneCube(base);

    let checked = 0;
    for (let c = 0; c < N_CP; c += 1) {
      const encoded = setCornerPerm(base, c);
      const decoded = getCornerPerm(encoded);
      if (decoded !== c) {
        throw new Error(`cp round-trip failed for ${String(c)}: got ${String(decoded)}`);
      }
      if (!isPermutationOfRange(encoded.cp, 0, 8, 0)) {
        throw new Error(`setCornerPerm(${String(c)}) produced invalid permutation`);
      }
      if (
        !uint8Equal(encoded.co, baseSnapshot.co) ||
        !uint8Equal(encoded.ep, baseSnapshot.ep) ||
        !uint8Equal(encoded.eo, baseSnapshot.eo)
      ) {
        throw new Error(`setCornerPerm(${String(c)}) modified non-cp arrays`);
      }
      checked += 1;
    }

    expect(checked).toBe(N_CP);
    expect(cubiesEqual(base, baseSnapshot)).toBe(true);

    const solved = createSolvedCube();
    expect(Array.from(setCornerPerm(solved, 0).cp)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(Array.from(setCornerPerm(solved, N_CP - 1).cp)).toEqual([7, 6, 5, 4, 3, 2, 1, 0]);
  });
});

describe('T08: Exhaustive UD-edge permutation bijection (0..40319)', () => {
  it('round-trips all 40,320 udep coordinates, verifies endpoints, preserves slice edges on G1, and does not mutate input', () => {
    const g1Base = applyMoves(createSolvedCube(), ['U', 'R2', 'F2', 'D']);
    const g1Snapshot = cloneCube(g1Base);
    const expectedSliceTail = Array.from(g1Snapshot.ep.slice(SLICE_EDGE_START, 12));
    // Ensure our test base has a non-identity slice permutation to prove preservation
    expect(expectedSliceTail).not.toEqual([8, 9, 10, 11]);

    let checked = 0;
    for (let u = 0; u < N_UDEP; u += 1) {
      const encoded = setUDEdgePerm(g1Base, u);
      const decoded = getUDEdgePerm(encoded);
      if (decoded !== u) {
        throw new Error(`udep round-trip failed for ${String(u)}: got ${String(decoded)}`);
      }
      if (!isPermutationOfRange(encoded.ep, 0, UD_EDGE_COUNT, 0)) {
        throw new Error(`setUDEdgePerm(${String(u)}) produced invalid UD permutation`);
      }
      for (let slot = SLICE_EDGE_START; slot < 12; slot += 1) {
        if (encoded.ep[slot] !== g1Snapshot.ep[slot]) {
          throw new Error(
            `setUDEdgePerm(${String(u)}) altered slice slot ${String(slot)} on G1 state`,
          );
        }
      }
      if (
        !uint8Equal(encoded.cp, g1Snapshot.cp) ||
        !uint8Equal(encoded.co, g1Snapshot.co) ||
        !uint8Equal(encoded.eo, g1Snapshot.eo)
      ) {
        throw new Error(`setUDEdgePerm(${String(u)}) modified non-ep arrays`);
      }
      checked += 1;
    }

    expect(checked).toBe(N_UDEP);
    expect(cubiesEqual(g1Base, g1Snapshot)).toBe(true);

    const solved = createSolvedCube();
    expect(Array.from(setUDEdgePerm(solved, 0).ep.slice(0, UD_EDGE_COUNT))).toEqual([
      0, 1, 2, 3, 4, 5, 6, 7,
    ]);
    expect(Array.from(setUDEdgePerm(solved, N_UDEP - 1).ep.slice(0, UD_EDGE_COUNT))).toEqual([
      7, 6, 5, 4, 3, 2, 1, 0,
    ]);
  });
});

describe('T09: Exhaustive slice-edge permutation bijection (0..23)', () => {
  it('round-trips all 24 sp coordinates, verifies 24 distinct perms, endpoints, preserves UD edges on G1, and does not mutate input', () => {
    const g1Base = applyMoves(createSolvedCube(), ['U', 'R2', 'F2', 'D']);
    const g1Snapshot = cloneCube(g1Base);
    const expectedUdHead = Array.from(g1Snapshot.ep.slice(0, UD_EDGE_COUNT));
    expect(expectedUdHead).not.toEqual([0, 1, 2, 3, 4, 5, 6, 7]);

    const seenPerms = new Set<string>();
    for (let sp = 0; sp < N_SP; sp += 1) {
      const encoded = setSlicePerm(g1Base, sp);
      expect(getSlicePerm(encoded)).toBe(sp);
      expect(isPermutationOfRange(encoded.ep, SLICE_EDGE_START, SLICE_EDGE_COUNT, SLICE_EDGE_START)).toBe(
        true,
      );
      expect(Array.from(encoded.ep.slice(0, UD_EDGE_COUNT))).toEqual(expectedUdHead);
      expect(uint8Equal(encoded.cp, g1Snapshot.cp)).toBe(true);
      expect(uint8Equal(encoded.co, g1Snapshot.co)).toBe(true);
      expect(uint8Equal(encoded.eo, g1Snapshot.eo)).toBe(true);

      seenPerms.add(Array.from(encoded.ep.slice(SLICE_EDGE_START, 12)).join(','));
    }

    expect(seenPerms.size).toBe(N_SP);
    expect(cubiesEqual(g1Base, g1Snapshot)).toBe(true);

    const solved = createSolvedCube();
    expect(Array.from(setSlicePerm(solved, 0).ep.slice(SLICE_EDGE_START, 12))).toEqual([
      8, 9, 10, 11,
    ]);
    expect(Array.from(setSlicePerm(solved, N_SP - 1).ep.slice(SLICE_EDGE_START, 12))).toEqual([
      11, 10, 9, 8,
    ]);
  });
});

describe('T10: Phase 2 commutativity on G1 and non-G1 normalization', () => {
  it('commutes setUDEdgePerm and setSlicePerm on G1 states while preserving each other and cp', () => {
    const g1States = [
      createSolvedCube(),
      applyMoves(createSolvedCube(), ['U', 'R2', 'F2', 'D', 'L2', 'B2']),
      applyMoves(createSolvedCube(), ["D'", 'B2', 'U2', 'R2', "U'"]),
    ];
    const pairs: readonly (readonly [number, number])[] = [
      [0, 0],
      [15120, 7],
      [40319, 23],
      [12345, 19],
    ];

    for (const base of g1States) {
      const expectedCp = getCornerPerm(base);
      for (const [udep, sp] of pairs) {
        const udThenSp = setSlicePerm(setUDEdgePerm(base, udep), sp);
        const spThenUd = setUDEdgePerm(setSlicePerm(base, sp), udep);

        expect(cubiesEqual(udThenSp, spThenUd)).toBe(true);
        expect(isInG1(udThenSp)).toBe(true);
        expect(extractPhase2Coords(udThenSp)).toEqual({ cp: expectedCp, udep, sp });
      }
    }
  });

  it('normalizes complementary edge slice on non-G1 states to produce a valid duplicate-free 12-edge permutation with slice === 0', () => {
    const nonG1 = applyMove(createSolvedCube(), 'F');
    const nonG1Snapshot = cloneCube(nonG1);
    expect(getSlice(nonG1)).not.toBe(0);

    const afterUd = setUDEdgePerm(nonG1, 12345);
    expect(isPermutationOfRange(afterUd.ep, 0, 12, 0)).toBe(true);
    expect(getSlice(afterUd)).toBe(0);
    expect(getUDEdgePerm(afterUd)).toBe(12345);
    expect(Array.from(afterUd.ep.slice(SLICE_EDGE_START, 12))).toEqual([8, 9, 10, 11]);
    expect(getSlicePerm(afterUd)).toBe(0);
    expect(uint8Equal(afterUd.cp, nonG1Snapshot.cp)).toBe(true);
    expect(uint8Equal(afterUd.co, nonG1Snapshot.co)).toBe(true);
    expect(uint8Equal(afterUd.eo, nonG1Snapshot.eo)).toBe(true);

    const afterSp = setSlicePerm(nonG1, 17);
    expect(isPermutationOfRange(afterSp.ep, 0, 12, 0)).toBe(true);
    expect(getSlice(afterSp)).toBe(0);
    expect(getSlicePerm(afterSp)).toBe(17);
    expect(Array.from(afterSp.ep.slice(0, UD_EDGE_COUNT))).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(getUDEdgePerm(afterSp)).toBe(0);
    expect(uint8Equal(afterSp.cp, nonG1Snapshot.cp)).toBe(true);
    expect(uint8Equal(afterSp.co, nonG1Snapshot.co)).toBe(true);
    expect(uint8Equal(afterSp.eo, nonG1Snapshot.eo)).toBe(true);

    expect(cubiesEqual(nonG1, nonG1Snapshot)).toBe(true);
  });
});

describe('T11: G1 subgroup closure under all 10 G1 moves and escape under non-G1 quarter turns', () => {
  it('preserves G1 membership and valid Phase 2 coordinates across solved + 50 seeded random G1 states under all 10 G1_MOVES', () => {
    const rng = createMulberry32(0x11c0de51);
    const g1States: CubieState[] = [createSolvedCube()];

    for (let i = 0; i < 50; i += 1) {
      let state = createSolvedCube();
      const walkLen = 10 + Math.floor(rng() * 16);
      for (let step = 0; step < walkLen; step += 1) {
        const move = G1_MOVES[Math.floor(rng() * G1_MOVES.length)];
        if (move === undefined) {
          throw new Error('Failed to pick G1 move');
        }
        state = applyMove(state, move);
      }
      g1States.push(state);
    }

    expect(g1States).toHaveLength(51);

    for (const state of g1States) {
      expect(isInG1(state)).toBe(true);
      for (const move of G1_MOVES) {
        const next = applyMove(state, move);
        expect(getTwist(next)).toBe(0);
        expect(getFlip(next)).toBe(0);
        expect(getSlice(next)).toBe(0);
        expect(isInG1(next)).toBe(true);

        const p2 = extractPhase2Coords(next);
        expect(Number.isInteger(p2.cp) && p2.cp >= 0 && p2.cp < N_CP).toBe(true);
        expect(Number.isInteger(p2.udep) && p2.udep >= 0 && p2.udep < N_UDEP).toBe(true);
        expect(Number.isInteger(p2.sp) && p2.sp >= 0 && p2.sp < N_SP).toBe(true);
      }
    }
  });

  it('leaves G1 under every one of the 8 non-G1 quarter turns from solved', () => {
    const nonG1QuarterTurns: readonly Move[] = ['R', "R'", 'F', "F'", 'L', "L'", 'B', "B'"];
    const solved = createSolvedCube();

    for (const move of nonG1QuarterTurns) {
      const next = applyMove(solved, move);
      expect(isInG1(next)).toBe(false);
    }
  });
});

describe('T12: Random-state Phase 1 bounds and coordinate round-trips (200 seeded states)', () => {
  it('extracts in-bounds Phase 1 + cp coordinates and round-trips each via set* across 200 seeded random states', () => {
    const rng = createMulberry32(0x2026c12);
    const solved = createSolvedCube();

    for (let i = 0; i < 200; i += 1) {
      const cube = generateRandomStateCube(rng);
      const p1 = extractPhase1Coords(cube);
      const cp = getCornerPerm(cube);

      expect(Number.isInteger(p1.twist) && p1.twist >= 0 && p1.twist < N_TWIST).toBe(true);
      expect(Number.isInteger(p1.flip) && p1.flip >= 0 && p1.flip < N_FLIP).toBe(true);
      expect(Number.isInteger(p1.slice) && p1.slice >= 0 && p1.slice < N_SLICE).toBe(true);
      expect(Number.isInteger(cp) && cp >= 0 && cp < N_CP).toBe(true);

      expect(getTwist(setTwist(solved, p1.twist))).toBe(p1.twist);
      expect(getFlip(setFlip(solved, p1.flip))).toBe(p1.flip);
      expect(getSlice(setSlice(solved, p1.slice))).toBe(p1.slice);
      expect(getCornerPerm(setCornerPerm(solved, cp))).toBe(cp);
    }
  });
});

describe('T13: Negative and boundary RangeError checks', () => {
  it('throws RangeError for all 6 set* functions on out-of-range, non-integer, NaN, and Infinity coordinates', () => {
    const solved = createSolvedCube();
    const cases: readonly (readonly [
      (cube: CubieState, coord: number) => CubieState,
      number,
    ])[] = [
      [setTwist, N_TWIST],
      [setFlip, N_FLIP],
      [setSlice, N_SLICE],
      [setCornerPerm, N_CP],
      [setUDEdgePerm, N_UDEP],
      [setSlicePerm, N_SP],
    ];

    for (const [setter, upperExclusive] of cases) {
      const badValues = [
        -1,
        upperExclusive,
        upperExclusive + 1,
        1.5,
        Number.NaN,
        Number.POSITIVE_INFINITY,
        Number.NEGATIVE_INFINITY,
      ];
      for (const bad of badValues) {
        expect(() => setter(solved, bad)).toThrow(RangeError);
      }
    }
  });

  it('throws RangeError from getUDEdgePerm, getSlicePerm, and extractPhase2Coords on non-G1 states', () => {
    const nonG1States = [
      applyMove(createSolvedCube(), 'F'),
      applyMove(createSolvedCube(), 'R'),
      applyMoves(createSolvedCube(), ['U', 'B', "L'"]),
    ];

    for (const state of nonG1States) {
      expect(() => getUDEdgePerm(state)).toThrow(RangeError);
      expect(() => getSlicePerm(state)).toThrow(RangeError);
      expect(() => extractPhase2Coords(state)).toThrow(RangeError);
    }
  });

  it('throws RangeError from get* functions on corrupted CubieState arrays', () => {
    const solved = createSolvedCube();

    // Wrong array lengths
    const badCoLen: CubieState = { ...cloneCube(solved), co: new Uint8Array(7) };
    const badEoLen: CubieState = { ...cloneCube(solved), eo: new Uint8Array(11) };
    const badCpLen: CubieState = { ...cloneCube(solved), cp: new Uint8Array(7) };
    const badEpLen: CubieState = { ...cloneCube(solved), ep: new Uint8Array(11) };

    expect(() => getTwist(badCoLen)).toThrow(RangeError);
    expect(() => getFlip(badEoLen)).toThrow(RangeError);
    expect(() => getCornerPerm(badCpLen)).toThrow(RangeError);
    expect(() => getSlice(badEpLen)).toThrow(RangeError);
    expect(() => getUDEdgePerm(badEpLen)).toThrow(RangeError);
    expect(() => getSlicePerm(badEpLen)).toThrow(RangeError);
    expect(() => extractPhase1Coords(badCoLen)).toThrow(RangeError);
    expect(() => extractPhase2Coords(badCpLen)).toThrow(RangeError);

    // Out-of-range orientation values
    const badCoVal = cloneCube(solved);
    badCoVal.co[0] = 3;
    expect(() => getTwist(badCoVal)).toThrow(RangeError);

    const badCoLastVal = cloneCube(solved);
    badCoLastVal.co[7] = 3;
    expect(() => getTwist(badCoLastVal)).toThrow(RangeError);

    const badEoVal = cloneCube(solved);
    badEoVal.eo[0] = 2;
    expect(() => getFlip(badEoVal)).toThrow(RangeError);

    const badEoLastVal = cloneCube(solved);
    badEoLastVal.eo[11] = 2;
    expect(() => getFlip(badEoLastVal)).toThrow(RangeError);

    // Out-of-range piece IDs
    const badCpVal = cloneCube(solved);
    badCpVal.cp[0] = 8;
    expect(() => getCornerPerm(badCpVal)).toThrow(RangeError);

    const badEpVal = cloneCube(solved);
    badEpVal.ep[0] = 12;
    expect(() => getSlice(badEpVal)).toThrow(RangeError);
    expect(() => getUDEdgePerm(badEpVal)).toThrow(RangeError);

    // Duplicate piece IDs
    const dupCp = cloneCube(solved);
    dupCp.cp[1] = 0;
    expect(() => getCornerPerm(dupCp)).toThrow(RangeError);

    const dupUdEp = cloneCube(solved);
    dupUdEp.ep[1] = 0;
    expect(() => getUDEdgePerm(dupUdEp)).toThrow(RangeError);

    const dupSliceEp = cloneCube(solved);
    dupSliceEp.ep[9] = 8;
    expect(() => getSlicePerm(dupSliceEp)).toThrow(RangeError);

    // Wrong slice edge count (3 slice edges and 5 slice edges)
    const tooFewSlice = cloneCube(solved);
    tooFewSlice.ep[8] = 0;
    expect(() => getSlice(tooFewSlice)).toThrow(RangeError);

    const tooManySlice = cloneCube(solved);
    tooManySlice.ep[0] = 8;
    expect(() => getSlice(tooManySlice)).toThrow(RangeError);
  });
});

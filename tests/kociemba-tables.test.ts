import { describe, expect, expectTypeOf, it } from 'vitest';
import type { CubieState, Face, Move, Rng } from '../src/core';
import {
  applyMove,
  createSolvedCube,
  FACES,
  generateRandomStateCube,
  getMoveFace,
  invertMove,
} from '../src/core';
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
} from '../src/solvers/kociemba/coords';
import type { KociembaTables } from '../src/solvers/kociemba/tables';
import {
  buildKociembaTables,
  CP_MOVE_SIZE,
  FLIP_MOVE_SIZE,
  getKociembaTables,
  getPhase1Prune,
  getPhase2Prune,
  PRUNE_UNVISITED,
  SLICE_CP_PRUNE_SIZE,
  SLICE_FLIP_PRUNE_SIZE,
  SLICE_MOVE_SIZE,
  SLICE_TWIST_PRUNE_SIZE,
  SLICE_UDEP_PRUNE_SIZE,
  sliceCpIndex,
  sliceFlipIndex,
  sliceTwistIndex,
  sliceUdepIndex,
  SP_MOVE_SIZE,
  TOTAL_TABLES_BYTE_LENGTH,
  TWIST_MOVE_SIZE,
  UDEP_MOVE_SIZE,
} from '../src/solvers/kociemba/tables';

type TableArray = Uint8Array | Uint16Array;

function createMulberry32(seed: number): Rng {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function readAt(arr: TableArray, index: number, label: string): number {
  const value = arr[index];
  if (value === undefined) {
    throw new Error(`Missing ${label}[${String(index)}]`);
  }
  return value;
}

function readMove(moves: readonly Move[], index: number, label: string): Move {
  const move = moves[index];
  if (move === undefined) {
    throw new Error(`Missing ${label}[${String(index)}]`);
  }
  return move;
}

function readNum(arr: readonly number[], index: number, label: string): number {
  const value = arr[index];
  if (value === undefined) {
    throw new Error(`Missing ${label}[${String(index)}]`);
  }
  return value;
}

function findMoveIndex(moves: readonly Move[], target: Move, label: string): number {
  const idx = moves.indexOf(target);
  if (idx < 0) {
    throw new Error(`Move ${target} not found in ${label}`);
  }
  return idx;
}

function typedArraysEqual(a: TableArray, b: TableArray): boolean {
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

function sampleCoordinates(upperExclusive: number, count: number, seed: number): number[] {
  const rng = createMulberry32(seed);
  const picked = new Set<number>([0, 1, 2, upperExclusive - 2, upperExclusive - 1]);
  const targetSize = Math.min(upperExclusive, picked.size + count);
  while (picked.size < targetSize) {
    picked.add(Math.floor(rng() * upperExclusive));
  }
  return Array.from(picked).sort((a, b) => a - b);
}

function assertAllInRange(arr: TableArray, upperExclusive: number, label: string): void {
  for (let i = 0; i < arr.length; i += 1) {
    const val = arr[i];
    if (val === undefined || val >= upperExclusive) {
      throw new Error(
        `${label}[${String(i)}]=${String(val)} out of valid range [0, ${String(upperExclusive - 1)}]`,
      );
    }
  }
}

function verifyMoveTableGroupLaws(
  table: TableArray,
  coordCount: number,
  moves: readonly Move[],
  quarterTurnFaces: readonly Face[],
  halfTurnOnlyFaces: readonly Face[],
  label: string,
): void {
  const numMoves = moves.length;
  const invIndices = moves.map((m) => findMoveIndex(moves, invertMove(m), label));

  // 1. Every move composed with its inverse equals the identity across all coordinates (proves bijection)
  for (let c = 0; c < coordCount; c += 1) {
    const rowBase = c * numMoves;
    for (let m = 0; m < numMoves; m += 1) {
      const next = table[rowBase + m] ?? -1;
      const invM = readNum(invIndices, m, `${label}.invIndices`);
      const back = table[next * numMoves + invM] ?? -1;
      if (back !== c) {
        throw new Error(
          `${label}: move ${readMove(moves, m, label)} + inverse failed at coord ${String(c)} (got ${String(back)})`,
        );
      }
    }
  }

  // 2. Full faces (cw, ccw, half): cw^2 === half, cw^3 === ccw, cw^4 === id, ccw^4 === id, half^2 === id
  for (const face of quarterTurnFaces) {
    const cw = findMoveIndex(moves, face, label);
    const ccw = findMoveIndex(moves, `${face}'`, label);
    const half = findMoveIndex(moves, `${face}2`, label);

    for (let c = 0; c < coordCount; c += 1) {
      const c1 = table[c * numMoves + cw] ?? -1;
      const c2 = table[c1 * numMoves + cw] ?? -1;
      const c3 = table[c2 * numMoves + cw] ?? -1;
      const c4 = table[c3 * numMoves + cw] ?? -1;
      const cHalf = table[c * numMoves + half] ?? -1;
      const cCcw = table[c * numMoves + ccw] ?? -1;
      const cHalf2 = table[cHalf * numMoves + half] ?? -1;

      if (c2 !== cHalf) {
        throw new Error(
          `${label}: ${face}^2 !== ${face}2 at coord ${String(c)} (${String(c2)} !== ${String(cHalf)})`,
        );
      }
      if (c3 !== cCcw) {
        throw new Error(
          `${label}: ${face}^3 !== ${face}' at coord ${String(c)} (${String(c3)} !== ${String(cCcw)})`,
        );
      }
      if (c4 !== c) {
        throw new Error(
          `${label}: ${face}^4 !== identity at coord ${String(c)} (got ${String(c4)})`,
        );
      }
      if (cHalf2 !== c) {
        throw new Error(
          `${label}: ${face}2^2 !== identity at coord ${String(c)} (got ${String(cHalf2)})`,
        );
      }

      const p1 = cCcw;
      const p2 = table[p1 * numMoves + ccw] ?? -1;
      const p3 = table[p2 * numMoves + ccw] ?? -1;
      const p4 = table[p3 * numMoves + ccw] ?? -1;
      if (p2 !== cHalf || p3 !== c1 || p4 !== c) {
        throw new Error(`${label}: ${face}' powers failed at coord ${String(c)}`);
      }
    }
  }

  // 3. Half-turn-only faces (R2, L2, F2, B2 in G1): half^2 === identity
  for (const face of halfTurnOnlyFaces) {
    const half = findMoveIndex(moves, `${face}2`, label);
    for (let c = 0; c < coordCount; c += 1) {
      const c1 = table[c * numMoves + half] ?? -1;
      const c2 = table[c1 * numMoves + half] ?? -1;
      if (c2 !== c) {
        throw new Error(
          `${label}: ${face}2^2 !== identity at coord ${String(c)} (got ${String(c2)})`,
        );
      }
    }
  }
}

interface PruneTableSpec {
  readonly name: string;
  readonly prune: Uint8Array;
  readonly sizeA: number;
  readonly sizeB: number;
  readonly numMoves: number;
  readonly moveA: TableArray;
  readonly moveB: TableArray;
  readonly minMaxDepth: number;
  readonly maxMaxDepth: number;
}

function getPruneSpecs(tables: KociembaTables): readonly PruneTableSpec[] {
  return [
    {
      name: 'sliceTwistPrune',
      prune: tables.sliceTwistPrune,
      sizeA: N_SLICE,
      sizeB: N_TWIST,
      numMoves: N_PHASE1_MOVES,
      moveA: tables.sliceMove,
      moveB: tables.twistMove,
      minMaxDepth: 7,
      maxMaxDepth: 12,
    },
    {
      name: 'sliceFlipPrune',
      prune: tables.sliceFlipPrune,
      sizeA: N_SLICE,
      sizeB: N_FLIP,
      numMoves: N_PHASE1_MOVES,
      moveA: tables.sliceMove,
      moveB: tables.flipMove,
      minMaxDepth: 7,
      maxMaxDepth: 12,
    },
    {
      name: 'sliceCpPrune',
      prune: tables.sliceCpPrune,
      sizeA: N_SP,
      sizeB: N_CP,
      numMoves: N_G1_MOVES,
      moveA: tables.spMove,
      moveB: tables.cpMove,
      minMaxDepth: 10,
      maxMaxDepth: 18,
    },
    {
      name: 'sliceUdepPrune',
      prune: tables.sliceUdepPrune,
      sizeA: N_SP,
      sizeB: N_UDEP,
      numMoves: N_G1_MOVES,
      moveA: tables.spMove,
      moveB: tables.udepMove,
      minMaxDepth: 10,
      maxMaxDepth: 18,
    },
  ];
}

describe('T01: Table layout, size constants, memory footprint, and index/prune helpers', () => {
  it('exports exact size constants, PRUNE_UNVISITED sentinel, and totalByteLength', () => {
    expect(PRUNE_UNVISITED).toBe(0xff);
    expect(TWIST_MOVE_SIZE).toBe(N_TWIST * N_PHASE1_MOVES);
    expect(TWIST_MOVE_SIZE).toBe(39366);
    expect(FLIP_MOVE_SIZE).toBe(N_FLIP * N_PHASE1_MOVES);
    expect(FLIP_MOVE_SIZE).toBe(36864);
    expect(SLICE_MOVE_SIZE).toBe(N_SLICE * N_PHASE1_MOVES);
    expect(SLICE_MOVE_SIZE).toBe(8910);
    expect(SLICE_TWIST_PRUNE_SIZE).toBe(N_SLICE * N_TWIST);
    expect(SLICE_TWIST_PRUNE_SIZE).toBe(1082565);
    expect(SLICE_FLIP_PRUNE_SIZE).toBe(N_SLICE * N_FLIP);
    expect(SLICE_FLIP_PRUNE_SIZE).toBe(1013760);

    expect(CP_MOVE_SIZE).toBe(N_CP * N_G1_MOVES);
    expect(CP_MOVE_SIZE).toBe(403200);
    expect(UDEP_MOVE_SIZE).toBe(N_UDEP * N_G1_MOVES);
    expect(UDEP_MOVE_SIZE).toBe(403200);
    expect(SP_MOVE_SIZE).toBe(N_SP * N_G1_MOVES);
    expect(SP_MOVE_SIZE).toBe(240);
    expect(SLICE_CP_PRUNE_SIZE).toBe(N_SP * N_CP);
    expect(SLICE_CP_PRUNE_SIZE).toBe(967680);
    expect(SLICE_UDEP_PRUNE_SIZE).toBe(N_SP * N_UDEP);
    expect(SLICE_UDEP_PRUNE_SIZE).toBe(967680);

    expect(TOTAL_TABLES_BYTE_LENGTH).toBe(5815005);
  });

  it('allocates exact TypedArray types, element lengths, and byteLengths totaling 5,815,005 bytes', () => {
    const tables = getKociembaTables();

    expectTypeOf<KociembaTables['twistMove']>().toExtend<Uint16Array>();
    expectTypeOf<KociembaTables['flipMove']>().toExtend<Uint16Array>();
    expectTypeOf<KociembaTables['sliceMove']>().toExtend<Uint16Array>();
    expectTypeOf<KociembaTables['sliceTwistPrune']>().toExtend<Uint8Array>();
    expectTypeOf<KociembaTables['sliceFlipPrune']>().toExtend<Uint8Array>();
    expectTypeOf<KociembaTables['cpMove']>().toExtend<Uint16Array>();
    expectTypeOf<KociembaTables['udepMove']>().toExtend<Uint16Array>();
    expectTypeOf<KociembaTables['spMove']>().toExtend<Uint8Array>();
    expectTypeOf<KociembaTables['sliceCpPrune']>().toExtend<Uint8Array>();
    expectTypeOf<KociembaTables['sliceUdepPrune']>().toExtend<Uint8Array>();
    expectTypeOf<KociembaTables['totalByteLength']>().toEqualTypeOf<number>();

    expect(tables.twistMove).toBeInstanceOf(Uint16Array);
    expect(tables.twistMove.length).toBe(TWIST_MOVE_SIZE);
    expect(tables.twistMove.byteLength).toBe(78732);

    expect(tables.flipMove).toBeInstanceOf(Uint16Array);
    expect(tables.flipMove.length).toBe(FLIP_MOVE_SIZE);
    expect(tables.flipMove.byteLength).toBe(73728);

    expect(tables.sliceMove).toBeInstanceOf(Uint16Array);
    expect(tables.sliceMove.length).toBe(SLICE_MOVE_SIZE);
    expect(tables.sliceMove.byteLength).toBe(17820);

    expect(tables.sliceTwistPrune).toBeInstanceOf(Uint8Array);
    expect(tables.sliceTwistPrune.length).toBe(SLICE_TWIST_PRUNE_SIZE);
    expect(tables.sliceTwistPrune.byteLength).toBe(1082565);

    expect(tables.sliceFlipPrune).toBeInstanceOf(Uint8Array);
    expect(tables.sliceFlipPrune.length).toBe(SLICE_FLIP_PRUNE_SIZE);
    expect(tables.sliceFlipPrune.byteLength).toBe(1013760);

    expect(tables.cpMove).toBeInstanceOf(Uint16Array);
    expect(tables.cpMove.length).toBe(CP_MOVE_SIZE);
    expect(tables.cpMove.byteLength).toBe(806400);

    expect(tables.udepMove).toBeInstanceOf(Uint16Array);
    expect(tables.udepMove.length).toBe(UDEP_MOVE_SIZE);
    expect(tables.udepMove.byteLength).toBe(806400);

    expect(tables.spMove).toBeInstanceOf(Uint8Array);
    expect(tables.spMove.length).toBe(SP_MOVE_SIZE);
    expect(tables.spMove.byteLength).toBe(240);

    expect(tables.sliceCpPrune).toBeInstanceOf(Uint8Array);
    expect(tables.sliceCpPrune.length).toBe(SLICE_CP_PRUNE_SIZE);
    expect(tables.sliceCpPrune.byteLength).toBe(967680);

    expect(tables.sliceUdepPrune).toBeInstanceOf(Uint8Array);
    expect(tables.sliceUdepPrune.length).toBe(SLICE_UDEP_PRUNE_SIZE);
    expect(tables.sliceUdepPrune.byteLength).toBe(967680);

    const measuredTotalBytes =
      tables.twistMove.byteLength +
      tables.flipMove.byteLength +
      tables.sliceMove.byteLength +
      tables.sliceTwistPrune.byteLength +
      tables.sliceFlipPrune.byteLength +
      tables.cpMove.byteLength +
      tables.udepMove.byteLength +
      tables.spMove.byteLength +
      tables.sliceCpPrune.byteLength +
      tables.sliceUdepPrune.byteLength;

    expect(measuredTotalBytes).toBe(TOTAL_TABLES_BYTE_LENGTH);
    expect(tables.totalByteLength).toBe(TOTAL_TABLES_BYTE_LENGTH);
  });

  it('computes exact flat row-major indices and max pruning lookups for Phase 1 and Phase 2', () => {
    const tables = getKociembaTables();

    expect(sliceTwistIndex(0, 0)).toBe(0);
    expect(sliceTwistIndex(1, 0)).toBe(N_TWIST);
    expect(sliceTwistIndex(42, 1337)).toBe(42 * N_TWIST + 1337);
    expect(sliceTwistIndex(N_SLICE - 1, N_TWIST - 1)).toBe(SLICE_TWIST_PRUNE_SIZE - 1);

    expect(sliceFlipIndex(0, 0)).toBe(0);
    expect(sliceFlipIndex(1, 0)).toBe(N_FLIP);
    expect(sliceFlipIndex(19, 1025)).toBe(19 * N_FLIP + 1025);
    expect(sliceFlipIndex(N_SLICE - 1, N_FLIP - 1)).toBe(SLICE_FLIP_PRUNE_SIZE - 1);

    expect(sliceCpIndex(0, 0)).toBe(0);
    expect(sliceCpIndex(1, 0)).toBe(N_CP);
    expect(sliceCpIndex(11, 20001)).toBe(11 * N_CP + 20001);
    expect(sliceCpIndex(N_SP - 1, N_CP - 1)).toBe(SLICE_CP_PRUNE_SIZE - 1);

    expect(sliceUdepIndex(0, 0)).toBe(0);
    expect(sliceUdepIndex(1, 0)).toBe(N_UDEP);
    expect(sliceUdepIndex(7, 31415)).toBe(7 * N_UDEP + 31415);
    expect(sliceUdepIndex(N_SP - 1, N_UDEP - 1)).toBe(SLICE_UDEP_PRUNE_SIZE - 1);

    expect(getPhase1Prune(tables, 0, 0, 0)).toBe(0);
    expect(getPhase2Prune(tables, 0, 0, 0)).toBe(0);

    const rng = createMulberry32(0x7ab1e001);
    let sawTwistDominant = false;
    let sawFlipDominant = false;
    for (let i = 0; i < 200; i += 1) {
      const slice = Math.floor(rng() * N_SLICE);
      const twist = Math.floor(rng() * N_TWIST);
      const flip = Math.floor(rng() * N_FLIP);
      const dTwist = readAt(tables.sliceTwistPrune, sliceTwistIndex(slice, twist), 'sliceTwistPrune');
      const dFlip = readAt(tables.sliceFlipPrune, sliceFlipIndex(slice, flip), 'sliceFlipPrune');
      expect(getPhase1Prune(tables, slice, twist, flip)).toBe(Math.max(dTwist, dFlip));
      if (dTwist > dFlip) {
        sawTwistDominant = true;
      }
      if (dFlip > dTwist) {
        sawFlipDominant = true;
      }
    }
    expect(sawTwistDominant).toBe(true);
    expect(sawFlipDominant).toBe(true);

    let sawCpDominant = false;
    let sawUdepDominant = false;
    for (let i = 0; i < 200; i += 1) {
      const sp = Math.floor(rng() * N_SP);
      const cp = Math.floor(rng() * N_CP);
      const udep = Math.floor(rng() * N_UDEP);
      const dCp = readAt(tables.sliceCpPrune, sliceCpIndex(sp, cp), 'sliceCpPrune');
      const dUdep = readAt(tables.sliceUdepPrune, sliceUdepIndex(sp, udep), 'sliceUdepPrune');
      expect(getPhase2Prune(tables, sp, cp, udep)).toBe(Math.max(dCp, dUdep));
      if (dCp > dUdep) {
        sawCpDominant = true;
      }
      if (dUdep > dCp) {
        sawUdepDominant = true;
      }
    }
    expect(sawCpDominant).toBe(true);
    expect(sawUdepDominant).toBe(true);
  });
});

describe('T02: Memoization, deterministic fresh builds, and < 1000ms build latency', () => {
  it('memoizes getKociembaTables(), builds fresh byte-identical instances via buildKociembaTables(), and finishes in < 1000ms', () => {
    // Warm JIT and initialize singleton cache first
    const singletonA = getKociembaTables();
    const singletonB = getKociembaTables();
    expect(singletonB).toBe(singletonA);

    const startMs = performance.now();
    const fresh = buildKociembaTables();
    const elapsedMs = performance.now() - startMs;

    expect(elapsedMs).toBeLessThan(1000);
    expect(Object.is(fresh, singletonA)).toBe(false);
    expect(getKociembaTables()).toBe(singletonA);
    expect(fresh.totalByteLength).toBe(singletonA.totalByteLength);

    const pairs: readonly (readonly [string, TableArray, TableArray])[] = [
      ['twistMove', fresh.twistMove, singletonA.twistMove],
      ['flipMove', fresh.flipMove, singletonA.flipMove],
      ['sliceMove', fresh.sliceMove, singletonA.sliceMove],
      ['sliceTwistPrune', fresh.sliceTwistPrune, singletonA.sliceTwistPrune],
      ['sliceFlipPrune', fresh.sliceFlipPrune, singletonA.sliceFlipPrune],
      ['cpMove', fresh.cpMove, singletonA.cpMove],
      ['udepMove', fresh.udepMove, singletonA.udepMove],
      ['spMove', fresh.spMove, singletonA.spMove],
      ['sliceCpPrune', fresh.sliceCpPrune, singletonA.sliceCpPrune],
      ['sliceUdepPrune', fresh.sliceUdepPrune, singletonA.sliceUdepPrune],
    ];

    for (const [name, a, b] of pairs) {
      expect(Object.is(a, b), `${name} must be a distinct TypedArray instance`).toBe(false);
      expect(a.buffer, `${name} must own a distinct ArrayBuffer`).not.toBe(b.buffer);
      expect(typedArraysEqual(a, b), `${name} must be byte-for-byte identical`).toBe(true);
    }
  });
});

describe('T03: Phase 1 move table agreement against src/core applyMove + coords', () => {
  it('keeps all Phase 1 move table entries in range and exhaustively verifies sliceMove (495 x 18)', () => {
    const tables = getKociembaTables();
    const solved = createSolvedCube();

    assertAllInRange(tables.twistMove, N_TWIST, 'twistMove');
    assertAllInRange(tables.flipMove, N_FLIP, 'flipMove');
    assertAllInRange(tables.sliceMove, N_SLICE, 'sliceMove');

    let checked = 0;
    for (let s = 0; s < N_SLICE; s += 1) {
      const base = setSlice(solved, s);
      const rowBase = s * N_PHASE1_MOVES;
      for (let mIdx = 0; mIdx < N_PHASE1_MOVES; mIdx += 1) {
        const move = readMove(PHASE1_MOVES, mIdx, 'PHASE1_MOVES');
        const expected = getSlice(applyMove(base, move));
        const actual = readAt(tables.sliceMove, rowBase + mIdx, 'sliceMove');
        if (actual !== expected) {
          throw new Error(
            `sliceMove mismatch at slice=${String(s)}, move=${move}: expected ${String(expected)}, got ${String(actual)}`,
          );
        }
        checked += 1;
      }
    }

    expect(checked).toBe(SLICE_MOVE_SIZE);
  });

  it('densely verifies twistMove and flipMove (endpoints + 200 seeded coords x 18 moves) and G1 fixed-point at 0', () => {
    const tables = getKociembaTables();
    const solved = createSolvedCube();

    const twistCoords = sampleCoordinates(N_TWIST, 200, 0x70157001);
    for (const t of twistCoords) {
      const base = setTwist(solved, t);
      const rowBase = t * N_PHASE1_MOVES;
      for (let mIdx = 0; mIdx < N_PHASE1_MOVES; mIdx += 1) {
        const move = readMove(PHASE1_MOVES, mIdx, 'PHASE1_MOVES');
        const expected = getTwist(applyMove(base, move));
        const actual = readAt(tables.twistMove, rowBase + mIdx, 'twistMove');
        if (actual !== expected) {
          throw new Error(
            `twistMove mismatch at twist=${String(t)}, move=${move}: expected ${String(expected)}, got ${String(actual)}`,
          );
        }
      }
    }

    const flipCoords = sampleCoordinates(N_FLIP, 200, 0x7119f002);
    for (const f of flipCoords) {
      const base = setFlip(solved, f);
      const rowBase = f * N_PHASE1_MOVES;
      for (let mIdx = 0; mIdx < N_PHASE1_MOVES; mIdx += 1) {
        const move = readMove(PHASE1_MOVES, mIdx, 'PHASE1_MOVES');
        const expected = getFlip(applyMove(base, move));
        const actual = readAt(tables.flipMove, rowBase + mIdx, 'flipMove');
        if (actual !== expected) {
          throw new Error(
            `flipMove mismatch at flip=${String(f)}, move=${move}: expected ${String(expected)}, got ${String(actual)}`,
          );
        }
      }
    }

    // All 10 G1 moves must map solved coordinate 0 to 0 across twistMove, flipMove, and sliceMove
    for (let g1Idx = 0; g1Idx < N_G1_MOVES; g1Idx += 1) {
      const p1Idx = readNum(G1_MOVE_TO_PHASE1_INDEX, g1Idx, 'G1_MOVE_TO_PHASE1_INDEX');
      expect(readAt(tables.twistMove, p1Idx, 'twistMove')).toBe(0);
      expect(readAt(tables.flipMove, p1Idx, 'flipMove')).toBe(0);
      expect(readAt(tables.sliceMove, p1Idx, 'sliceMove')).toBe(0);
    }

    // All 8 non-G1 quarter turns must move at least one Phase 1 coordinate away from 0
    let nonG1Count = 0;
    for (let p1Idx = 0; p1Idx < N_PHASE1_MOVES; p1Idx += 1) {
      if (readNum(PHASE1_MOVE_TO_G1_INDEX, p1Idx, 'PHASE1_MOVE_TO_G1_INDEX') === -1) {
        nonG1Count += 1;
        const tNext = readAt(tables.twistMove, p1Idx, 'twistMove');
        const fNext = readAt(tables.flipMove, p1Idx, 'flipMove');
        const sNext = readAt(tables.sliceMove, p1Idx, 'sliceMove');
        expect(tNext !== 0 || fNext !== 0 || sNext !== 0).toBe(true);
      }
    }
    expect(nonG1Count).toBe(N_PHASE1_MOVES - N_G1_MOVES);
  });
});

describe('T04: Phase 2 move table agreement against src/core applyMove + coords', () => {
  it('keeps all Phase 2 move table entries in range, exhaustively verifies spMove (24 x 10), and verifies U/D invariance on sp', () => {
    const tables = getKociembaTables();
    const solved = createSolvedCube();

    assertAllInRange(tables.cpMove, N_CP, 'cpMove');
    assertAllInRange(tables.udepMove, N_UDEP, 'udepMove');
    assertAllInRange(tables.spMove, N_SP, 'spMove');

    let checked = 0;
    for (let sp = 0; sp < N_SP; sp += 1) {
      const base = setSlicePerm(solved, sp);
      const rowBase = sp * N_G1_MOVES;
      for (let g1Idx = 0; g1Idx < N_G1_MOVES; g1Idx += 1) {
        const move = readMove(G1_MOVES, g1Idx, 'G1_MOVES');
        const expected = getSlicePerm(applyMove(base, move));
        const actual = readAt(tables.spMove, rowBase + g1Idx, 'spMove');
        if (actual !== expected) {
          throw new Error(
            `spMove mismatch at sp=${String(sp)}, move=${move}: expected ${String(expected)}, got ${String(actual)}`,
          );
        }
        checked += 1;
      }
    }
    expect(checked).toBe(SP_MOVE_SIZE);

    // U/U'/U2/D/D'/D2 fix all 24 sp coordinates
    const udG1Moves: readonly Move[] = ['U', "U'", 'U2', 'D', "D'", 'D2'];
    for (const move of udG1Moves) {
      const g1Idx = findMoveIndex(G1_MOVES, move, 'G1_MOVES');
      for (let sp = 0; sp < N_SP; sp += 1) {
        expect(readAt(tables.spMove, sp * N_G1_MOVES + g1Idx, 'spMove')).toBe(sp);
      }
    }

    // R2/L2/F2/B2 act non-trivially on sp (each moves solved sp=0 away from 0)
    const sliceHalfTurns: readonly Move[] = ['R2', 'L2', 'F2', 'B2'];
    for (const move of sliceHalfTurns) {
      const g1Idx = findMoveIndex(G1_MOVES, move, 'G1_MOVES');
      expect(readAt(tables.spMove, g1Idx, 'spMove')).not.toBe(0);
    }
  });

  it('densely verifies cpMove and udepMove (endpoints + 250 seeded coords x 10 G1 moves)', () => {
    const tables = getKociembaTables();
    const solved = createSolvedCube();

    const cpCoords = sampleCoordinates(N_CP, 250, 0xc9000001);
    for (const cp of cpCoords) {
      const base = setCornerPerm(solved, cp);
      const rowBase = cp * N_G1_MOVES;
      for (let g1Idx = 0; g1Idx < N_G1_MOVES; g1Idx += 1) {
        const move = readMove(G1_MOVES, g1Idx, 'G1_MOVES');
        const expected = getCornerPerm(applyMove(base, move));
        const actual = readAt(tables.cpMove, rowBase + g1Idx, 'cpMove');
        if (actual !== expected) {
          throw new Error(
            `cpMove mismatch at cp=${String(cp)}, move=${move}: expected ${String(expected)}, got ${String(actual)}`,
          );
        }
      }
    }

    const udepCoords = sampleCoordinates(N_UDEP, 250, 0x0de90002);
    for (const udep of udepCoords) {
      const base = setUDEdgePerm(solved, udep);
      const rowBase = udep * N_G1_MOVES;
      for (let g1Idx = 0; g1Idx < N_G1_MOVES; g1Idx += 1) {
        const move = readMove(G1_MOVES, g1Idx, 'G1_MOVES');
        const expected = getUDEdgePerm(applyMove(base, move));
        const actual = readAt(tables.udepMove, rowBase + g1Idx, 'udepMove');
        if (actual !== expected) {
          throw new Error(
            `udepMove mismatch at udep=${String(udep)}, move=${move}: expected ${String(expected)}, got ${String(actual)}`,
          );
        }
      }
    }
  });
});

describe('T05: Exhaustive group algebraic laws across all 6 move tables', () => {
  it('enforces move*inverse=id, quarter^4=id, half^2=id, quarter^2=half, and quarter^3=prime on all Phase 1 move tables', () => {
    const tables = getKociembaTables();

    verifyMoveTableGroupLaws(tables.twistMove, N_TWIST, PHASE1_MOVES, FACES, [], 'twistMove');
    verifyMoveTableGroupLaws(tables.flipMove, N_FLIP, PHASE1_MOVES, FACES, [], 'flipMove');
    verifyMoveTableGroupLaws(tables.sliceMove, N_SLICE, PHASE1_MOVES, FACES, [], 'sliceMove');
  });

  it('enforces move*inverse=id, quarter^4=id, half^2=id, quarter^2=half, and quarter^3=prime on all Phase 2 move tables', () => {
    const tables = getKociembaTables();
    const g1QuarterFaces: readonly Face[] = ['U', 'D'];
    const g1HalfOnlyFaces: readonly Face[] = ['R', 'L', 'F', 'B'];

    verifyMoveTableGroupLaws(
      tables.cpMove,
      N_CP,
      G1_MOVES,
      g1QuarterFaces,
      g1HalfOnlyFaces,
      'cpMove',
    );
    verifyMoveTableGroupLaws(
      tables.udepMove,
      N_UDEP,
      G1_MOVES,
      g1QuarterFaces,
      g1HalfOnlyFaces,
      'udepMove',
    );
    verifyMoveTableGroupLaws(
      tables.spMove,
      N_SP,
      G1_MOVES,
      g1QuarterFaces,
      g1HalfOnlyFaces,
      'spMove',
    );
  });
});

describe('T06: Pruning table completeness, root distance, depth-1 exact count, and depth bounds', () => {
  it('verifies zero unvisited entries, unique root at index 0, exact depth-1 neighbor count, and valid max depths', () => {
    const tables = getKociembaTables();

    for (const spec of getPruneSpecs(tables)) {
      const { name, prune, sizeA, sizeB, numMoves, moveA, moveB, minMaxDepth, maxMaxDepth } = spec;
      const totalStates = sizeA * sizeB;
      expect(prune.length, `${name} length`).toBe(totalStates);
      expect(readAt(prune, 0, name), `${name}[0]`).toBe(0);

      // Unique non-zero 1-move neighbors from root (0, 0)
      const rootNeighbors = new Set<number>();
      for (let m = 0; m < numMoves; m += 1) {
        const nextA = readAt(moveA, m, `${name}.moveA`);
        const nextB = readAt(moveB, m, `${name}.moveB`);
        const nextIdx = nextA * sizeB + nextB;
        if (nextIdx !== 0) {
          rootNeighbors.add(nextIdx);
        }
      }

      const histogram = new Uint32Array(32);
      let maxDepth = 0;
      let depth1Count = 0;

      for (let i = 0; i < totalStates; i += 1) {
        const d = prune[i];
        if (d === undefined || d >= PRUNE_UNVISITED) {
          throw new Error(`${name}: unvisited sentinel at index ${String(i)} (${String(d)})`);
        }
        if (i > 0 && d === 0) {
          throw new Error(`${name}: unexpected distance 0 at non-root index ${String(i)}`);
        }
        if (d > maxDepth) {
          maxDepth = d;
        }
        if (d === 1) {
          depth1Count += 1;
        }
        if (d < histogram.length) {
          histogram[d] = (histogram[d] ?? 0) + 1;
        }
      }

      expect(depth1Count, `${name} depth-1 count`).toBe(rootNeighbors.size);
      for (const idx of rootNeighbors) {
        expect(readAt(prune, idx, name), `${name} root neighbor ${String(idx)}`).toBe(1);
      }

      expect(maxDepth, `${name} maxDepth lower bound`).toBeGreaterThanOrEqual(minMaxDepth);
      expect(maxDepth, `${name} maxDepth upper bound`).toBeLessThanOrEqual(maxMaxDepth);

      // Every depth in 0..maxDepth must be non-empty and histogram must sum to totalStates
      let histogramSum = 0;
      for (let d = 0; d <= maxDepth; d += 1) {
        const count = histogram[d] ?? 0;
        expect(count, `${name} depth ${String(d)} count`).toBeGreaterThan(0);
        histogramSum += count;
      }
      expect(histogramSum, `${name} histogram sum`).toBe(totalStates);
    }
  });
});

describe('T07: Exhaustive Bellman-Ford BFS shortest-path exactness across all 4,031,685 entries', () => {
  it('proves |prune[next] - prune[curr]| <= 1 and min_m prune[next] === prune[curr] - 1 for every non-zero state', () => {
    const tables = getKociembaTables();
    let totalVerified = 0;

    for (const spec of getPruneSpecs(tables)) {
      const { name, prune, sizeA, sizeB, numMoves, moveA, moveB } = spec;

      for (let a = 0; a < sizeA; a += 1) {
        const aMoveBase = a * numMoves;
        const rowBase = a * sizeB;

        for (let b = 0; b < sizeB; b += 1) {
          const idx = rowBase + b;
          const d = prune[idx] ?? PRUNE_UNVISITED;
          if (idx === 0) {
            if (d !== 0) {
              throw new Error(`${name}: root index 0 must have distance 0, got ${String(d)}`);
            }
          } else if (d === 0 || d >= PRUNE_UNVISITED) {
            throw new Error(
              `${name}: invalid distance ${String(d)} at (${String(a)}, ${String(b)})`,
            );
          }

          const bMoveBase = b * numMoves;
          let minNeighbor = PRUNE_UNVISITED;
          for (let m = 0; m < numMoves; m += 1) {
            const nextA = moveA[aMoveBase + m] ?? 0;
            const nextB = moveB[bMoveBase + m] ?? 0;
            const nextD = prune[nextA * sizeB + nextB] ?? PRUNE_UNVISITED;
            const diff = nextD - d;
            if (diff < -1 || diff > 1) {
              throw new Error(
                `${name}: 1-step Lipschitz violated at (${String(a)}, ${String(b)}) move ${String(m)}: d=${String(d)}, nextD=${String(nextD)}`,
              );
            }
            if (nextD < minNeighbor) {
              minNeighbor = nextD;
            }
          }

          if (idx > 0 && minNeighbor !== d - 1) {
            throw new Error(
              `${name}: exact predecessor descent violated at (${String(a)}, ${String(b)}): d=${String(d)}, minNeighbor=${String(minNeighbor)}`,
            );
          }
          totalVerified += 1;
        }
      }
    }

    expect(totalVerified).toBe(
      SLICE_TWIST_PRUNE_SIZE + SLICE_FLIP_PRUNE_SIZE + SLICE_CP_PRUNE_SIZE + SLICE_UDEP_PRUNE_SIZE,
    );
    expect(totalVerified).toBe(4031685);
  });
});

describe('T08: End-to-end CubieState heuristic admissibility across depths 0..5', () => {
  it('enforces Phase 1 admissibility for exhaustive d=0..2 and seeded d=3..5 with exact d=1 G1 separation', () => {
    const tables = getKociembaTables();
    const solved = createSolvedCube();

    // d = 0
    const p1Solved = extractPhase1Coords(solved);
    expect(getPhase1Prune(tables, p1Solved.slice, p1Solved.twist, p1Solved.flip)).toBe(0);

    // d = 1 (exhaustive across all 18 moves)
    let g1Count = 0;
    let nonG1Count = 0;
    for (let mIdx = 0; mIdx < N_PHASE1_MOVES; mIdx += 1) {
      const move = readMove(PHASE1_MOVES, mIdx, 'PHASE1_MOVES');
      const state = applyMove(solved, move);
      const p1 = extractPhase1Coords(state);
      const h = getPhase1Prune(tables, p1.slice, p1.twist, p1.flip);
      const isG1Move = readNum(PHASE1_MOVE_TO_G1_INDEX, mIdx, 'PHASE1_MOVE_TO_G1_INDEX') !== -1;

      if (isG1Move) {
        g1Count += 1;
        expect(isInG1(state)).toBe(true);
        expect(h).toBe(0);
      } else {
        nonG1Count += 1;
        expect(isInG1(state)).toBe(false);
        expect(h).toBe(1);
      }
    }
    expect(g1Count).toBe(10);
    expect(nonG1Count).toBe(8);

    // d = 2 (exhaustive 18 x 18 = 324 states)
    let maxHAtD2 = 0;
    for (const m1 of PHASE1_MOVES) {
      const s1 = applyMove(solved, m1);
      for (const m2 of PHASE1_MOVES) {
        const s2 = applyMove(s1, m2);
        const p1 = extractPhase1Coords(s2);
        const h = getPhase1Prune(tables, p1.slice, p1.twist, p1.flip);
        expect(h).toBeLessThanOrEqual(2);
        if (h > maxHAtD2) {
          maxHAtD2 = h;
        }
      }
    }
    expect(maxHAtD2).toBe(2);

    // d = 3, 4, 5 (120 seeded non-repeating-face walks per depth)
    const rng = createMulberry32(0x1ad10008);
    for (const depth of [3, 4, 5] as const) {
      let maxObserved = 0;
      for (let trial = 0; trial < 120; trial += 1) {
        let state: CubieState = solved;
        let lastFace: Face | null = null;
        for (let step = 0; step < depth; step += 1) {
          let move = readMove(
            PHASE1_MOVES,
            Math.floor(rng() * N_PHASE1_MOVES),
            'PHASE1_MOVES',
          );
          while (getMoveFace(move) === lastFace) {
            move = readMove(
              PHASE1_MOVES,
              Math.floor(rng() * N_PHASE1_MOVES),
              'PHASE1_MOVES',
            );
          }
          lastFace = getMoveFace(move);
          state = applyMove(state, move);
        }
        const p1 = extractPhase1Coords(state);
        const h = getPhase1Prune(tables, p1.slice, p1.twist, p1.flip);
        expect(h).toBeGreaterThanOrEqual(0);
        expect(h).toBeLessThanOrEqual(depth);
        if (h > maxObserved) {
          maxObserved = h;
        }
      }
      expect(maxObserved).toBeGreaterThanOrEqual(2);
    }
  });

  it('enforces Phase 2 admissibility for exhaustive d=0..3 and seeded d=4..5 with exact d=1 === 1 for all 10 G1 moves', () => {
    const tables = getKociembaTables();
    const solved = createSolvedCube();

    // d = 0
    const p2Solved = extractPhase2Coords(solved);
    expect(getPhase2Prune(tables, p2Solved.sp, p2Solved.cp, p2Solved.udep)).toBe(0);

    // d = 1 (exhaustive across all 10 G1 moves)
    for (const move of G1_MOVES) {
      const state = applyMove(solved, move);
      const p2 = extractPhase2Coords(state);
      expect(getPhase2Prune(tables, p2.sp, p2.cp, p2.udep)).toBe(1);
    }

    // d = 2 (exhaustive 10 x 10 = 100 G1 states)
    let maxHAtD2 = 0;
    for (const m1 of G1_MOVES) {
      const s1 = applyMove(solved, m1);
      for (const m2 of G1_MOVES) {
        const s2 = applyMove(s1, m2);
        const p2 = extractPhase2Coords(s2);
        const h = getPhase2Prune(tables, p2.sp, p2.cp, p2.udep);
        expect(h).toBeLessThanOrEqual(2);
        if (h > maxHAtD2) {
          maxHAtD2 = h;
        }
      }
    }
    expect(maxHAtD2).toBe(2);

    // d = 3 (exhaustive 10 x 10 x 10 = 1,000 G1 states)
    let maxHAtD3 = 0;
    for (const m1 of G1_MOVES) {
      const s1 = applyMove(solved, m1);
      for (const m2 of G1_MOVES) {
        const s2 = applyMove(s1, m2);
        for (const m3 of G1_MOVES) {
          const s3 = applyMove(s2, m3);
          const p2 = extractPhase2Coords(s3);
          const h = getPhase2Prune(tables, p2.sp, p2.cp, p2.udep);
          expect(h).toBeLessThanOrEqual(3);
          if (h > maxHAtD3) {
            maxHAtD3 = h;
          }
        }
      }
    }
    expect(maxHAtD3).toBe(3);

    // d = 4, 5 (150 seeded non-repeating-face G1 walks per depth)
    const rng = createMulberry32(0x2ad20008);
    for (const depth of [4, 5] as const) {
      let maxObserved = 0;
      for (let trial = 0; trial < 150; trial += 1) {
        let state: CubieState = solved;
        let lastFace: Face | null = null;
        for (let step = 0; step < depth; step += 1) {
          let move = readMove(G1_MOVES, Math.floor(rng() * N_G1_MOVES), 'G1_MOVES');
          while (getMoveFace(move) === lastFace) {
            move = readMove(G1_MOVES, Math.floor(rng() * N_G1_MOVES), 'G1_MOVES');
          }
          lastFace = getMoveFace(move);
          state = applyMove(state, move);
        }
        const p2 = extractPhase2Coords(state);
        const h = getPhase2Prune(tables, p2.sp, p2.cp, p2.udep);
        expect(h).toBeGreaterThanOrEqual(0);
        expect(h).toBeLessThanOrEqual(depth);
        if (h > maxObserved) {
          maxObserved = h;
        }
      }
      expect(maxObserved).toBeGreaterThanOrEqual(3);
    }
  });
});

describe('T09: Multi-step move-table trajectory parity against CubieState', () => {
  it('matches extractPhase1Coords at every step across 50 random-state cubes x 20 random Phase 1 moves', () => {
    const tables = getKociembaTables();
    const rng = createMulberry32(0x9a1e0009);
    let stepsChecked = 0;

    for (let trial = 0; trial < 50; trial += 1) {
      let cube = generateRandomStateCube(rng);
      const initial = extractPhase1Coords(cube);
      let twist = initial.twist;
      let flip = initial.flip;
      let slice = initial.slice;

      for (let step = 0; step < 20; step += 1) {
        const mIdx = Math.floor(rng() * N_PHASE1_MOVES);
        const move = readMove(PHASE1_MOVES, mIdx, 'PHASE1_MOVES');

        twist = readAt(tables.twistMove, twist * N_PHASE1_MOVES + mIdx, 'twistMove');
        flip = readAt(tables.flipMove, flip * N_PHASE1_MOVES + mIdx, 'flipMove');
        slice = readAt(tables.sliceMove, slice * N_PHASE1_MOVES + mIdx, 'sliceMove');

        cube = applyMove(cube, move);
        const actual = extractPhase1Coords(cube);

        if (twist !== actual.twist || flip !== actual.flip || slice !== actual.slice) {
          throw new Error(
            `Phase 1 trajectory drift at trial=${String(trial)}, step=${String(step)}, move=${move}: ` +
              `table=(${String(twist)},${String(flip)},${String(slice)}) vs ` +
              `core=(${String(actual.twist)},${String(actual.flip)},${String(actual.slice)})`,
          );
        }
        stepsChecked += 1;
      }
    }

    expect(stepsChecked).toBe(1000);
  });

  it('matches extractPhase2Coords at every step across 50 random G1 cubes x 20 random G1 moves', () => {
    const tables = getKociembaTables();
    const rng = createMulberry32(0x9a2e0009);
    const solved = createSolvedCube();
    let stepsChecked = 0;

    for (let trial = 0; trial < 50; trial += 1) {
      let cube: CubieState = solved;
      for (let scrambleStep = 0; scrambleStep < 25; scrambleStep += 1) {
        const move = readMove(G1_MOVES, Math.floor(rng() * N_G1_MOVES), 'G1_MOVES');
        cube = applyMove(cube, move);
      }
      expect(isInG1(cube)).toBe(true);

      const initial = extractPhase2Coords(cube);
      let cp = initial.cp;
      let udep = initial.udep;
      let sp = initial.sp;

      for (let step = 0; step < 20; step += 1) {
        const g1Idx = Math.floor(rng() * N_G1_MOVES);
        const move = readMove(G1_MOVES, g1Idx, 'G1_MOVES');

        cp = readAt(tables.cpMove, cp * N_G1_MOVES + g1Idx, 'cpMove');
        udep = readAt(tables.udepMove, udep * N_G1_MOVES + g1Idx, 'udepMove');
        sp = readAt(tables.spMove, sp * N_G1_MOVES + g1Idx, 'spMove');

        cube = applyMove(cube, move);
        const actual = extractPhase2Coords(cube);

        if (cp !== actual.cp || udep !== actual.udep || sp !== actual.sp) {
          throw new Error(
            `Phase 2 trajectory drift at trial=${String(trial)}, step=${String(step)}, move=${move}: ` +
              `table=(${String(cp)},${String(udep)},${String(sp)}) vs ` +
              `core=(${String(actual.cp)},${String(actual.udep)},${String(actual.sp)})`,
          );
        }
        stepsChecked += 1;
      }
    }

    expect(stepsChecked).toBe(1000);
  });
});

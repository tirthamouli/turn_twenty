import type { CubieState, Move } from '../../core';
import { ALL_MOVES, cloneCube } from '../../core';

export const N_TWIST = 2187;
export const N_FLIP = 2048;
export const N_SLICE = 495;
export const N_CP = 40320;
export const N_UDEP = 40320;
export const N_SP = 24;

export const N_PHASE1_MOVES = 18;
export const N_G1_MOVES = 10;

export const SLICE_EDGE_START = 8;
export const SLICE_EDGE_COUNT = 4;
export const UD_EDGE_COUNT = 8;

const CORNER_COUNT = 8;
const EDGE_COUNT = 12;
const BINOM_STRIDE = SLICE_EDGE_COUNT + 1;

export const PHASE1_MOVES: readonly Move[] = ALL_MOVES;

export const G1_MOVES = [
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
] as const satisfies readonly Move[];

export const G1_MOVE_TO_PHASE1_INDEX: readonly number[] = [0, 1, 2, 9, 10, 11, 5, 14, 8, 17];

export const PHASE1_MOVE_TO_G1_INDEX: readonly number[] = [
  0, 1, 2, -1, -1, 6, -1, -1, 8, 3, 4, 5, -1, -1, 7, -1, -1, 9,
];

export interface Phase1Coords {
  readonly twist: number;
  readonly flip: number;
  readonly slice: number;
}

export interface Phase2Coords {
  readonly cp: number;
  readonly udep: number;
  readonly sp: number;
}

const BINOM_TABLE = new Uint16Array(EDGE_COUNT * BINOM_STRIDE);

for (let n = 0; n < EDGE_COUNT; n += 1) {
  BINOM_TABLE[n * BINOM_STRIDE] = 1;
  for (let k = 1; k <= SLICE_EDGE_COUNT; k += 1) {
    if (n < k) {
      BINOM_TABLE[n * BINOM_STRIDE + k] = 0;
    } else if (n === k) {
      BINOM_TABLE[n * BINOM_STRIDE + k] = 1;
    } else {
      const prevA = BINOM_TABLE[(n - 1) * BINOM_STRIDE + (k - 1)] ?? 0;
      const prevB = BINOM_TABLE[(n - 1) * BINOM_STRIDE + k] ?? 0;
      BINOM_TABLE[n * BINOM_STRIDE + k] = prevA + prevB;
    }
  }
}

const SCRATCH_DIGITS = new Uint8Array(UD_EDGE_COUNT);
const SCRATCH_POOL = new Uint8Array(UD_EDGE_COUNT);

function readRequired(arr: Uint8Array, index: number, label: string): number {
  const value = arr[index];
  if (value === undefined) {
    throw new RangeError(`Missing ${label}[${String(index)}]`);
  }
  return value;
}

function binomial(n: number, k: number): number {
  if (n < k || k < 0 || n >= EDGE_COUNT || k > SLICE_EDGE_COUNT) {
    return 0;
  }
  return BINOM_TABLE[n * BINOM_STRIDE + k] ?? 0;
}

function assertArrayLength(arr: Uint8Array, expected: number, label: string): void {
  if (arr.length !== expected) {
    throw new RangeError(
      `Invalid ${label} length: expected ${String(expected)}, received ${String(arr.length)}`,
    );
  }
}

function assertCoordInRange(coord: number, upperExclusive: number, label: string): void {
  if (!Number.isInteger(coord) || coord < 0 || coord >= upperExclusive) {
    throw new RangeError(
      `Invalid ${label} coordinate: expected integer in [0, ${String(upperExclusive - 1)}], received ${String(coord)}`,
    );
  }
}

function isPermutationOfRange(
  arr: Uint8Array,
  start: number,
  length: number,
  minValue: number,
): boolean {
  let seenMask = 0;
  for (let i = 0; i < length; i += 1) {
    const val = arr[start + i];
    if (val === undefined || !Number.isInteger(val)) {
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

function assertPermutationOfRange(
  arr: Uint8Array,
  start: number,
  length: number,
  minValue: number,
  label: string,
): void {
  if (!isPermutationOfRange(arr, start, length, minValue)) {
    throw new RangeError(
      `Invalid ${label}: expected a permutation of [${String(minValue)}..${String(minValue + length - 1)}]`,
    );
  }
}

function getPermRank(
  arr: Uint8Array,
  start: number,
  length: number,
  minValue: number,
  label: string,
): number {
  assertPermutationOfRange(arr, start, length, minValue, label);

  let rank = 0;
  for (let i = 0; i < length; i += 1) {
    const val = readRequired(arr, start + i, label);
    let smaller = 0;
    for (let j = i + 1; j < length; j += 1) {
      if (readRequired(arr, start + j, label) < val) {
        smaller += 1;
      }
    }
    rank = rank * (length - i) + smaller;
  }
  return rank;
}

function setPermFromRank(
  rank: number,
  target: Uint8Array,
  start: number,
  length: number,
  minValue: number,
): void {
  let rem = rank;
  for (let i = length - 1; i >= 0; i -= 1) {
    const base = length - i;
    SCRATCH_DIGITS[i] = rem % base;
    rem = Math.floor(rem / base);
  }

  for (let i = 0; i < length; i += 1) {
    SCRATCH_POOL[i] = minValue + i;
  }

  let poolLen = length;
  for (let i = 0; i < length; i += 1) {
    const pick = readRequired(SCRATCH_DIGITS, i, 'digits');
    target[start + i] = readRequired(SCRATCH_POOL, pick, 'pool');
    poolLen -= 1;
    for (let j = pick; j < poolLen; j += 1) {
      SCRATCH_POOL[j] = readRequired(SCRATCH_POOL, j + 1, 'pool');
    }
  }
}

export function getTwist(cube: CubieState): number {
  assertArrayLength(cube.co, CORNER_COUNT, 'co');

  let twist = 0;
  for (let i = 0; i < CORNER_COUNT - 1; i += 1) {
    const ori = readRequired(cube.co, i, 'co');
    if (!Number.isInteger(ori) || ori < 0 || ori > 2) {
      throw new RangeError(
        `Invalid co[${String(i)}]: expected integer in 0..2, received ${String(ori)}`,
      );
    }
    twist = twist * 3 + ori;
  }

  const lastOri = readRequired(cube.co, CORNER_COUNT - 1, 'co');
  if (!Number.isInteger(lastOri) || lastOri < 0 || lastOri > 2) {
    throw new RangeError(
      `Invalid co[${String(CORNER_COUNT - 1)}]: expected integer in 0..2, received ${String(lastOri)}`,
    );
  }

  return twist;
}

export function setTwist(cube: CubieState, twist: number): CubieState {
  assertCoordInRange(twist, N_TWIST, 'twist');
  assertArrayLength(cube.co, CORNER_COUNT, 'co');

  const next = cloneCube(cube);
  let rem = twist;
  let parity = 0;
  for (let i = CORNER_COUNT - 2; i >= 0; i -= 1) {
    const ori = rem % 3;
    next.co[i] = ori;
    parity += ori;
    rem = Math.floor(rem / 3);
  }
  next.co[CORNER_COUNT - 1] = (3 - (parity % 3)) % 3;
  return next;
}

export function getFlip(cube: CubieState): number {
  assertArrayLength(cube.eo, EDGE_COUNT, 'eo');

  let flip = 0;
  for (let i = 0; i < EDGE_COUNT - 1; i += 1) {
    const ori = readRequired(cube.eo, i, 'eo');
    if (!Number.isInteger(ori) || ori < 0 || ori > 1) {
      throw new RangeError(
        `Invalid eo[${String(i)}]: expected integer in 0..1, received ${String(ori)}`,
      );
    }
    flip = (flip << 1) | ori;
  }

  const lastOri = readRequired(cube.eo, EDGE_COUNT - 1, 'eo');
  if (!Number.isInteger(lastOri) || lastOri < 0 || lastOri > 1) {
    throw new RangeError(
      `Invalid eo[${String(EDGE_COUNT - 1)}]: expected integer in 0..1, received ${String(lastOri)}`,
    );
  }

  return flip;
}

export function setFlip(cube: CubieState, flip: number): CubieState {
  assertCoordInRange(flip, N_FLIP, 'flip');
  assertArrayLength(cube.eo, EDGE_COUNT, 'eo');

  const next = cloneCube(cube);
  let rem = flip;
  let parity = 0;
  for (let i = EDGE_COUNT - 2; i >= 0; i -= 1) {
    const ori = rem & 1;
    next.eo[i] = ori;
    parity ^= ori;
    rem >>>= 1;
  }
  next.eo[EDGE_COUNT - 1] = parity;
  return next;
}

export function getSlice(cube: CubieState): number {
  assertArrayLength(cube.ep, EDGE_COUNT, 'ep');

  let rank = 0;
  let k = 0;
  for (let p = 0; p < EDGE_COUNT; p += 1) {
    const slot = EDGE_COUNT - 1 - p;
    const edge = readRequired(cube.ep, slot, 'ep');
    if (!Number.isInteger(edge) || edge < 0 || edge >= EDGE_COUNT) {
      throw new RangeError(
        `Invalid ep[${String(slot)}]: expected integer in 0..11, received ${String(edge)}`,
      );
    }
    if (edge >= SLICE_EDGE_START) {
      k += 1;
      if (k > SLICE_EDGE_COUNT) {
        throw new RangeError(
          `Invalid slice edge count: found more than ${String(SLICE_EDGE_COUNT)} slice edges`,
        );
      }
      rank += binomial(p, k);
    }
  }

  if (k !== SLICE_EDGE_COUNT) {
    throw new RangeError(
      `Invalid slice edge count: expected ${String(SLICE_EDGE_COUNT)}, found ${String(k)}`,
    );
  }

  return rank;
}

export function setSlice(cube: CubieState, slice: number): CubieState {
  assertCoordInRange(slice, N_SLICE, 'slice');
  assertArrayLength(cube.ep, EDGE_COUNT, 'ep');

  const next = cloneCube(cube);
  let sliceMask = 0;
  let rem = slice;
  let k = SLICE_EDGE_COUNT;

  for (let p = EDGE_COUNT - 1; p >= 0 && k > 0; p -= 1) {
    const c = binomial(p, k);
    if (rem >= c) {
      rem -= c;
      const slot = EDGE_COUNT - 1 - p;
      sliceMask |= 1 << slot;
      k -= 1;
    }
  }

  let nextUdEdge = 0;
  let nextSliceEdge = SLICE_EDGE_START;
  for (let slot = 0; slot < EDGE_COUNT; slot += 1) {
    if ((sliceMask & (1 << slot)) !== 0) {
      next.ep[slot] = nextSliceEdge;
      nextSliceEdge += 1;
    } else {
      next.ep[slot] = nextUdEdge;
      nextUdEdge += 1;
    }
  }

  return next;
}

export function getCornerPerm(cube: CubieState): number {
  assertArrayLength(cube.cp, CORNER_COUNT, 'cp');
  return getPermRank(cube.cp, 0, CORNER_COUNT, 0, 'cp');
}

export function setCornerPerm(cube: CubieState, cp: number): CubieState {
  assertCoordInRange(cp, N_CP, 'cp');
  assertArrayLength(cube.cp, CORNER_COUNT, 'cp');

  const next = cloneCube(cube);
  setPermFromRank(cp, next.cp, 0, CORNER_COUNT, 0);
  return next;
}

export function getUDEdgePerm(cube: CubieState): number {
  assertArrayLength(cube.ep, EDGE_COUNT, 'ep');
  return getPermRank(cube.ep, 0, UD_EDGE_COUNT, 0, 'ep[0..7]');
}

export function setUDEdgePerm(cube: CubieState, udep: number): CubieState {
  assertCoordInRange(udep, N_UDEP, 'udep');
  assertArrayLength(cube.ep, EDGE_COUNT, 'ep');

  const next = cloneCube(cube);
  setPermFromRank(udep, next.ep, 0, UD_EDGE_COUNT, 0);

  if (!isPermutationOfRange(cube.ep, SLICE_EDGE_START, SLICE_EDGE_COUNT, SLICE_EDGE_START)) {
    for (let i = 0; i < SLICE_EDGE_COUNT; i += 1) {
      next.ep[SLICE_EDGE_START + i] = SLICE_EDGE_START + i;
    }
  }

  return next;
}

export function getSlicePerm(cube: CubieState): number {
  assertArrayLength(cube.ep, EDGE_COUNT, 'ep');
  return getPermRank(cube.ep, SLICE_EDGE_START, SLICE_EDGE_COUNT, SLICE_EDGE_START, 'ep[8..11]');
}

export function setSlicePerm(cube: CubieState, sp: number): CubieState {
  assertCoordInRange(sp, N_SP, 'sp');
  assertArrayLength(cube.ep, EDGE_COUNT, 'ep');

  const next = cloneCube(cube);
  setPermFromRank(sp, next.ep, SLICE_EDGE_START, SLICE_EDGE_COUNT, SLICE_EDGE_START);

  if (!isPermutationOfRange(cube.ep, 0, UD_EDGE_COUNT, 0)) {
    for (let i = 0; i < UD_EDGE_COUNT; i += 1) {
      next.ep[i] = i;
    }
  }

  return next;
}

export function isInG1(cube: CubieState): boolean {
  return getTwist(cube) === 0 && getFlip(cube) === 0 && getSlice(cube) === 0;
}

export function extractPhase1Coords(cube: CubieState): Phase1Coords {
  return {
    twist: getTwist(cube),
    flip: getFlip(cube),
    slice: getSlice(cube),
  };
}

export function extractPhase2Coords(cube: CubieState): Phase2Coords {
  return {
    cp: getCornerPerm(cube),
    udep: getUDEdgePerm(cube),
    sp: getSlicePerm(cube),
  };
}

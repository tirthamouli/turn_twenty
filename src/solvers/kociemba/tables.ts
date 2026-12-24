import { MOVE_PERMUTATIONS } from '../../core';
import {
  G1_MOVES,
  N_CP,
  N_FLIP,
  N_G1_MOVES,
  N_PHASE1_MOVES,
  N_SLICE,
  N_SP,
  N_TWIST,
  N_UDEP,
  PHASE1_MOVES,
  SLICE_EDGE_COUNT,
  SLICE_EDGE_START,
  UD_EDGE_COUNT,
} from './coords';

const CORNER_COUNT = 8;
const EDGE_COUNT = 12;
const BINOM_STRIDE = SLICE_EDGE_COUNT + 1;

export const PRUNE_UNVISITED = 0xff;

export const TWIST_MOVE_SIZE = N_TWIST * N_PHASE1_MOVES;
export const FLIP_MOVE_SIZE = N_FLIP * N_PHASE1_MOVES;
export const SLICE_MOVE_SIZE = N_SLICE * N_PHASE1_MOVES;
export const SLICE_TWIST_PRUNE_SIZE = N_SLICE * N_TWIST;
export const SLICE_FLIP_PRUNE_SIZE = N_SLICE * N_FLIP;

export const CP_MOVE_SIZE = N_CP * N_G1_MOVES;
export const UDEP_MOVE_SIZE = N_UDEP * N_G1_MOVES;
export const SP_MOVE_SIZE = N_SP * N_G1_MOVES;
export const SLICE_CP_PRUNE_SIZE = N_SP * N_CP;
export const SLICE_UDEP_PRUNE_SIZE = N_SP * N_UDEP;

export const TOTAL_TABLES_BYTE_LENGTH =
  TWIST_MOVE_SIZE * Uint16Array.BYTES_PER_ELEMENT +
  FLIP_MOVE_SIZE * Uint16Array.BYTES_PER_ELEMENT +
  SLICE_MOVE_SIZE * Uint16Array.BYTES_PER_ELEMENT +
  SLICE_TWIST_PRUNE_SIZE * Uint8Array.BYTES_PER_ELEMENT +
  SLICE_FLIP_PRUNE_SIZE * Uint8Array.BYTES_PER_ELEMENT +
  CP_MOVE_SIZE * Uint16Array.BYTES_PER_ELEMENT +
  UDEP_MOVE_SIZE * Uint16Array.BYTES_PER_ELEMENT +
  SP_MOVE_SIZE * Uint8Array.BYTES_PER_ELEMENT +
  SLICE_CP_PRUNE_SIZE * Uint8Array.BYTES_PER_ELEMENT +
  SLICE_UDEP_PRUNE_SIZE * Uint8Array.BYTES_PER_ELEMENT;

export interface KociembaTables {
  readonly twistMove: Uint16Array;
  readonly flipMove: Uint16Array;
  readonly sliceMove: Uint16Array;
  readonly sliceTwistPrune: Uint8Array;
  readonly sliceFlipPrune: Uint8Array;
  readonly cpMove: Uint16Array;
  readonly udepMove: Uint16Array;
  readonly spMove: Uint8Array;
  readonly sliceCpPrune: Uint8Array;
  readonly sliceUdepPrune: Uint8Array;
  readonly totalByteLength: number;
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

export function sliceTwistIndex(slice: number, twist: number): number {
  return slice * N_TWIST + twist;
}

export function sliceFlipIndex(slice: number, flip: number): number {
  return slice * N_FLIP + flip;
}

export function sliceCpIndex(sp: number, cp: number): number {
  return sp * N_CP + cp;
}

export function sliceUdepIndex(sp: number, udep: number): number {
  return sp * N_UDEP + udep;
}

export function getPhase1Prune(
  tables: KociembaTables,
  slice: number,
  twist: number,
  flip: number,
): number {
  const twistDist = tables.sliceTwistPrune[slice * N_TWIST + twist] ?? 0;
  const flipDist = tables.sliceFlipPrune[slice * N_FLIP + flip] ?? 0;
  return twistDist > flipDist ? twistDist : flipDist;
}

export function getPhase2Prune(
  tables: KociembaTables,
  sp: number,
  cp: number,
  udep: number,
): number {
  const cpDist = tables.sliceCpPrune[sp * N_CP + cp] ?? 0;
  const udepDist = tables.sliceUdepPrune[sp * N_UDEP + udep] ?? 0;
  return cpDist > udepDist ? cpDist : udepDist;
}

function buildPhase1MoveArrays(): {
  readonly cp: Uint8Array;
  readonly co: Uint8Array;
  readonly ep: Uint8Array;
  readonly eo: Uint8Array;
} {
  const cp = new Uint8Array(N_PHASE1_MOVES * CORNER_COUNT);
  const co = new Uint8Array(N_PHASE1_MOVES * CORNER_COUNT);
  const ep = new Uint8Array(N_PHASE1_MOVES * EDGE_COUNT);
  const eo = new Uint8Array(N_PHASE1_MOVES * EDGE_COUNT);

  for (let m = 0; m < N_PHASE1_MOVES; m += 1) {
    const move = PHASE1_MOVES[m];
    if (move === undefined) {
      throw new RangeError(`Missing Phase 1 move at index ${String(m)}`);
    }
    const perm = MOVE_PERMUTATIONS[move];
    const cBase = m * CORNER_COUNT;
    for (let i = 0; i < CORNER_COUNT; i += 1) {
      cp[cBase + i] = perm.cp[i] ?? 0;
      co[cBase + i] = perm.co[i] ?? 0;
    }
    const eBase = m * EDGE_COUNT;
    for (let i = 0; i < EDGE_COUNT; i += 1) {
      ep[eBase + i] = perm.ep[i] ?? 0;
      eo[eBase + i] = perm.eo[i] ?? 0;
    }
  }

  return { cp, co, ep, eo };
}

function buildTwistMoveTable(moveCp: Uint8Array, moveCo: Uint8Array): Uint16Array {
  const table = new Uint16Array(TWIST_MOVE_SIZE);
  const co = new Uint8Array(CORNER_COUNT);

  for (let twist = 0; twist < N_TWIST; twist += 1) {
    let rem = twist;
    let parity = 0;
    for (let i = CORNER_COUNT - 2; i >= 0; i -= 1) {
      const ori = rem % 3;
      co[i] = ori;
      parity += ori;
      rem = (rem - ori) / 3;
    }
    co[CORNER_COUNT - 1] = (3 - (parity % 3)) % 3;

    const rowBase = twist * N_PHASE1_MOVES;
    for (let m = 0; m < N_PHASE1_MOVES; m += 1) {
      const mBase = m * CORNER_COUNT;
      let nextTwist = 0;
      for (let i = 0; i < CORNER_COUNT - 1; i += 1) {
        const src = moveCp[mBase + i] ?? 0;
        const delta = moveCo[mBase + i] ?? 0;
        nextTwist = nextTwist * 3 + (((co[src] ?? 0) + delta) % 3);
      }
      table[rowBase + m] = nextTwist;
    }
  }

  return table;
}

function buildFlipMoveTable(moveEp: Uint8Array, moveEo: Uint8Array): Uint16Array {
  const table = new Uint16Array(FLIP_MOVE_SIZE);
  const eo = new Uint8Array(EDGE_COUNT);

  for (let flip = 0; flip < N_FLIP; flip += 1) {
    let rem = flip;
    let parity = 0;
    for (let i = EDGE_COUNT - 2; i >= 0; i -= 1) {
      const ori = rem & 1;
      eo[i] = ori;
      parity ^= ori;
      rem >>>= 1;
    }
    eo[EDGE_COUNT - 1] = parity;

    const rowBase = flip * N_PHASE1_MOVES;
    for (let m = 0; m < N_PHASE1_MOVES; m += 1) {
      const mBase = m * EDGE_COUNT;
      let nextFlip = 0;
      for (let i = 0; i < EDGE_COUNT - 1; i += 1) {
        const src = moveEp[mBase + i] ?? 0;
        const delta = moveEo[mBase + i] ?? 0;
        nextFlip = (nextFlip << 1) | (((eo[src] ?? 0) ^ delta) & 1);
      }
      table[rowBase + m] = nextFlip;
    }
  }

  return table;
}

function buildSliceMoveTable(moveEp: Uint8Array): Uint16Array {
  const table = new Uint16Array(SLICE_MOVE_SIZE);

  for (let slice = 0; slice < N_SLICE; slice += 1) {
    let sliceMask = 0;
    let rem = slice;
    let kRem = SLICE_EDGE_COUNT;

    for (let p = EDGE_COUNT - 1; p >= 0 && kRem > 0; p -= 1) {
      const c = BINOM_TABLE[p * BINOM_STRIDE + kRem] ?? 0;
      if (rem >= c) {
        rem -= c;
        const slot = EDGE_COUNT - 1 - p;
        sliceMask |= 1 << slot;
        kRem -= 1;
      }
    }

    const rowBase = slice * N_PHASE1_MOVES;
    for (let m = 0; m < N_PHASE1_MOVES; m += 1) {
      const mBase = m * EDGE_COUNT;
      let nextSlice = 0;
      let k = 0;
      for (let p = 0; p < EDGE_COUNT; p += 1) {
        const slot = EDGE_COUNT - 1 - p;
        const src = moveEp[mBase + slot] ?? 0;
        if (((sliceMask >>> src) & 1) !== 0) {
          k += 1;
          nextSlice += BINOM_TABLE[p * BINOM_STRIDE + k] ?? 0;
        }
      }
      table[rowBase + m] = nextSlice;
    }
  }

  return table;
}

function buildG1MoveArrays(): {
  readonly cp: Uint8Array;
  readonly udep: Uint8Array;
  readonly sp: Uint8Array;
} {
  const cp = new Uint8Array(N_G1_MOVES * CORNER_COUNT);
  const udep = new Uint8Array(N_G1_MOVES * UD_EDGE_COUNT);
  const sp = new Uint8Array(N_G1_MOVES * SLICE_EDGE_COUNT);

  for (let m = 0; m < N_G1_MOVES; m += 1) {
    const move = G1_MOVES[m];
    if (move === undefined) {
      throw new RangeError(`Missing G1 move at index ${String(m)}`);
    }
    const perm = MOVE_PERMUTATIONS[move];

    const cBase = m * CORNER_COUNT;
    for (let i = 0; i < CORNER_COUNT; i += 1) {
      cp[cBase + i] = perm.cp[i] ?? 0;
    }

    const uBase = m * UD_EDGE_COUNT;
    for (let i = 0; i < UD_EDGE_COUNT; i += 1) {
      const edge = perm.ep[i] ?? -1;
      if (edge < 0 || edge >= UD_EDGE_COUNT) {
        throw new RangeError(
          `G1 move ${move} maps UD edge slot ${String(i)} outside 0..7 (${String(edge)})`,
        );
      }
      udep[uBase + i] = edge;
    }

    const sBase = m * SLICE_EDGE_COUNT;
    for (let i = 0; i < SLICE_EDGE_COUNT; i += 1) {
      const edge = (perm.ep[SLICE_EDGE_START + i] ?? -1) - SLICE_EDGE_START;
      if (edge < 0 || edge >= SLICE_EDGE_COUNT) {
        throw new RangeError(
          `G1 move ${move} maps slice edge slot ${String(i)} outside 8..11`,
        );
      }
      sp[sBase + i] = edge;
    }
  }

  return { cp, udep, sp };
}

function decodePerm(
  rank: number,
  length: number,
  digits: Uint8Array,
  pool: Uint8Array,
  out: Uint8Array,
): void {
  let rem = rank;
  for (let i = length - 1; i >= 0; i -= 1) {
    const base = length - i;
    const digit = rem % base;
    digits[i] = digit;
    rem = (rem - digit) / base;
  }

  for (let i = 0; i < length; i += 1) {
    pool[i] = i;
  }

  let poolLen = length;
  for (let i = 0; i < length; i += 1) {
    const pick = digits[i] ?? 0;
    out[i] = pool[pick] ?? 0;
    poolLen -= 1;
    for (let j = pick; j < poolLen; j += 1) {
      pool[j] = pool[j + 1] ?? 0;
    }
  }
}

function buildPerm8MoveTable(movePerm: Uint8Array): Uint16Array {
  const table = new Uint16Array(N_CP * N_G1_MOVES);
  const digits = new Uint8Array(CORNER_COUNT);
  const pool = new Uint8Array(CORNER_COUNT);
  const perm = new Uint8Array(CORNER_COUNT);
  const next = new Uint8Array(CORNER_COUNT);

  for (let rank = 0; rank < N_CP; rank += 1) {
    decodePerm(rank, CORNER_COUNT, digits, pool, perm);
    const rowBase = rank * N_G1_MOVES;

    for (let m = 0; m < N_G1_MOVES; m += 1) {
      const mBase = m * CORNER_COUNT;
      for (let i = 0; i < CORNER_COUNT; i += 1) {
        next[i] = perm[movePerm[mBase + i] ?? 0] ?? 0;
      }

      let nextRank = 0;
      for (let i = 0; i < CORNER_COUNT; i += 1) {
        const val = next[i] ?? 0;
        let smaller = 0;
        for (let j = i + 1; j < CORNER_COUNT; j += 1) {
          if ((next[j] ?? 0) < val) {
            smaller += 1;
          }
        }
        nextRank = nextRank * (CORNER_COUNT - i) + smaller;
      }

      table[rowBase + m] = nextRank;
    }
  }

  return table;
}

function buildSlicePermMoveTable(moveSp: Uint8Array): Uint8Array {
  const table = new Uint8Array(SP_MOVE_SIZE);
  const digits = new Uint8Array(SLICE_EDGE_COUNT);
  const pool = new Uint8Array(SLICE_EDGE_COUNT);
  const perm = new Uint8Array(SLICE_EDGE_COUNT);
  const next = new Uint8Array(SLICE_EDGE_COUNT);

  for (let rank = 0; rank < N_SP; rank += 1) {
    decodePerm(rank, SLICE_EDGE_COUNT, digits, pool, perm);
    const rowBase = rank * N_G1_MOVES;

    for (let m = 0; m < N_G1_MOVES; m += 1) {
      const mBase = m * SLICE_EDGE_COUNT;
      for (let i = 0; i < SLICE_EDGE_COUNT; i += 1) {
        next[i] = perm[moveSp[mBase + i] ?? 0] ?? 0;
      }

      let nextRank = 0;
      for (let i = 0; i < SLICE_EDGE_COUNT; i += 1) {
        const val = next[i] ?? 0;
        let smaller = 0;
        for (let j = i + 1; j < SLICE_EDGE_COUNT; j += 1) {
          if ((next[j] ?? 0) < val) {
            smaller += 1;
          }
        }
        nextRank = nextRank * (SLICE_EDGE_COUNT - i) + smaller;
      }

      table[rowBase + m] = nextRank;
    }
  }

  return table;
}

function buildPruneTable(
  sizeA: number,
  sizeB: number,
  numMoves: number,
  moveA: Uint16Array,
  moveB: Uint16Array,
  queue: Int32Array,
): Uint8Array {
  const totalStates = sizeA * sizeB;
  const prune = new Uint8Array(totalStates);
  prune.fill(PRUNE_UNVISITED);
  prune[0] = 0;
  queue[0] = 0;

  let head = 0;
  let tail = 1;

  while (head < tail) {
    const curr = queue[head] ?? 0;
    head += 1;
    const nextDist = (prune[curr] ?? 0) + 1;

    const a = Math.floor(curr / sizeB);
    const b = curr - a * sizeB;
    const aMoveBase = a * numMoves;
    const bMoveBase = b * numMoves;

    for (let m = 0; m < numMoves; m += 1) {
      const nextA = moveA[aMoveBase + m] ?? 0;
      const nextB = moveB[bMoveBase + m] ?? 0;
      const nextIdx = nextA * sizeB + nextB;
      if (prune[nextIdx] === PRUNE_UNVISITED) {
        prune[nextIdx] = nextDist;
        queue[tail] = nextIdx;
        tail += 1;
      }
    }
  }

  if (tail !== totalStates) {
    throw new Error(
      `Incomplete BFS pruning table: visited ${String(tail)} of ${String(totalStates)} states`,
    );
  }

  return prune;
}

export function buildKociembaTables(): KociembaTables {
  const p1Moves = buildPhase1MoveArrays();
  const twistMove = buildTwistMoveTable(p1Moves.cp, p1Moves.co);
  const flipMove = buildFlipMoveTable(p1Moves.ep, p1Moves.eo);
  const sliceMove = buildSliceMoveTable(p1Moves.ep);

  const g1Moves = buildG1MoveArrays();
  const cpMove = buildPerm8MoveTable(g1Moves.cp);
  const udepMove = buildPerm8MoveTable(g1Moves.udep);
  const spMove = buildSlicePermMoveTable(g1Moves.sp);

  const spMoveWide = new Uint16Array(spMove);
  const queue = new Int32Array(SLICE_TWIST_PRUNE_SIZE);

  const sliceTwistPrune = buildPruneTable(
    N_SLICE,
    N_TWIST,
    N_PHASE1_MOVES,
    sliceMove,
    twistMove,
    queue,
  );
  const sliceFlipPrune = buildPruneTable(
    N_SLICE,
    N_FLIP,
    N_PHASE1_MOVES,
    sliceMove,
    flipMove,
    queue,
  );
  const sliceCpPrune = buildPruneTable(N_SP, N_CP, N_G1_MOVES, spMoveWide, cpMove, queue);
  const sliceUdepPrune = buildPruneTable(N_SP, N_UDEP, N_G1_MOVES, spMoveWide, udepMove, queue);

  const totalByteLength =
    twistMove.byteLength +
    flipMove.byteLength +
    sliceMove.byteLength +
    sliceTwistPrune.byteLength +
    sliceFlipPrune.byteLength +
    cpMove.byteLength +
    udepMove.byteLength +
    spMove.byteLength +
    sliceCpPrune.byteLength +
    sliceUdepPrune.byteLength;

  return {
    twistMove,
    flipMove,
    sliceMove,
    sliceTwistPrune,
    sliceFlipPrune,
    cpMove,
    udepMove,
    spMove,
    sliceCpPrune,
    sliceUdepPrune,
    totalByteLength,
  };
}

let cachedTables: KociembaTables | null = null;

export function getKociembaTables(): KociembaTables {
  if (cachedTables === null) {
    cachedTables = buildKociembaTables();
  }
  return cachedTables;
}

import type {
  CubieState,
  Face,
  FaceletString,
  Move,
  SolveProgress,
  SolveResult,
  ValidationErrorCode,
} from '../../core';
import {
  CENTER_FACELET_INDICES,
  CORNER_COLORS,
  CORNER_FACELETS,
  CORNER_POSITIONS,
  EDGE_COLORS,
  EDGE_FACELETS,
  EDGE_POSITIONS,
  FACE_NORMALS,
  FACES,
  fromFacelets,
  getMoveFace,
  getMoveModifier,
  invertMoves,
  isSolved,
  MOVE_PERMUTATIONS,
  normalizeMoves,
  validateFacelets,
} from '../../core';
import type { SolverErrorCode } from '../types';
import type { Phase2Coords } from './coords';
import {
  extractPhase1Coords,
  G1_MOVES,
  N_CP,
  N_FLIP,
  N_G1_MOVES,
  N_PHASE1_MOVES,
  N_TWIST,
  PHASE1_MOVE_TO_G1_INDEX,
  PHASE1_MOVES,
  SLICE_EDGE_COUNT,
  SLICE_EDGE_START,
  UD_EDGE_COUNT,
} from './coords';
import type { KociembaTables } from './tables';
import { getKociembaTables, getPhase1Prune } from './tables';

export const DEFAULT_TARGET_MAX_MOVES = 20;
export const DEFAULT_MAX_TIME_MS = 80;
export const MAX_PHASE1_DEPTH = 12;
export const MAX_PHASE2_DEPTH = 18;

const CORNER_COUNT = 8;
const EDGE_COUNT = 12;
const FACELET_COUNT = 54;
const NO_LAST_FACE = -1;
const ABORT_CHECK_MASK = 2047;

// Cache imported numeric constants in module locals so Vite SSR / Vitest
// does not execute module-namespace getters inside the IDA* hot loops.
const P1_MOVE_COUNT = N_PHASE1_MOVES;
const G1_MOVE_COUNT = N_G1_MOVES;
const TWIST_COUNT = N_TWIST;
const FLIP_COUNT = N_FLIP;
const CP_COUNT = N_CP;

// Canonical face indices matching src/core FACES: 0=U, 1=R, 2=F, 3=D, 4=L, 5=B.
// Opposite-face ordering enforces U before D, R before L, and F before B.
const PHASE1_MOVE_FACE = new Uint8Array(N_PHASE1_MOVES);
for (let m = 0; m < N_PHASE1_MOVES; m += 1) {
  PHASE1_MOVE_FACE[m] = Math.floor(m / 3);
}

// G1_MOVES order: U, U', U2, D, D', D2, R2, L2, F2, B2
const G1_MOVE_FACE = new Uint8Array([0, 0, 0, 3, 3, 3, 1, 4, 2, 5]);

const PHASE1_MOVE_IS_G1 = new Uint8Array(N_PHASE1_MOVES);
for (let m = 0; m < N_PHASE1_MOVES; m += 1) {
  PHASE1_MOVE_IS_G1[m] = (PHASE1_MOVE_TO_G1_INDEX[m] ?? -1) !== -1 ? 1 : 0;
}

const PHASE1_MOVE_CP = new Uint8Array(N_PHASE1_MOVES * CORNER_COUNT);
const PHASE1_MOVE_EP = new Uint8Array(N_PHASE1_MOVES * EDGE_COUNT);

for (let m = 0; m < N_PHASE1_MOVES; m += 1) {
  const move = PHASE1_MOVES[m];
  if (move === undefined) {
    throw new RangeError(`Missing Phase 1 move at index ${String(m)}`);
  }
  const perm = MOVE_PERMUTATIONS[move];
  const cBase = m * CORNER_COUNT;
  for (let i = 0; i < CORNER_COUNT; i += 1) {
    PHASE1_MOVE_CP[cBase + i] = perm.cp[i] ?? 0;
  }
  const eBase = m * EDGE_COUNT;
  for (let i = 0; i < EDGE_COUNT; i += 1) {
    PHASE1_MOVE_EP[eBase + i] = perm.ep[i] ?? 0;
  }
}

// Proper 120° diagonal rotation URF: (x, y, z) -> (y, z, x), mapping U->R->F->U and D->L->B->D.
// Derived purely from core geometry so zero magic permutation tables are hardcoded.
const URF_COLOR_MAP: Readonly<Record<string, Face>> = {
  U: 'R',
  R: 'F',
  F: 'U',
  D: 'L',
  L: 'B',
  B: 'D',
};

const INV_URF_MOVE_FACE: Readonly<Record<Face, Face>> = {
  R: 'U',
  F: 'R',
  U: 'F',
  L: 'D',
  B: 'L',
  D: 'B',
};

const URF_FACELET_SRC = new Uint8Array(FACELET_COUNT);

(() => {
  const faceletToPosNormal = new Array<
    readonly [number, number, number, number, number, number]
  >(FACELET_COUNT);
  const posNormalToFacelet = new Map<string, number>();

  const makeKey = (
    px: number,
    py: number,
    pz: number,
    nx: number,
    ny: number,
    nz: number,
  ): string =>
    `${String(px)},${String(py)},${String(pz)}|${String(nx)},${String(ny)},${String(nz)}`;

  for (let i = 0; i < CORNER_COUNT; i += 1) {
    const pos = CORNER_POSITIONS[i];
    const indices = CORNER_FACELETS[i];
    const colors = CORNER_COLORS[i];
    if (pos === undefined || indices === undefined || colors === undefined) {
      throw new RangeError(`Missing corner geometry at index ${String(i)}`);
    }
    for (let k = 0; k < 3; k += 1) {
      const fIdx = indices[k];
      const color = colors[k];
      if (fIdx === undefined || color === undefined) {
        throw new RangeError(`Missing corner sticker at index ${String(i)}:${String(k)}`);
      }
      const normal = FACE_NORMALS[color];
      faceletToPosNormal[fIdx] = [pos[0], pos[1], pos[2], normal[0], normal[1], normal[2]];
      posNormalToFacelet.set(
        makeKey(pos[0], pos[1], pos[2], normal[0], normal[1], normal[2]),
        fIdx,
      );
    }
  }

  for (let i = 0; i < EDGE_COUNT; i += 1) {
    const pos = EDGE_POSITIONS[i];
    const indices = EDGE_FACELETS[i];
    const colors = EDGE_COLORS[i];
    if (pos === undefined || indices === undefined || colors === undefined) {
      throw new RangeError(`Missing edge geometry at index ${String(i)}`);
    }
    for (let k = 0; k < 2; k += 1) {
      const fIdx = indices[k];
      const color = colors[k];
      if (fIdx === undefined || color === undefined) {
        throw new RangeError(`Missing edge sticker at index ${String(i)}:${String(k)}`);
      }
      const normal = FACE_NORMALS[color];
      faceletToPosNormal[fIdx] = [pos[0], pos[1], pos[2], normal[0], normal[1], normal[2]];
      posNormalToFacelet.set(
        makeKey(pos[0], pos[1], pos[2], normal[0], normal[1], normal[2]),
        fIdx,
      );
    }
  }

  for (const face of FACES) {
    const normal = FACE_NORMALS[face];
    const fIdx = CENTER_FACELET_INDICES[face];
    faceletToPosNormal[fIdx] = [
      normal[0],
      normal[1],
      normal[2],
      normal[0],
      normal[1],
      normal[2],
    ];
    posNormalToFacelet.set(
      makeKey(normal[0], normal[1], normal[2], normal[0], normal[1], normal[2]),
      fIdx,
    );
  }

  // Inverse of (x, y, z) -> (y, z, x) is (x, y, z) -> (z, x, y).
  for (let dst = 0; dst < FACELET_COUNT; dst += 1) {
    const entry = faceletToPosNormal[dst];
    if (entry === undefined) {
      throw new RangeError(`Missing facelet geometry at index ${String(dst)}`);
    }
    const src = posNormalToFacelet.get(
      makeKey(entry[2], entry[0], entry[1], entry[5], entry[3], entry[4]),
    );
    if (src === undefined) {
      throw new RangeError(`Unable to map URF conjugate for facelet ${String(dst)}`);
    }
    URF_FACELET_SRC[dst] = src;
  }
})();

function conjugateFaceletsUrf(facelets: FaceletString): FaceletString {
  let out = '';
  for (let i = 0; i < FACELET_COUNT; i += 1) {
    const srcIdx = URF_FACELET_SRC[i] ?? 0;
    const ch = facelets.charAt(srcIdx);
    out += URF_COLOR_MAP[ch] ?? ch;
  }
  return out;
}

function unmapUrfMoves(moves: readonly Move[], axisCount: number): Move[] {
  if (axisCount === 0) {
    return [...moves];
  }
  const mapped: Move[] = [];
  for (const move of moves) {
    let face = getMoveFace(move);
    for (let t = 0; t < axisCount; t += 1) {
      face = INV_URF_MOVE_FACE[face];
    }
    mapped.push(`${face}${getMoveModifier(move)}`);
  }
  return mapped;
}

export class KociembaSolverError extends Error {
  readonly code: SolverErrorCode;
  readonly validationCode?: ValidationErrorCode;

  constructor(
    code: SolverErrorCode,
    message: string,
    validationCode?: ValidationErrorCode,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'KociembaSolverError';
    this.code = code;
    if (validationCode !== undefined) {
      this.validationCode = validationCode;
    }
  }
}

export function createAbortError(message?: string): DOMException {
  return new DOMException(message ?? 'Solve aborted', 'AbortError');
}

export function isAbortError(error: unknown): boolean {
  return (
    (error instanceof Error || error instanceof DOMException) &&
    error.name === 'AbortError'
  );
}

export interface KociembaSearchOptions {
  readonly signal?: AbortSignal;
  readonly shouldAbort?: () => boolean;
  readonly onProgress?: (progress: SolveProgress) => void;
  readonly targetMaxMoves?: number;
  readonly maxTimeMs?: number;
  readonly tables?: KociembaTables;
}

interface SearchOrientation {
  readonly state: CubieState;
  readonly twist: number;
  readonly flip: number;
  readonly slice: number;
  readonly h1: number;
  readonly axisCount: number;
  readonly inverted: boolean;
}

interface SearchContext {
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
  readonly p1Path: Uint8Array;
  readonly p2Path: Uint8Array;
  readonly cpA: Uint8Array;
  readonly cpB: Uint8Array;
  readonly epA: Uint8Array;
  readonly epB: Uint8Array;
  readonly startTime: number;
  readonly targetMaxMoves: number;
  readonly softCapTarget: number;
  readonly maxTimeMs: number;
  readonly graceCapMs: number;
  readonly signal: AbortSignal | undefined;
  readonly shouldAbort: (() => boolean) | undefined;
  readonly hasAbortCheck: boolean;
  readonly onProgress: ((progress: SolveProgress) => void) | undefined;
  activeState: CubieState;
  activeAxisCount: number;
  activeInverted: boolean;
  nodesExplored: number;
  lastElapsedMs: number;
  bestMoves: Move[] | null;
  bestTotalLen: number;
  stopSearch: boolean;
}

function computePermRank(arr: Uint8Array, start: number, length: number): number {
  let rank = 0;
  for (let i = 0; i < length; i += 1) {
    const val = arr[start + i] ?? 0;
    let smaller = 0;
    for (let j = i + 1; j < length; j += 1) {
      if ((arr[start + j] ?? 0) < val) {
        smaller += 1;
      }
    }
    rank = rank * (length - i) + smaller;
  }
  return rank;
}

function invertCubieState(state: CubieState): CubieState {
  const cp = new Uint8Array(CORNER_COUNT);
  const co = new Uint8Array(CORNER_COUNT);
  const ep = new Uint8Array(EDGE_COUNT);
  const eo = new Uint8Array(EDGE_COUNT);

  for (let i = 0; i < CORNER_COUNT; i += 1) {
    const p = state.cp[i] ?? 0;
    const o = state.co[i] ?? 0;
    cp[p] = i;
    co[p] = (3 - o) % 3;
  }
  for (let i = 0; i < EDGE_COUNT; i += 1) {
    const p = state.ep[i] ?? 0;
    const o = state.eo[i] ?? 0;
    ep[p] = i;
    eo[p] = o;
  }

  return { cp, co, ep, eo };
}

function sameCubieState(a: CubieState, b: CubieState): boolean {
  for (let i = 0; i < CORNER_COUNT; i += 1) {
    if (a.cp[i] !== b.cp[i] || a.co[i] !== b.co[i]) {
      return false;
    }
  }
  for (let i = 0; i < EDGE_COUNT; i += 1) {
    if (a.ep[i] !== b.ep[i] || a.eo[i] !== b.eo[i]) {
      return false;
    }
  }
  return true;
}

function applyPhase1MovesInPlace(
  cpA: Uint8Array,
  cpB: Uint8Array,
  epA: Uint8Array,
  epB: Uint8Array,
  p1MoveIndices: ArrayLike<number>,
  length: number,
  validateIndices: boolean,
): boolean {
  let useA = true;
  for (let step = 0; step < length; step += 1) {
    const moveIdx = p1MoveIndices[step];
    if (
      moveIdx === undefined ||
      (validateIndices &&
        (!Number.isInteger(moveIdx) || moveIdx < 0 || moveIdx >= N_PHASE1_MOVES))
    ) {
      throw new RangeError(
        `Invalid Phase 1 move index at step ${String(step)}: ${String(moveIdx)}`,
      );
    }

    const cSrc = useA ? cpA : cpB;
    const cDst = useA ? cpB : cpA;
    const eSrc = useA ? epA : epB;
    const eDst = useA ? epB : epA;
    const cBase = moveIdx * CORNER_COUNT;
    const eBase = moveIdx * EDGE_COUNT;

    for (let i = 0; i < CORNER_COUNT; i += 1) {
      const srcIdx = PHASE1_MOVE_CP[cBase + i] ?? 0;
      cDst[i] = cSrc[srcIdx] ?? 0;
    }
    for (let i = 0; i < EDGE_COUNT; i += 1) {
      const srcIdx = PHASE1_MOVE_EP[eBase + i] ?? 0;
      eDst[i] = eSrc[srcIdx] ?? 0;
    }

    useA = !useA;
  }
  return useA;
}

export function applyPhase1MovesToPhase2Coords(
  startState: CubieState,
  p1MoveIndices: ArrayLike<number>,
  length: number,
): Phase2Coords {
  if (!Number.isInteger(length) || length < 0 || length > p1MoveIndices.length) {
    throw new RangeError(
      `Invalid Phase 1 move sequence length: ${String(length)} (available: ${String(p1MoveIndices.length)})`,
    );
  }

  const cpA = new Uint8Array(CORNER_COUNT);
  const cpB = new Uint8Array(CORNER_COUNT);
  const epA = new Uint8Array(EDGE_COUNT);
  const epB = new Uint8Array(EDGE_COUNT);
  cpA.set(startState.cp);
  epA.set(startState.ep);

  const useA = applyPhase1MovesInPlace(cpA, cpB, epA, epB, p1MoveIndices, length, true);
  const finalCp = useA ? cpA : cpB;
  const finalEp = useA ? epA : epB;

  return {
    cp: computePermRank(finalCp, 0, CORNER_COUNT),
    udep: computePermRank(finalEp, 0, UD_EDGE_COUNT),
    sp: computePermRank(finalEp, SLICE_EDGE_START, SLICE_EDGE_COUNT),
  };
}

function buildMoveList(
  p1Path: Uint8Array,
  p1Depth: number,
  p2Path: Uint8Array,
  p2Depth: number,
  axisCount: number,
  inverted: boolean,
): Move[] {
  const moves: Move[] = [];
  for (let i = 0; i < p1Depth; i += 1) {
    const move = PHASE1_MOVES[p1Path[i] ?? 0];
    if (move === undefined) {
      throw new KociembaSolverError(
        'SEARCH_FAILED',
        `Invalid Phase 1 move index in solution path at step ${String(i)}`,
      );
    }
    moves.push(move);
  }
  for (let i = 0; i < p2Depth; i += 1) {
    const move = G1_MOVES[p2Path[i] ?? 0];
    if (move === undefined) {
      throw new KociembaSolverError(
        'SEARCH_FAILED',
        `Invalid Phase 2 move index in solution path at step ${String(i)}`,
      );
    }
    moves.push(move);
  }
  const oriented = inverted ? invertMoves(moves) : moves;
  const unmapped = unmapUrfMoves(oriented, axisCount);
  return inverted || axisCount > 0 ? normalizeMoves(unmapped) : unmapped;
}

function isStopped(ctx: SearchContext): boolean {
  return ctx.stopSearch;
}

function getElapsedMs(ctx: SearchContext): number {
  const now = performance.now() - ctx.startTime;
  if (now > ctx.lastElapsedMs) {
    ctx.lastElapsedMs = now;
  }
  return ctx.lastElapsedMs;
}

function isAborted(ctx: SearchContext): boolean {
  return (ctx.signal?.aborted ?? false) || (ctx.shouldAbort?.() ?? false);
}

function hasTimeExpired(ctx: SearchContext): boolean {
  if (ctx.bestMoves === null) {
    return false;
  }
  if (ctx.bestTotalLen <= ctx.targetMaxMoves) {
    return true;
  }
  const elapsedMs = getElapsedMs(ctx);
  if (ctx.bestTotalLen <= ctx.softCapTarget) {
    return elapsedMs >= ctx.maxTimeMs;
  }
  return elapsedMs >= ctx.graceCapMs;
}

function emitProgress(ctx: SearchContext, progress: SolveProgress): void {
  if (ctx.onProgress !== undefined) {
    ctx.onProgress(progress);
    if (ctx.hasAbortCheck && isAborted(ctx)) {
      throw createAbortError();
    }
  }
}

// Module-level monomorphic recursion functions let V8 TurboFan optimize the hot loops
// without allocating per-solve closure contexts.
function runPhase2(
  ctx: SearchContext,
  cp: number,
  udep: number,
  sp: number,
  remaining: number,
  lastFace: number,
  p1Depth: number,
  p2Depth: number,
): boolean {
  if (remaining === 0) {
    return cp === 0 && udep === 0 && sp === 0;
  }

  const cpBase = cp * G1_MOVE_COUNT;
  const udepBase = udep * G1_MOVE_COUNT;
  const spBase = sp * G1_MOVE_COUNT;
  const nextRemaining = remaining - 1;
  const pathIndex = p2Depth - remaining;
  const p2Path = ctx.p2Path;
  const spMove = ctx.spMove;
  const cpMove = ctx.cpMove;
  const udepMove = ctx.udepMove;
  const sliceCpPrune = ctx.sliceCpPrune;
  const sliceUdepPrune = ctx.sliceUdepPrune;

  for (let m = 0; m < G1_MOVE_COUNT; m += 1) {
    const nextFace = G1_MOVE_FACE[m] ?? 0;
    if (nextFace === lastFace || (lastFace >= 3 && nextFace === lastFace - 3)) {
      continue;
    }

    ctx.nodesExplored += 1;
    if ((ctx.nodesExplored & ABORT_CHECK_MASK) === 0) {
      if (ctx.hasAbortCheck && isAborted(ctx)) {
        throw createAbortError();
      }
      if (p1Depth !== 1 && ctx.bestMoves !== null && hasTimeExpired(ctx)) {
        ctx.stopSearch = true;
        return false;
      }
    }

    const nextSp = spMove[spBase + m] ?? 0;
    const nextCp = cpMove[cpBase + m] ?? 0;
    if ((sliceCpPrune[nextSp * CP_COUNT + nextCp] ?? 0) > nextRemaining) {
      continue;
    }

    const nextUdep = udepMove[udepBase + m] ?? 0;
    if ((sliceUdepPrune[nextSp * CP_COUNT + nextUdep] ?? 0) > nextRemaining) {
      continue;
    }

    p2Path[pathIndex] = m;
    if (runPhase2(ctx, nextCp, nextUdep, nextSp, nextRemaining, nextFace, p1Depth, p2Depth)) {
      return true;
    }
    if (ctx.stopSearch) {
      return false;
    }
  }

  return false;
}

function enterPhase2(ctx: SearchContext, p1Depth: number, lastFace: number): void {
  if (ctx.hasAbortCheck && isAborted(ctx)) {
    throw createAbortError();
  }
  if (p1Depth !== 1 && ctx.bestMoves !== null && hasTimeExpired(ctx)) {
    ctx.stopSearch = true;
    return;
  }

  const maxP2Depth = Math.min(MAX_PHASE2_DEPTH, ctx.bestTotalLen - 1 - p1Depth);
  if (maxP2Depth < 0) {
    return;
  }

  let cp: number;
  let udep: number;
  let sp: number;

  if (p1Depth === 0) {
    cp = computePermRank(ctx.activeState.cp, 0, CORNER_COUNT);
    udep = computePermRank(ctx.activeState.ep, 0, UD_EDGE_COUNT);
    sp = computePermRank(ctx.activeState.ep, SLICE_EDGE_START, SLICE_EDGE_COUNT);
  } else {
    ctx.cpA.set(ctx.activeState.cp);
    ctx.epA.set(ctx.activeState.ep);
    const useA = applyPhase1MovesInPlace(
      ctx.cpA,
      ctx.cpB,
      ctx.epA,
      ctx.epB,
      ctx.p1Path,
      p1Depth,
      false,
    );
    const finalCp = useA ? ctx.cpA : ctx.cpB;
    const finalEp = useA ? ctx.epA : ctx.epB;
    cp = computePermRank(finalCp, 0, CORNER_COUNT);
    udep = computePermRank(finalEp, 0, UD_EDGE_COUNT);
    sp = computePermRank(finalEp, SLICE_EDGE_START, SLICE_EDGE_COUNT);
  }

  const cpDist = ctx.sliceCpPrune[sp * CP_COUNT + cp] ?? 0;
  const udepDist = ctx.sliceUdepPrune[sp * CP_COUNT + udep] ?? 0;
  const h2 = cpDist > udepDist ? cpDist : udepDist;
  if (h2 > maxP2Depth) {
    return;
  }

  for (let p2Depth = h2; p2Depth <= maxP2Depth; p2Depth += 1) {
    if (ctx.hasAbortCheck && isAborted(ctx)) {
      throw createAbortError();
    }
    if (p1Depth !== 1 && ctx.bestMoves !== null && hasTimeExpired(ctx)) {
      ctx.stopSearch = true;
      return;
    }

    if (runPhase2(ctx, cp, udep, sp, p2Depth, lastFace, p1Depth, p2Depth)) {
      const candidateMoves = buildMoveList(
        ctx.p1Path,
        p1Depth,
        ctx.p2Path,
        p2Depth,
        ctx.activeAxisCount,
        ctx.activeInverted,
      );
      const totalLen = candidateMoves.length;
      if (totalLen < ctx.bestTotalLen) {
        ctx.bestMoves = candidateMoves;
        ctx.bestTotalLen = totalLen;
        emitProgress(ctx, {
          phase: 'searching',
          subPhase: 'phase2',
          currentDepth: totalLen,
          nodesExplored: ctx.nodesExplored,
          bestMoveCount: totalLen,
          elapsedMs: getElapsedMs(ctx),
        });
        // Never early-stop at p1Depth === 1 on a >1-move solution (e.g. R -> R2 + 7 G1 moves),
        // so the exact 1-move inverse (R') is always discovered at p1Depth === 1.
        if (
          !(p1Depth === 1 && totalLen > 1) &&
          (ctx.bestTotalLen <= ctx.targetMaxMoves || hasTimeExpired(ctx))
        ) {
          ctx.stopSearch = true;
        }
      }
      return;
    }
    if (ctx.stopSearch) {
      return;
    }
  }
}

function runPhase1(
  ctx: SearchContext,
  twist: number,
  flip: number,
  slice: number,
  remaining: number,
  lastFace: number,
  p1Depth: number,
): void {
  if (ctx.stopSearch) {
    return;
  }

  if (remaining === 0) {
    if (twist === 0 && flip === 0 && slice === 0) {
      enterPhase2(ctx, p1Depth, lastFace);
    }
    return;
  }

  // Skip intermediate G1 states: they are already visited at a smaller p1Depth
  if (slice === 0 && twist === 0 && flip === 0) {
    return;
  }

  const twistBase = twist * P1_MOVE_COUNT;
  const flipBase = flip * P1_MOVE_COUNT;
  const sliceBase = slice * P1_MOVE_COUNT;
  const nextRemaining = remaining - 1;
  const pathIndex = p1Depth - remaining;
  const forbidG1End = remaining === 1 && p1Depth > 0;
  const p1Path = ctx.p1Path;
  const sliceMove = ctx.sliceMove;
  const twistMove = ctx.twistMove;
  const flipMove = ctx.flipMove;
  const sliceTwistPrune = ctx.sliceTwistPrune;
  const sliceFlipPrune = ctx.sliceFlipPrune;

  for (let m = 0; m < P1_MOVE_COUNT; m += 1) {
    if (forbidG1End && PHASE1_MOVE_IS_G1[m] === 1) {
      continue;
    }

    const nextFace = PHASE1_MOVE_FACE[m] ?? 0;
    if (nextFace === lastFace || (lastFace >= 3 && nextFace === lastFace - 3)) {
      continue;
    }

    ctx.nodesExplored += 1;
    if ((ctx.nodesExplored & ABORT_CHECK_MASK) === 0) {
      if (ctx.hasAbortCheck && isAborted(ctx)) {
        throw createAbortError();
      }
      if (p1Depth !== 1 && ctx.bestMoves !== null && hasTimeExpired(ctx)) {
        ctx.stopSearch = true;
        return;
      }
    }

    const nextSlice = sliceMove[sliceBase + m] ?? 0;
    const nextTwist = twistMove[twistBase + m] ?? 0;
    if ((sliceTwistPrune[nextSlice * TWIST_COUNT + nextTwist] ?? 0) > nextRemaining) {
      continue;
    }

    const nextFlip = flipMove[flipBase + m] ?? 0;
    if ((sliceFlipPrune[nextSlice * FLIP_COUNT + nextFlip] ?? 0) > nextRemaining) {
      continue;
    }

    p1Path[pathIndex] = m;
    runPhase1(ctx, nextTwist, nextFlip, nextSlice, nextRemaining, nextFace, p1Depth);
    if (isStopped(ctx)) {
      return;
    }
  }
}

export function solveKociemba(
  facelets: FaceletString,
  options?: KociembaSearchOptions,
): SolveResult {
  const signal = options?.signal;
  const shouldAbort = options?.shouldAbort;
  const onProgress = options?.onProgress;
  const hasAbortCheck = signal !== undefined || shouldAbort !== undefined;

  if (hasAbortCheck && ((signal?.aborted ?? false) || (shouldAbort?.() ?? false))) {
    throw createAbortError();
  }

  const targetMaxMoves = options?.targetMaxMoves ?? DEFAULT_TARGET_MAX_MOVES;
  if (!Number.isInteger(targetMaxMoves) || targetMaxMoves < 0) {
    throw new RangeError(
      `Invalid targetMaxMoves: expected integer >= 0, received ${String(targetMaxMoves)}`,
    );
  }

  const maxTimeMs = options?.maxTimeMs ?? DEFAULT_MAX_TIME_MS;
  if (!Number.isFinite(maxTimeMs) || maxTimeMs < 0) {
    throw new RangeError(
      `Invalid maxTimeMs: expected finite number >= 0, received ${String(maxTimeMs)}`,
    );
  }

  const validation = validateFacelets(facelets);
  if (!validation.valid) {
    throw new KociembaSolverError(
      'INVALID_FACELETS',
      validation.error ?? 'Invalid facelets',
      validation.code,
    );
  }

  const startTime = performance.now();
  const normalState = fromFacelets(facelets);
  if (isSolved(normalState)) {
    const elapsedMs = Math.max(0, performance.now() - startTime);
    onProgress?.({
      phase: 'done',
      currentDepth: 0,
      nodesExplored: 0,
      bestMoveCount: 0,
      elapsedMs,
    });
    return {
      mode: 'fast',
      moves: [],
      moveCount: 0,
      solveTimeMs: elapsedMs,
      isProvablyOptimal: false,
    };
  }

  const tables = options?.tables ?? getKociembaTables();

  // Build up to 6 unique search orientations (3 URF axes x normal/inverse).
  // Symmetric states (e.g., Superflip) deduplicate to avoid redundant work.
  const axis1Facelets = conjugateFaceletsUrf(facelets);
  const axis2Facelets = conjugateFaceletsUrf(axis1Facelets);
  const axisStates: readonly CubieState[] = [
    normalState,
    fromFacelets(axis1Facelets),
    fromFacelets(axis2Facelets),
  ];

  const orientations: SearchOrientation[] = [];
  const pushUniqueOrientation = (
    state: CubieState,
    axisCount: number,
    inverted: boolean,
  ): void => {
    for (const existing of orientations) {
      if (sameCubieState(existing.state, state)) {
        return;
      }
    }
    const c1 = extractPhase1Coords(state);
    const h1 = getPhase1Prune(tables, c1.slice, c1.twist, c1.flip);
    orientations.push({
      state,
      twist: c1.twist,
      flip: c1.flip,
      slice: c1.slice,
      h1,
      axisCount,
      inverted,
    });
  };

  for (let axisCount = 0; axisCount < axisStates.length; axisCount += 1) {
    const axisState = axisStates[axisCount];
    if (axisState === undefined) {
      continue;
    }
    pushUniqueOrientation(axisState, axisCount, false);
    pushUniqueOrientation(invertCubieState(axisState), axisCount, true);
  }

  let minH1 = MAX_PHASE1_DEPTH;
  for (const ori of orientations) {
    if (ori.h1 < minH1) {
      minH1 = ori.h1;
    }
  }

  const ctx: SearchContext = {
    twistMove: tables.twistMove,
    flipMove: tables.flipMove,
    sliceMove: tables.sliceMove,
    sliceTwistPrune: tables.sliceTwistPrune,
    sliceFlipPrune: tables.sliceFlipPrune,
    cpMove: tables.cpMove,
    udepMove: tables.udepMove,
    spMove: tables.spMove,
    sliceCpPrune: tables.sliceCpPrune,
    sliceUdepPrune: tables.sliceUdepPrune,
    p1Path: new Uint8Array(MAX_PHASE1_DEPTH),
    p2Path: new Uint8Array(MAX_PHASE2_DEPTH),
    cpA: new Uint8Array(CORNER_COUNT),
    cpB: new Uint8Array(CORNER_COUNT),
    epA: new Uint8Array(EDGE_COUNT),
    epB: new Uint8Array(EDGE_COUNT),
    startTime,
    targetMaxMoves,
    softCapTarget: Math.max(targetMaxMoves, 22),
    maxTimeMs,
    graceCapMs: Math.max(maxTimeMs * 4, 500),
    signal,
    shouldAbort,
    hasAbortCheck,
    onProgress,
    activeState: normalState,
    activeAxisCount: 0,
    activeInverted: false,
    nodesExplored: 0,
    lastElapsedMs: 0,
    bestMoves: null,
    bestTotalLen: MAX_PHASE1_DEPTH + MAX_PHASE2_DEPTH + 1,
    stopSearch: false,
  };

  for (let p1Depth = minH1; p1Depth <= MAX_PHASE1_DEPTH; p1Depth += 1) {
    if (ctx.hasAbortCheck && isAborted(ctx)) {
      throw createAbortError();
    }
    if (ctx.stopSearch || (ctx.bestMoves !== null && hasTimeExpired(ctx))) {
      break;
    }
    if (ctx.bestMoves !== null && p1Depth >= ctx.bestTotalLen) {
      break;
    }

    const progressEvent: SolveProgress =
      ctx.bestMoves === null
        ? {
            phase: 'searching',
            subPhase: 'phase1',
            currentDepth: p1Depth,
            nodesExplored: ctx.nodesExplored,
            elapsedMs: getElapsedMs(ctx),
          }
        : {
            phase: 'searching',
            subPhase: 'phase1',
            currentDepth: p1Depth,
            nodesExplored: ctx.nodesExplored,
            bestMoveCount: ctx.bestTotalLen,
            elapsedMs: getElapsedMs(ctx),
          };
    emitProgress(ctx, progressEvent);

    for (const ori of orientations) {
      if (p1Depth < ori.h1) {
        continue;
      }
      ctx.activeState = ori.state;
      ctx.activeAxisCount = ori.axisCount;
      ctx.activeInverted = ori.inverted;
      runPhase1(ctx, ori.twist, ori.flip, ori.slice, p1Depth, NO_LAST_FACE, p1Depth);
      if (isStopped(ctx)) {
        break;
      }
    }
  }

  if (ctx.bestMoves === null) {
    throw new KociembaSolverError(
      'SEARCH_FAILED',
      'Unable to find a Kociemba solution within search depth bounds',
    );
  }

  const finalMoves: Move[] = ctx.bestMoves;
  const solveTimeMs = getElapsedMs(ctx);
  onProgress?.({
    phase: 'done',
    currentDepth: finalMoves.length,
    nodesExplored: ctx.nodesExplored,
    bestMoveCount: finalMoves.length,
    elapsedMs: solveTimeMs,
  });

  return {
    mode: 'fast',
    moves: finalMoves,
    moveCount: finalMoves.length,
    solveTimeMs,
    isProvablyOptimal: false,
  };
}

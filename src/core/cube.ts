import {
  ALL_MOVES,
  BASE_MOVE_PERMUTATIONS,
  CENTER_FACELET_INDICES,
  CLASSIC_PRESETS,
  CORNER_COLORS,
  CORNER_FACELETS,
  EDGE_COLORS,
  EDGE_FACELETS,
  FACE_LAYER,
  FACELET_COUNT,
  FACES,
  OPPOSITE_FACE,
} from './constants';
import { getMoveFace, isMove, NotationError, parseMoves } from './notation';
import type {
  ClassicPreset,
  ClassicPresetId,
  CubieState,
  Face,
  FaceletString,
  Move,
  MovePermutation,
  QuarterTurns,
  Rng,
  ValidationErrorCode,
} from './types';

export const EASY_SCRAMBLE_MIN_LENGTH = 6;
export const EASY_SCRAMBLE_MAX_LENGTH = 8;
export const EASY_SCRAMBLE_DEFAULT_LENGTH = 7;

const CORNER_COUNT = 8;
const EDGE_COUNT = 12;

export interface EasyScramble {
  readonly moves: Move[];
  readonly state: CubieState;
  readonly facelets: FaceletString;
}

export interface ClassicPresetCube {
  readonly preset: ClassicPreset;
  readonly moves: Move[];
  readonly state: CubieState;
  readonly facelets: FaceletString;
}

export class FaceletError extends Error {
  readonly code: ValidationErrorCode;

  constructor(code: ValidationErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'FaceletError';
    this.code = code;
  }
}

function isFaceChar(ch: string): ch is Face {
  return ch === 'U' || ch === 'R' || ch === 'F' || ch === 'D' || ch === 'L' || ch === 'B';
}

function readRequiredNumber(arr: ArrayLike<number>, index: number, label: string): number {
  const value = arr[index];
  if (value === undefined) {
    throw new RangeError(`Missing ${label} entry at index ${String(index)}`);
  }
  return value;
}

function toTuple8(
  arr: readonly number[],
  label: string,
): readonly [number, number, number, number, number, number, number, number] {
  const v0 = readRequiredNumber(arr, 0, label);
  const v1 = readRequiredNumber(arr, 1, label);
  const v2 = readRequiredNumber(arr, 2, label);
  const v3 = readRequiredNumber(arr, 3, label);
  const v4 = readRequiredNumber(arr, 4, label);
  const v5 = readRequiredNumber(arr, 5, label);
  const v6 = readRequiredNumber(arr, 6, label);
  const v7 = readRequiredNumber(arr, 7, label);
  return [v0, v1, v2, v3, v4, v5, v6, v7];
}

function toTuple12(
  arr: readonly number[],
  label: string,
): readonly [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
] {
  const v0 = readRequiredNumber(arr, 0, label);
  const v1 = readRequiredNumber(arr, 1, label);
  const v2 = readRequiredNumber(arr, 2, label);
  const v3 = readRequiredNumber(arr, 3, label);
  const v4 = readRequiredNumber(arr, 4, label);
  const v5 = readRequiredNumber(arr, 5, label);
  const v6 = readRequiredNumber(arr, 6, label);
  const v7 = readRequiredNumber(arr, 7, label);
  const v8 = readRequiredNumber(arr, 8, label);
  const v9 = readRequiredNumber(arr, 9, label);
  const v10 = readRequiredNumber(arr, 10, label);
  const v11 = readRequiredNumber(arr, 11, label);
  return [v0, v1, v2, v3, v4, v5, v6, v7, v8, v9, v10, v11];
}

function composeBasePermutation(face: Face, times: QuarterTurns): MovePermutation {
  const base = BASE_MOVE_PERMUTATIONS[face];
  let cp: number[] = [0, 1, 2, 3, 4, 5, 6, 7];
  let co: number[] = [0, 0, 0, 0, 0, 0, 0, 0];
  let ep: number[] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
  let eo: number[] = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];

  for (let step = 0; step < times; step += 1) {
    const nextCp: number[] = [];
    const nextCo: number[] = [];
    for (let i = 0; i < CORNER_COUNT; i += 1) {
      const src = readRequiredNumber(base.cp, i, 'base.cp');
      const delta = readRequiredNumber(base.co, i, 'base.co');
      nextCp.push(readRequiredNumber(cp, src, 'cp'));
      nextCo.push((readRequiredNumber(co, src, 'co') + delta) % 3);
    }

    const nextEp: number[] = [];
    const nextEo: number[] = [];
    for (let i = 0; i < EDGE_COUNT; i += 1) {
      const src = readRequiredNumber(base.ep, i, 'base.ep');
      const delta = readRequiredNumber(base.eo, i, 'base.eo');
      nextEp.push(readRequiredNumber(ep, src, 'ep'));
      nextEo.push((readRequiredNumber(eo, src, 'eo') + delta) % 2);
    }

    cp = nextCp;
    co = nextCo;
    ep = nextEp;
    eo = nextEo;
  }

  return {
    cp: toTuple8(cp, 'perm.cp'),
    co: toTuple8(co, 'perm.co'),
    ep: toTuple12(ep, 'perm.ep'),
    eo: toTuple12(eo, 'perm.eo'),
  };
}

export const MOVE_PERMUTATIONS: Readonly<Record<Move, MovePermutation>> = {
  U: composeBasePermutation('U', 1),
  "U'": composeBasePermutation('U', 3),
  U2: composeBasePermutation('U', 2),
  R: composeBasePermutation('R', 1),
  "R'": composeBasePermutation('R', 3),
  R2: composeBasePermutation('R', 2),
  F: composeBasePermutation('F', 1),
  "F'": composeBasePermutation('F', 3),
  F2: composeBasePermutation('F', 2),
  D: composeBasePermutation('D', 1),
  "D'": composeBasePermutation('D', 3),
  D2: composeBasePermutation('D', 2),
  L: composeBasePermutation('L', 1),
  "L'": composeBasePermutation('L', 3),
  L2: composeBasePermutation('L', 2),
  B: composeBasePermutation('B', 1),
  "B'": composeBasePermutation('B', 3),
  B2: composeBasePermutation('B', 2),
};

function assertValidStateLengths(state: CubieState): void {
  if (
    state.cp.length !== CORNER_COUNT ||
    state.co.length !== CORNER_COUNT ||
    state.ep.length !== EDGE_COUNT ||
    state.eo.length !== EDGE_COUNT
  ) {
    throw new RangeError(
      `Invalid CubieState array lengths: expected (8,8,12,12), got (${String(state.cp.length)},${String(state.co.length)},${String(state.ep.length)},${String(state.eo.length)})`,
    );
  }
}

function sampleInt(rng: Rng, maxExclusive: number): number {
  const raw = rng();
  if (!Number.isFinite(raw)) {
    throw new RangeError(`RNG must return a finite number, received ${String(raw)}`);
  }
  const upperBound = 1 - Number.EPSILON;
  const clamped = raw <= 0 ? 0 : raw >= upperBound ? upperBound : raw;
  return Math.floor(clamped * maxExclusive);
}

function shuffleUint8Array(arr: Uint8Array, rng: Rng): void {
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = sampleInt(rng, i + 1);
    const current = readRequiredNumber(arr, i, 'shuffle');
    const chosen = readRequiredNumber(arr, j, 'shuffle');
    arr[i] = chosen;
    arr[j] = current;
  }
}

export function createSolvedCube(): CubieState {
  return {
    cp: new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7]),
    co: new Uint8Array(CORNER_COUNT),
    ep: new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]),
    eo: new Uint8Array(EDGE_COUNT),
  };
}

export function cloneCube(state: CubieState): CubieState {
  return {
    cp: new Uint8Array(state.cp),
    co: new Uint8Array(state.co),
    ep: new Uint8Array(state.ep),
    eo: new Uint8Array(state.eo),
  };
}

export function isSolved(state: CubieState): boolean {
  if (
    state.cp.length !== CORNER_COUNT ||
    state.co.length !== CORNER_COUNT ||
    state.ep.length !== EDGE_COUNT ||
    state.eo.length !== EDGE_COUNT
  ) {
    return false;
  }

  for (let i = 0; i < CORNER_COUNT; i += 1) {
    if (state.cp[i] !== i || state.co[i] !== 0) {
      return false;
    }
  }
  for (let i = 0; i < EDGE_COUNT; i += 1) {
    if (state.ep[i] !== i || state.eo[i] !== 0) {
      return false;
    }
  }
  return true;
}

function uint8ArraysEqual(a: Uint8Array, b: Uint8Array): boolean {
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

export function cubiesEqual(a: CubieState, b: CubieState): boolean {
  return (
    uint8ArraysEqual(a.cp, b.cp) &&
    uint8ArraysEqual(a.co, b.co) &&
    uint8ArraysEqual(a.ep, b.ep) &&
    uint8ArraysEqual(a.eo, b.eo)
  );
}

export function getPermutationParity(perm: ArrayLike<number>): 0 | 1 {
  let inversions = 0;
  for (let i = 0; i < perm.length; i += 1) {
    const left = readRequiredNumber(perm, i, 'perm');
    for (let j = i + 1; j < perm.length; j += 1) {
      const right = readRequiredNumber(perm, j, 'perm');
      if (left > right) {
        inversions += 1;
      }
    }
  }
  return (inversions % 2) as 0 | 1;
}

export function applyMove(state: CubieState, move: Move): CubieState {
  if (!isMove(move)) {
    throw new NotationError(move);
  }
  assertValidStateLengths(state);

  const perm = MOVE_PERMUTATIONS[move];
  const cp = new Uint8Array(CORNER_COUNT);
  const co = new Uint8Array(CORNER_COUNT);
  const ep = new Uint8Array(EDGE_COUNT);
  const eo = new Uint8Array(EDGE_COUNT);

  for (let i = 0; i < CORNER_COUNT; i += 1) {
    const src = readRequiredNumber(perm.cp, i, 'perm.cp');
    const delta = readRequiredNumber(perm.co, i, 'perm.co');
    cp[i] = readRequiredNumber(state.cp, src, 'state.cp');
    co[i] = (readRequiredNumber(state.co, src, 'state.co') + delta) % 3;
  }

  for (let i = 0; i < EDGE_COUNT; i += 1) {
    const src = readRequiredNumber(perm.ep, i, 'perm.ep');
    const delta = readRequiredNumber(perm.eo, i, 'perm.eo');
    ep[i] = readRequiredNumber(state.ep, src, 'state.ep');
    eo[i] = (readRequiredNumber(state.eo, src, 'state.eo') + delta) % 2;
  }

  return { cp, co, ep, eo };
}

export function applyMoves(state: CubieState, moves: readonly Move[]): CubieState {
  if (moves.length === 0) {
    return cloneCube(state);
  }

  let current = state;
  for (let i = 0; i < moves.length; i += 1) {
    const move = moves[i];
    if (move === undefined) {
      continue;
    }
    current = applyMove(current, move);
  }
  return current;
}

export function toFacelets(state: CubieState): FaceletString {
  assertValidStateLengths(state);

  const out: string[] = new Array<string>(FACELET_COUNT).fill('');
  for (const face of FACES) {
    out[CENTER_FACELET_INDICES[face]] = face;
  }

  for (let i = 0; i < CORNER_COUNT; i += 1) {
    const piece = readRequiredNumber(state.cp, i, 'state.cp');
    const ori = readRequiredNumber(state.co, i, 'state.co');
    if (!Number.isInteger(piece) || piece < 0 || piece >= CORNER_COUNT) {
      throw new RangeError(
        `Corner piece index out of range at slot ${String(i)}: expected 0..7, received ${String(piece)}`,
      );
    }
    if (!Number.isInteger(ori) || ori < 0 || ori > 2) {
      throw new RangeError(
        `Corner orientation out of range at slot ${String(i)}: expected 0..2, received ${String(ori)}`,
      );
    }
    const faceletTuple = CORNER_FACELETS[i];
    const colorTuple = CORNER_COLORS[piece];
    if (faceletTuple === undefined || colorTuple === undefined) {
      throw new RangeError(`Corner table lookup failed at slot ${String(i)}, piece ${String(piece)}`);
    }
    for (let k = 0; k < 3; k += 1) {
      const targetIndex = faceletTuple[(k + ori) % 3];
      const sticker = colorTuple[k];
      if (targetIndex === undefined || sticker === undefined) {
        throw new RangeError(`Corner sticker lookup failed at slot ${String(i)}, offset ${String(k)}`);
      }
      out[targetIndex] = sticker;
    }
  }

  for (let i = 0; i < EDGE_COUNT; i += 1) {
    const piece = readRequiredNumber(state.ep, i, 'state.ep');
    const ori = readRequiredNumber(state.eo, i, 'state.eo');
    if (!Number.isInteger(piece) || piece < 0 || piece >= EDGE_COUNT) {
      throw new RangeError(
        `Edge piece index out of range at slot ${String(i)}: expected 0..11, received ${String(piece)}`,
      );
    }
    if (!Number.isInteger(ori) || ori < 0 || ori > 1) {
      throw new RangeError(
        `Edge orientation out of range at slot ${String(i)}: expected 0..1, received ${String(ori)}`,
      );
    }
    const faceletTuple = EDGE_FACELETS[i];
    const colorTuple = EDGE_COLORS[piece];
    if (faceletTuple === undefined || colorTuple === undefined) {
      throw new RangeError(`Edge table lookup failed at slot ${String(i)}, piece ${String(piece)}`);
    }
    for (let k = 0; k < 2; k += 1) {
      const targetIndex = faceletTuple[(k + ori) % 2];
      const sticker = colorTuple[k];
      if (targetIndex === undefined || sticker === undefined) {
        throw new RangeError(`Edge sticker lookup failed at slot ${String(i)}, offset ${String(k)}`);
      }
      out[targetIndex] = sticker;
    }
  }

  return out.join('');
}

export function fromFacelets(facelets: FaceletString): CubieState {
  // 1. INVALID_LENGTH
  if (facelets.length !== FACELET_COUNT) {
    throw new FaceletError(
      'INVALID_LENGTH',
      `Facelet string must be exactly ${String(FACELET_COUNT)} characters, received ${String(facelets.length)}`,
    );
  }

  // 2. INVALID_CHAR
  for (let i = 0; i < FACELET_COUNT; i += 1) {
    const ch = facelets.charAt(i);
    if (!isFaceChar(ch)) {
      throw new FaceletError(
        'INVALID_CHAR',
        `Invalid facelet character "${ch}" at index ${String(i)}; expected one of URFDLB`,
      );
    }
  }

  // 3. INVALID_CENTERS
  for (const face of FACES) {
    const centerIndex = CENTER_FACELET_INDICES[face];
    const actual = facelets.charAt(centerIndex);
    if (actual !== face) {
      throw new FaceletError(
        'INVALID_CENTERS',
        `Center facelet at index ${String(centerIndex)} must be "${face}", received "${actual}"`,
      );
    }
  }

  // 4. INVALID_COLOR_COUNTS
  const counts: Record<Face, number> = { U: 0, R: 0, F: 0, D: 0, L: 0, B: 0 };
  for (let i = 0; i < FACELET_COUNT; i += 1) {
    const ch = facelets.charAt(i);
    if (isFaceChar(ch)) {
      counts[ch] += 1;
    }
  }
  for (const face of FACES) {
    const count = counts[face];
    if (count !== 9) {
      throw new FaceletError(
        'INVALID_COLOR_COUNTS',
        `Color "${face}" must appear exactly 9 times, found ${String(count)}`,
      );
    }
  }

  // 5. INVALID_CUBIE (parity codes 6-8 intentionally deferred to src/core/validator.ts)
  const cp = new Uint8Array(CORNER_COUNT);
  const co = new Uint8Array(CORNER_COUNT);
  const seenCorners = new Uint8Array(CORNER_COUNT);

  for (let i = 0; i < CORNER_COUNT; i += 1) {
    const faceletTuple = CORNER_FACELETS[i];
    if (faceletTuple === undefined) {
      throw new FaceletError('INVALID_CUBIE', `Missing corner facelet mapping for slot ${String(i)}`);
    }

    let ori = -1;
    for (let k = 0; k < 3; k += 1) {
      const idx = faceletTuple[k];
      if (idx === undefined) {
        throw new FaceletError('INVALID_CUBIE', `Missing corner facelet index at slot ${String(i)}`);
      }
      const ch = facelets.charAt(idx);
      if (ch === 'U' || ch === 'D') {
        ori = k;
        break;
      }
    }

    if (ori === -1) {
      throw new FaceletError(
        'INVALID_CUBIE',
        `Corner slot ${String(i)} is missing a U/D orientation sticker`,
      );
    }

    const i0 = faceletTuple[ori];
    const i1 = faceletTuple[(ori + 1) % 3];
    const i2 = faceletTuple[(ori + 2) % 3];
    if (i0 === undefined || i1 === undefined || i2 === undefined) {
      throw new FaceletError('INVALID_CUBIE', `Invalid corner index lookup at slot ${String(i)}`);
    }

    const c0 = facelets.charAt(i0);
    const c1 = facelets.charAt(i1);
    const c2 = facelets.charAt(i2);

    let matchedPiece = -1;
    for (let piece = 0; piece < CORNER_COUNT; piece += 1) {
      const colorTuple = CORNER_COLORS[piece];
      if (colorTuple === undefined) {
        continue;
      }
      if (colorTuple[0] === c0 && colorTuple[1] === c1 && colorTuple[2] === c2) {
        matchedPiece = piece;
        break;
      }
    }

    if (matchedPiece === -1) {
      throw new FaceletError(
        'INVALID_CUBIE',
        `Corner slot ${String(i)} has invalid sticker tuple (${c0},${c1},${c2})`,
      );
    }

    if (seenCorners[matchedPiece] === 1) {
      throw new FaceletError(
        'INVALID_CUBIE',
        `Duplicate corner piece ${String(matchedPiece)} detected at slot ${String(i)}`,
      );
    }

    seenCorners[matchedPiece] = 1;
    cp[i] = matchedPiece;
    co[i] = ori;
  }

  const ep = new Uint8Array(EDGE_COUNT);
  const eo = new Uint8Array(EDGE_COUNT);
  const seenEdges = new Uint8Array(EDGE_COUNT);

  for (let i = 0; i < EDGE_COUNT; i += 1) {
    const faceletTuple = EDGE_FACELETS[i];
    if (faceletTuple === undefined) {
      throw new FaceletError('INVALID_CUBIE', `Missing edge facelet mapping for slot ${String(i)}`);
    }

    const c0 = facelets.charAt(faceletTuple[0]);
    const c1 = facelets.charAt(faceletTuple[1]);

    let matchedPiece = -1;
    let matchedOri = 0;
    for (let piece = 0; piece < EDGE_COUNT; piece += 1) {
      const colorTuple = EDGE_COLORS[piece];
      if (colorTuple === undefined) {
        continue;
      }
      if (colorTuple[0] === c0 && colorTuple[1] === c1) {
        matchedPiece = piece;
        matchedOri = 0;
        break;
      }
      if (colorTuple[1] === c0 && colorTuple[0] === c1) {
        matchedPiece = piece;
        matchedOri = 1;
        break;
      }
    }

    if (matchedPiece === -1) {
      throw new FaceletError(
        'INVALID_CUBIE',
        `Edge slot ${String(i)} has invalid sticker pair (${c0},${c1})`,
      );
    }

    if (seenEdges[matchedPiece] === 1) {
      throw new FaceletError(
        'INVALID_CUBIE',
        `Duplicate edge piece ${String(matchedPiece)} detected at slot ${String(i)}`,
      );
    }

    seenEdges[matchedPiece] = 1;
    ep[i] = matchedPiece;
    eo[i] = matchedOri;
  }

  return { cp, co, ep, eo };
}

export function generateRandomStateCube(rng: Rng = Math.random): CubieState {
  const cp = new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7]);
  const co = new Uint8Array(CORNER_COUNT);
  const ep = new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  const eo = new Uint8Array(EDGE_COUNT);

  shuffleUint8Array(cp, rng);
  shuffleUint8Array(ep, rng);

  if (getPermutationParity(cp) !== getPermutationParity(ep)) {
    const first = readRequiredNumber(ep, 0, 'ep');
    const second = readRequiredNumber(ep, 1, 'ep');
    ep[0] = second;
    ep[1] = first;
  }

  let coSum = 0;
  for (let i = 0; i < CORNER_COUNT - 1; i += 1) {
    const twist = sampleInt(rng, 3);
    co[i] = twist;
    coSum += twist;
  }
  co[CORNER_COUNT - 1] = (3 - (coSum % 3)) % 3;

  let eoSum = 0;
  for (let i = 0; i < EDGE_COUNT - 1; i += 1) {
    const flip = sampleInt(rng, 2);
    eo[i] = flip;
    eoSum += flip;
  }
  eo[EDGE_COUNT - 1] = eoSum % 2;

  return { cp, co, ep, eo };
}

function getAllowedNextMoves(prevFace: Face | null): readonly Move[] {
  if (prevFace === null) {
    return ALL_MOVES;
  }
  const disallowOpposite = FACE_LAYER[prevFace] === -1;
  const oppositeFace = OPPOSITE_FACE[prevFace];
  const candidates: Move[] = [];
  for (const move of ALL_MOVES) {
    const face = getMoveFace(move);
    if (face === prevFace) {
      continue;
    }
    if (disallowOpposite && face === oppositeFace) {
      continue;
    }
    candidates.push(move);
  }
  return candidates;
}

export function generateEasyScramble(
  length: number = EASY_SCRAMBLE_DEFAULT_LENGTH,
  rng: Rng = Math.random,
): EasyScramble {
  if (
    !Number.isInteger(length) ||
    length < EASY_SCRAMBLE_MIN_LENGTH ||
    length > EASY_SCRAMBLE_MAX_LENGTH
  ) {
    throw new RangeError(
      `Easy scramble length must be an integer between ${String(EASY_SCRAMBLE_MIN_LENGTH)} and ${String(EASY_SCRAMBLE_MAX_LENGTH)}, received ${String(length)}`,
    );
  }

  for (let attempt = 0; attempt < 8; attempt += 1) {
    const moves: Move[] = [];
    let prevFace: Face | null = null;

    for (let i = 0; i < length; i += 1) {
      const candidates = getAllowedNextMoves(prevFace);
      const picked = candidates[sampleInt(rng, candidates.length)];
      if (picked === undefined) {
        throw new RangeError(`Failed to pick candidate move at step ${String(i)}`);
      }
      moves.push(picked);
      prevFace = getMoveFace(picked);
    }

    const state = applyMoves(createSolvedCube(), moves);
    if (!isSolved(state)) {
      return {
        moves,
        state,
        facelets: toFacelets(state),
      };
    }
  }

  throw new RangeError('Failed to generate a non-solved easy scramble');
}

export function getClassicPreset(id: ClassicPresetId): ClassicPreset {
  for (const preset of CLASSIC_PRESETS) {
    if (preset.id === id) {
      return preset;
    }
  }
  throw new RangeError(`Unknown classic preset id "${id}"`);
}

export function createClassicPresetCube(id: ClassicPresetId): ClassicPresetCube {
  const preset = getClassicPreset(id);
  const moves = parseMoves(preset.notation);
  const state = applyMoves(createSolvedCube(), moves);
  return {
    preset,
    moves,
    state,
    facelets: toFacelets(state),
  };
}

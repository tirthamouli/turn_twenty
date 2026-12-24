import { describe, expect, expectTypeOf, it } from 'vitest';
import type {
  ClassicPreset,
  ClassicPresetId,
  CubieState,
  Face,
  FaceletString,
  Move,
  MovePermutation,
  Rng,
  ValidationErrorCode,
} from '../src/core/types';
import {
  ALL_MOVES,
  BASE_MOVE_PERMUTATIONS,
  CENTER_FACELET_INDICES,
  CLASSIC_PRESETS,
  FACES,
  SOLVED_FACELETS,
} from '../src/core/constants';
import {
  getMoveFace,
  invertMove,
  invertMoves,
  isMove,
  normalizeMoves,
  NotationError,
  parseMoves,
} from '../src/core/notation';
import type { ClassicPresetCube, EasyScramble } from '../src/core/cube';
import {
  applyMove,
  applyMoves,
  cloneCube,
  createClassicPresetCube,
  createSolvedCube,
  cubiesEqual,
  EASY_SCRAMBLE_DEFAULT_LENGTH,
  EASY_SCRAMBLE_MAX_LENGTH,
  EASY_SCRAMBLE_MIN_LENGTH,
  FaceletError,
  fromFacelets,
  generateEasyScramble,
  generateRandomStateCube,
  getClassicPreset,
  getPermutationParity,
  isSolved,
  MOVE_PERMUTATIONS,
  toFacelets,
} from '../src/core/cube';

const VERIFIED_18_MOVE_FACELETS: Readonly<Record<Move, FaceletString>> = {
  U: 'UUUUUUUUUBBBRRRRRRRRRFFFFFFDDDDDDDDDFFFLLLLLLLLLBBBBBB',
  "U'": 'UUUUUUUUUFFFRRRRRRLLLFFFFFFDDDDDDDDDBBBLLLLLLRRRBBBBBB',
  U2: 'UUUUUUUUULLLRRRRRRBBBFFFFFFDDDDDDDDDRRRLLLLLLFFFBBBBBB',
  R: 'UUFUUFUUFRRRRRRRRRFFDFFDFFDDDBDDBDDBLLLLLLLLLUBBUBBUBB',
  "R'": 'UUBUUBUUBRRRRRRRRRFFUFFUFFUDDFDDFDDFLLLLLLLLLDBBDBBDBB',
  R2: 'UUDUUDUUDRRRRRRRRRFFBFFBFFBDDUDDUDDULLLLLLLLLFBBFBBFBB',
  F: 'UUUUUULLLURRURRURRFFFFFFFFFRRRDDDDDDLLDLLDLLDBBBBBBBBB',
  "F'": 'UUUUUURRRDRRDRRDRRFFFFFFFFFLLLDDDDDDLLULLULLUBBBBBBBBB',
  F2: 'UUUUUUDDDLRRLRRLRRFFFFFFFFFUUUDDDDDDLLRLLRLLRBBBBBBBBB',
  D: 'UUUUUUUUURRRRRRFFFFFFFFFLLLDDDDDDDDDLLLLLLBBBBBBBBBRRR',
  "D'": 'UUUUUUUUURRRRRRBBBFFFFFFRRRDDDDDDDDDLLLLLLFFFBBBBBBLLL',
  D2: 'UUUUUUUUURRRRRRLLLFFFFFFBBBDDDDDDDDDLLLLLLRRRBBBBBBFFF',
  L: 'BUUBUUBUURRRRRRRRRUFFUFFUFFFDDFDDFDDLLLLLLLLLBBDBBDBBD',
  "L'": 'FUUFUUFUURRRRRRRRRDFFDFFDFFBDDBDDBDDLLLLLLLLLBBUBBUBBU',
  L2: 'DUUDUUDUURRRRRRRRRBFFBFFBFFUDDUDDUDDLLLLLLLLLBBFBBFBBF',
  B: 'RRRUUUUUURRDRRDRRDFFFFFFFFFDDDDDDLLLULLULLULLBBBBBBBBB',
  "B'": 'LLLUUUUUURRURRURRUFFFFFFFFFDDDDDDRRRDLLDLLDLLBBBBBBBBB',
  B2: 'DDDUUUUUURRLRRLRRLFFFFFFFFFDDDDDDUUURLLRLLRLLBBBBBBBBB',
};

const VERIFIED_PRESET_FACELETS: Readonly<Record<ClassicPresetId, FaceletString>> = {
  checkerboard: 'UDUDUDUDURLRLRLRLRFBFBFBFBFDUDUDUDUDLRLRLRLRLBFBFBFBFB',
  superflip: 'UBULURUFURURFRBRDRFUFLFRFDFDFDLDRDBDLULBLFLDLBUBRBLBDB',
  'cube-in-a-cube': 'FFFFUUFUURRURRUUUURFFRFFRRRBBBDDBDDBDDDLLDLLDLLLLBBLBB',
};

function createMulberry32(seed: number): Rng {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function withReplacedStickers(
  base: FaceletString,
  replacements: readonly (readonly [number, string])[],
): FaceletString {
  const chars = base.split('');
  for (const [index, value] of replacements) {
    chars[index] = value;
  }
  return chars.join('');
}

function withSwappedStickers(base: FaceletString, i: number, j: number): FaceletString {
  const chars = base.split('');
  const a = chars[i];
  const b = chars[j];
  if (a === undefined || b === undefined) {
    throw new Error(`Sticker index out of range: ${String(i)}, ${String(j)}`);
  }
  chars[i] = b;
  chars[j] = a;
  return chars.join('');
}

function expectFaceletError(fn: () => unknown): FaceletError {
  try {
    fn();
  } catch (err: unknown) {
    expect(err).toBeInstanceOf(FaceletError);
    if (err instanceof FaceletError) {
      return err;
    }
  }
  throw new Error('Expected function to throw FaceletError');
}

function assertValidCubieInvariants(cube: CubieState): void {
  expect(cube.cp).toBeInstanceOf(Uint8Array);
  expect(cube.co).toBeInstanceOf(Uint8Array);
  expect(cube.ep).toBeInstanceOf(Uint8Array);
  expect(cube.eo).toBeInstanceOf(Uint8Array);

  expect(cube.cp).toHaveLength(8);
  expect(cube.co).toHaveLength(8);
  expect(cube.ep).toHaveLength(12);
  expect(cube.eo).toHaveLength(12);

  const seenCorners = new Set<number>();
  let coSum = 0;
  for (let i = 0; i < 8; i += 1) {
    const piece = cube.cp[i];
    const twist = cube.co[i];
    if (piece === undefined || twist === undefined) {
      throw new Error(`Missing corner entry at ${String(i)}`);
    }
    expect(piece).toBeGreaterThanOrEqual(0);
    expect(piece).toBeLessThan(8);
    seenCorners.add(piece);
    expect(twist).toBeGreaterThanOrEqual(0);
    expect(twist).toBeLessThan(3);
    coSum += twist;
  }
  expect(seenCorners.size).toBe(8);
  expect(coSum % 3).toBe(0);

  const seenEdges = new Set<number>();
  let eoSum = 0;
  for (let i = 0; i < 12; i += 1) {
    const piece = cube.ep[i];
    const flip = cube.eo[i];
    if (piece === undefined || flip === undefined) {
      throw new Error(`Missing edge entry at ${String(i)}`);
    }
    expect(piece).toBeGreaterThanOrEqual(0);
    expect(piece).toBeLessThan(12);
    seenEdges.add(piece);
    expect(flip).toBeGreaterThanOrEqual(0);
    expect(flip).toBeLessThan(2);
    eoSum += flip;
  }
  expect(seenEdges.size).toBe(12);
  expect(eoSum % 2).toBe(0);

  expect(getPermutationParity(cube.cp)).toBe(getPermutationParity(cube.ep));
}

function assertValidFaceletStructure(facelets: FaceletString): void {
  expect(facelets).toHaveLength(54);
  for (const face of FACES) {
    expect(facelets[CENTER_FACELET_INDICES[face]]).toBe(face);
  }
  const counts: Record<Face, number> = { U: 0, R: 0, F: 0, D: 0, L: 0, B: 0 };
  for (let i = 0; i < facelets.length; i += 1) {
    const ch = facelets[i];
    if (ch === 'U' || ch === 'R' || ch === 'F' || ch === 'D' || ch === 'L' || ch === 'B') {
      counts[ch] += 1;
    } else {
      throw new Error(`Unexpected sticker character "${String(ch)}" at index ${String(i)}`);
    }
  }
  for (const face of FACES) {
    expect(counts[face]).toBe(9);
  }
}

function composeBasePermutation(face: Face, times: 1 | 2 | 3): {
  cp: number[];
  co: number[];
  ep: number[];
  eo: number[];
} {
  const base = BASE_MOVE_PERMUTATIONS[face];
  let cp = [0, 1, 2, 3, 4, 5, 6, 7];
  let co = [0, 0, 0, 0, 0, 0, 0, 0];
  let ep = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
  let eo = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];

  for (let step = 0; step < times; step += 1) {
    const nextCp: number[] = [];
    const nextCo: number[] = [];
    for (let i = 0; i < 8; i += 1) {
      const src = base.cp[i];
      const delta = base.co[i];
      if (src === undefined || delta === undefined) {
        throw new Error(`Missing corner base entry at ${String(i)}`);
      }
      const prevPiece = cp[src];
      const prevOri = co[src];
      if (prevPiece === undefined || prevOri === undefined) {
        throw new Error(`Out-of-range corner index ${String(src)}`);
      }
      nextCp.push(prevPiece);
      nextCo.push((prevOri + delta) % 3);
    }

    const nextEp: number[] = [];
    const nextEo: number[] = [];
    for (let i = 0; i < 12; i += 1) {
      const src = base.ep[i];
      const delta = base.eo[i];
      if (src === undefined || delta === undefined) {
        throw new Error(`Missing edge base entry at ${String(i)}`);
      }
      const prevPiece = ep[src];
      const prevOri = eo[src];
      if (prevPiece === undefined || prevOri === undefined) {
        throw new Error(`Out-of-range edge index ${String(src)}`);
      }
      nextEp.push(prevPiece);
      nextEo.push((prevOri + delta) % 2);
    }

    cp = nextCp;
    co = nextCo;
    ep = nextEp;
    eo = nextEo;
  }

  return { cp, co, ep, eo };
}

describe('Core cube exports and type contracts (src/core/cube.ts)', () => {
  it('exports exact types and constants', () => {
    expectTypeOf<EasyScramble>().toEqualTypeOf<{
      readonly moves: Move[];
      readonly state: CubieState;
      readonly facelets: FaceletString;
    }>();
    expectTypeOf<ClassicPresetCube>().toEqualTypeOf<{
      readonly preset: ClassicPreset;
      readonly moves: Move[];
      readonly state: CubieState;
      readonly facelets: FaceletString;
    }>();
    expectTypeOf(MOVE_PERMUTATIONS).toEqualTypeOf<Readonly<Record<Move, MovePermutation>>>();
    expectTypeOf<FaceletError['code']>().toEqualTypeOf<ValidationErrorCode>();

    expect(EASY_SCRAMBLE_MIN_LENGTH).toBe(6);
    expect(EASY_SCRAMBLE_MAX_LENGTH).toBe(8);
    expect(EASY_SCRAMBLE_DEFAULT_LENGTH).toBe(7);
  });
});

describe('T1: State lifecycle, equality & immutability', () => {
  it('createSolvedCube returns canonical identity Uint8Arrays, isSolved true, and SOLVED_FACELETS', () => {
    const solved = createSolvedCube();
    expect(solved.cp).toBeInstanceOf(Uint8Array);
    expect(solved.co).toBeInstanceOf(Uint8Array);
    expect(solved.ep).toBeInstanceOf(Uint8Array);
    expect(solved.eo).toBeInstanceOf(Uint8Array);

    expect(Array.from(solved.cp)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(Array.from(solved.co)).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
    expect(Array.from(solved.ep)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    expect(Array.from(solved.eo)).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(isSolved(solved)).toBe(true);
    expect(toFacelets(solved)).toBe(SOLVED_FACELETS);

    const second = createSolvedCube();
    expect(cubiesEqual(solved, second)).toBe(true);
    expect(solved.cp).not.toBe(second.cp);
    expect(solved.co).not.toBe(second.co);
    expect(solved.ep).not.toBe(second.ep);
    expect(solved.eo).not.toBe(second.eo);
  });

  it('cloneCube deep-copies all four Uint8Arrays without aliasing', () => {
    const original = applyMoves(createSolvedCube(), ['R', 'U', "F'", 'D2']);
    const cloned = cloneCube(original);

    expect(cubiesEqual(original, cloned)).toBe(true);
    expect(cloned.cp).not.toBe(original.cp);
    expect(cloned.co).not.toBe(original.co);
    expect(cloned.ep).not.toBe(original.ep);
    expect(cloned.eo).not.toBe(original.eo);

    const beforeCp0 = original.cp[0];
    const beforeCo0 = original.co[0];
    const beforeEp0 = original.ep[0];
    const beforeEo0 = original.eo[0];
    if (
      beforeCp0 === undefined ||
      beforeCo0 === undefined ||
      beforeEp0 === undefined ||
      beforeEo0 === undefined
    ) {
      throw new Error('Unexpected empty cubie arrays');
    }

    cloned.cp[0] = (beforeCp0 + 1) % 8;
    cloned.co[0] = (beforeCo0 + 1) % 3;
    cloned.ep[0] = (beforeEp0 + 1) % 12;
    cloned.eo[0] = (beforeEo0 + 1) % 2;

    expect(original.cp[0]).toBe(beforeCp0);
    expect(original.co[0]).toBe(beforeCo0);
    expect(original.ep[0]).toBe(beforeEp0);
    expect(original.eo[0]).toBe(beforeEo0);
    expect(cubiesEqual(original, cloned)).toBe(false);
  });

  it('cubiesEqual detects single-element diffs and length mismatches; isSolved rejects any non-identity state', () => {
    const base = createSolvedCube();

    const diffCp = cloneCube(base);
    diffCp.cp[0] = 1;
    diffCp.cp[1] = 0;
    expect(cubiesEqual(base, diffCp)).toBe(false);
    expect(isSolved(diffCp)).toBe(false);

    const diffCo = cloneCube(base);
    diffCo.co[7] = 1;
    expect(cubiesEqual(base, diffCo)).toBe(false);
    expect(isSolved(diffCo)).toBe(false);

    const diffEp = cloneCube(base);
    diffEp.ep[10] = 11;
    diffEp.ep[11] = 10;
    expect(cubiesEqual(base, diffEp)).toBe(false);
    expect(isSolved(diffEp)).toBe(false);

    const diffEo = cloneCube(base);
    diffEo.eo[5] = 1;
    expect(cubiesEqual(base, diffEo)).toBe(false);
    expect(isSolved(diffEo)).toBe(false);

    const shortCp: CubieState = {
      cp: new Uint8Array([0, 1, 2, 3, 4, 5, 6]),
      co: new Uint8Array(8),
      ep: new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]),
      eo: new Uint8Array(12),
    };
    const shortEp: CubieState = {
      cp: new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7]),
      co: new Uint8Array(8),
      ep: new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]),
      eo: new Uint8Array(12),
    };
    expect(cubiesEqual(base, shortCp)).toBe(false);
    expect(cubiesEqual(base, shortEp)).toBe(false);
    expect(isSolved(shortCp)).toBe(false);
    expect(isSolved(shortEp)).toBe(false);
  });

  it('getPermutationParity computes exact inversion parity (0 even, 1 odd)', () => {
    expect(getPermutationParity([])).toBe(0);
    expect(getPermutationParity([0])).toBe(0);
    expect(getPermutationParity([0, 1, 2, 3, 4, 5, 6, 7])).toBe(0);
    expect(getPermutationParity([1, 2, 0])).toBe(0);
    expect(getPermutationParity([1, 0])).toBe(1);
    expect(getPermutationParity([0, 2, 1])).toBe(1);
    expect(getPermutationParity(new Uint8Array([1, 0, 2, 3, 4, 5, 6, 7]))).toBe(1);
    expect(getPermutationParity(new Uint8Array([1, 0, 3, 2, 4, 5, 6, 7]))).toBe(0);
    expect(getPermutationParity(new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 11, 10]))).toBe(1);
  });

  it('applyMove and applyMoves are pure/immutable and validate runtime arguments', () => {
    const start = createSolvedCube();
    const snapshotCp = Array.from(start.cp);
    const snapshotCo = Array.from(start.co);
    const snapshotEp = Array.from(start.ep);
    const snapshotEo = Array.from(start.eo);

    const afterR = applyMove(start, 'R');
    expect(Array.from(start.cp)).toEqual(snapshotCp);
    expect(Array.from(start.co)).toEqual(snapshotCo);
    expect(Array.from(start.ep)).toEqual(snapshotEp);
    expect(Array.from(start.eo)).toEqual(snapshotEo);
    expect(isSolved(start)).toBe(true);
    expect(isSolved(afterR)).toBe(false);

    const emptyApplied = applyMoves(afterR, []);
    expect(cubiesEqual(emptyApplied, afterR)).toBe(true);
    expect(emptyApplied.cp).not.toBe(afterR.cp);
    expect(emptyApplied.co).not.toBe(afterR.co);
    expect(emptyApplied.ep).not.toBe(afterR.ep);
    expect(emptyApplied.eo).not.toBe(afterR.eo);

    const sequence: Move[] = ['R', 'U', "R'", "U'"];
    const seqCopy = [...sequence];
    const afterSeq = applyMoves(start, sequence);
    expect(sequence).toEqual(seqCopy);
    expect(isSolved(start)).toBe(true);
    expect(isSolved(afterSeq)).toBe(false);

    expect(() => applyMove(start, 'X' as unknown as Move)).toThrow(NotationError);
    expect(() => applyMove(start, 'r' as unknown as Move)).toThrow(NotationError);
    expect(() => applyMove(start, 'R3' as unknown as Move)).toThrow(NotationError);

    const malformedState: CubieState = {
      cp: new Uint8Array(7),
      co: new Uint8Array(8),
      ep: new Uint8Array(12),
      eo: new Uint8Array(12),
    };
    expect(() => applyMove(malformedState, 'U')).toThrow(RangeError);
  });
});

describe('T2: Group-theory laws', () => {
  it('verifies X^4 = I, (X2)^2 = I, and (X prime)^4 = I for all 6 faces', () => {
    for (const face of FACES) {
      let state = createSolvedCube();
      for (let step = 1; step <= 4; step += 1) {
        state = applyMove(state, face);
        if (step < 4) {
          expect(isSolved(state)).toBe(false);
        } else {
          expect(isSolved(state)).toBe(true);
        }
      }

      const halfMove: Move = `${face}2`;
      const onceHalf = applyMove(createSolvedCube(), halfMove);
      expect(isSolved(onceHalf)).toBe(false);
      expect(isSolved(applyMove(onceHalf, halfMove))).toBe(true);

      const ccwMove: Move = `${face}'`;
      let ccwState = createSolvedCube();
      for (let step = 1; step <= 4; step += 1) {
        ccwState = applyMove(ccwState, ccwMove);
        if (step < 4) {
          expect(isSolved(ccwState)).toBe(false);
        } else {
          expect(isSolved(ccwState)).toBe(true);
        }
      }
    }
  });

  it('verifies (R U R prime U prime)^6 = I and not solved at iterations 1..5', () => {
    const sexyMove: readonly Move[] = ['R', 'U', "R'", "U'"];
    let state = createSolvedCube();
    for (let iter = 1; iter <= 6; iter += 1) {
      state = applyMoves(state, sexyMove);
      if (iter < 6) {
        expect(isSolved(state)).toBe(false);
      } else {
        expect(isSolved(state)).toBe(true);
      }
    }
  });

  it('verifies (R U)^105 = I and not solved at any proper divisor or intermediate iteration', () => {
    const ru: readonly Move[] = ['R', 'U'];
    const properDivisors = new Set([1, 3, 5, 7, 15, 21, 35]);
    let state = createSolvedCube();
    for (let iter = 1; iter <= 105; iter += 1) {
      state = applyMoves(state, ru);
      if (properDivisors.has(iter)) {
        expect(isSolved(state)).toBe(false);
      }
      if (iter < 105) {
        expect(isSolved(state)).toBe(false);
      } else {
        expect(isSolved(state)).toBe(true);
      }
    }
  });

  it('verifies M * invertMove(M) = I for all 18 moves from solved and scrambled states', () => {
    const solved = createSolvedCube();
    const scrambled = applyMoves(solved, parseMoves("R U2 F' L D' B2 R' U F"));

    for (const move of ALL_MOVES) {
      const inv = invertMove(move);
      const fromSolved = applyMoves(solved, [move, inv]);
      expect(isSolved(fromSolved)).toBe(true);

      const fromScrambled = applyMoves(scrambled, [move, inv]);
      expect(cubiesEqual(fromScrambled, scrambled)).toBe(true);
    }
  });

  it('verifies moves followed by invertMoves(moves) restores original state across multi-move algorithms', () => {
    const algorithms = [
      parseMoves("R U R' U' R' F R2 U' R' U' R U R' F'"),
      parseMoves("F R U' R' U' R U R' F' R U R' U' R' F R F'"),
      parseMoves("D2 L' B2 U F' R2 D L B' U2 F"),
    ];
    const startStates = [createSolvedCube(), applyMoves(createSolvedCube(), ['F', 'R2', "U'", 'B'])];

    for (const start of startStates) {
      for (const alg of algorithms) {
        const applied = applyMoves(start, alg);
        expect(cubiesEqual(applied, start)).toBe(false);
        const restored = applyMoves(applied, invertMoves(alg));
        expect(cubiesEqual(restored, start)).toBe(true);
      }
    }
  });

  it('verifies MOVE_PERMUTATIONS matches repeated BASE_MOVE_PERMUTATIONS composition for all 18 moves', () => {
    expect(Object.keys(MOVE_PERMUTATIONS)).toHaveLength(18);
    for (const face of FACES) {
      const entries: readonly (readonly [Move, 1 | 2 | 3])[] = [
        [face, 1],
        [`${face}2`, 2],
        [`${face}'`, 3],
      ];
      for (const [move, turns] of entries) {
        const expected = composeBasePermutation(face, turns);
        const actual = MOVE_PERMUTATIONS[move];
        expect(Array.from(actual.cp)).toEqual(expected.cp);
        expect(Array.from(actual.co)).toEqual(expected.co);
        expect(Array.from(actual.ep)).toEqual(expected.ep);
        expect(Array.from(actual.eo)).toEqual(expected.eo);
      }
    }
  });
});

describe('T3: Hardcoded 54-char URFDLB FaceletString outputs for all 18 single moves', () => {
  it('matches exact verified 54-char URFDLB string and fromFacelets round-trip for every move in ALL_MOVES', () => {
    expect(ALL_MOVES).toHaveLength(18);
    const solved = createSolvedCube();

    for (const move of ALL_MOVES) {
      const expectedFacelets = VERIFIED_18_MOVE_FACELETS[move];
      const movedState = applyMove(solved, move);
      const actualFacelets = toFacelets(movedState);

      expect(actualFacelets).toBe(expectedFacelets);
      expect(cubiesEqual(fromFacelets(expectedFacelets), movedState)).toBe(true);
    }
  });
});

describe('T4: Exact cubie <-> facelet bijection', () => {
  it('round-trips solved, all 18 single moves, and all 3 classic presets identically', () => {
    const states: CubieState[] = [createSolvedCube()];
    for (const move of ALL_MOVES) {
      states.push(applyMove(createSolvedCube(), move));
    }
    for (const preset of CLASSIC_PRESETS) {
      states.push(createClassicPresetCube(preset.id).state);
    }

    for (const state of states) {
      const facelets = toFacelets(state);
      assertValidFaceletStructure(facelets);
      const parsed = fromFacelets(facelets);
      expect(cubiesEqual(parsed, state)).toBe(true);
      expect(toFacelets(parsed)).toBe(facelets);
    }
  });

  it('round-trips 100 seeded random-state cubes with exact 54-char structure, fixed centers, and 9 stickers per color', () => {
    const rng = createMulberry32(0x20260410);
    for (let i = 0; i < 100; i += 1) {
      const state = generateRandomStateCube(rng);
      const facelets = toFacelets(state);
      assertValidFaceletStructure(facelets);
      const parsed = fromFacelets(facelets);
      expect(cubiesEqual(parsed, state)).toBe(true);
      expect(toFacelets(parsed)).toBe(facelets);
    }
  });
});

describe('T5: generateRandomStateCube(rng) invariants & determinism', () => {
  it('produces valid parity, twist, flip, and permutation bijections across 100 seeded calls', () => {
    const rng = createMulberry32(0xdeadbeef);
    const uniqueFacelets = new Set<FaceletString>();

    for (let i = 0; i < 100; i += 1) {
      const cube = generateRandomStateCube(rng);
      assertValidCubieInvariants(cube);
      expect(Object.keys(cube).sort()).toEqual(['co', 'cp', 'eo', 'ep']);
      uniqueFacelets.add(toFacelets(cube));
    }

    expect(uniqueFacelets.size).toBe(100);
  });

  it('is deterministic for identical seeds, differs for distinct seeds, and works with default RNG', () => {
    const a = generateRandomStateCube(createMulberry32(1337));
    const b = generateRandomStateCube(createMulberry32(1337));
    const c = generateRandomStateCube(createMulberry32(7331));

    expect(cubiesEqual(a, b)).toBe(true);
    expect(cubiesEqual(a, c)).toBe(false);

    const defaultCube = generateRandomStateCube();
    assertValidCubieInvariants(defaultCube);
  });

  it('handles boundary RNG values (0 and 1 - 1e-12) and rejects NaN/Infinity with RangeError', () => {
    const zeroCube = generateRandomStateCube(() => 0);
    assertValidCubieInvariants(zeroCube);

    const upperCube = generateRandomStateCube(() => 1 - 1e-12);
    assertValidCubieInvariants(upperCube);

    expect(() => generateRandomStateCube(() => Number.NaN)).toThrow(RangeError);
    expect(() => generateRandomStateCube(() => Number.POSITIVE_INFINITY)).toThrow(RangeError);
    expect(() => generateRandomStateCube(() => Number.NEGATIVE_INFINITY)).toThrow(RangeError);
  });
});

describe('T6: generateEasyScramble(length, rng) invariants & validation', () => {
  it('defaults to 7 moves and strictly validates integer length in [6, 8]', () => {
    const defaultWithSeed = generateEasyScramble(undefined, createMulberry32(42));
    expect(defaultWithSeed.moves).toHaveLength(EASY_SCRAMBLE_DEFAULT_LENGTH);
    expect(defaultWithSeed.moves).toHaveLength(7);

    const defaultRngScramble = generateEasyScramble();
    expect(defaultRngScramble.moves).toHaveLength(7);
    expect(isSolved(defaultRngScramble.state)).toBe(false);

    const invalidLengths = [5, 9, 0, -1, 6.5, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY];
    for (const badLength of invalidLengths) {
      expect(() => generateEasyScramble(badLength, createMulberry32(99))).toThrow(RangeError);
    }
  });

  it('produces 60 canonical non-canceling non-solved scrambles across lengths 6, 7, and 8', () => {
    const lengths = [6, 7, 8] as const;

    for (const len of lengths) {
      const rng = createMulberry32(1000 + len);
      for (let i = 0; i < 20; i += 1) {
        const scramble = generateEasyScramble(len, rng);
        expect(scramble.moves).toHaveLength(len);
        for (const move of scramble.moves) {
          expect(isMove(move)).toBe(true);
        }

        for (let k = 1; k < scramble.moves.length; k += 1) {
          const prev = scramble.moves[k - 1];
          const curr = scramble.moves[k];
          if (prev === undefined || curr === undefined) {
            throw new Error(`Missing scramble move at index ${String(k)}`);
          }
          expect(getMoveFace(curr)).not.toBe(getMoveFace(prev));
        }

        expect(normalizeMoves(scramble.moves)).toEqual(scramble.moves);

        const expectedState = applyMoves(createSolvedCube(), scramble.moves);
        expect(cubiesEqual(scramble.state, expectedState)).toBe(true);
        expect(scramble.facelets).toBe(toFacelets(scramble.state));
        expect(isSolved(scramble.state)).toBe(false);
      }
    }
  });

  it('is deterministic with identical seeded PRNG and guards boundary/non-finite RNG outputs', () => {
    const a = generateEasyScramble(7, createMulberry32(555));
    const b = generateEasyScramble(7, createMulberry32(555));
    expect(a.moves).toEqual(b.moves);
    expect(cubiesEqual(a.state, b.state)).toBe(true);
    expect(a.facelets).toBe(b.facelets);

    const zeroBoundary = generateEasyScramble(6, () => 0);
    expect(zeroBoundary.moves).toHaveLength(6);
    expect(normalizeMoves(zeroBoundary.moves)).toEqual(zeroBoundary.moves);
    expect(isSolved(zeroBoundary.state)).toBe(false);

    const upperBoundary = generateEasyScramble(8, () => 1 - 1e-12);
    expect(upperBoundary.moves).toHaveLength(8);
    expect(normalizeMoves(upperBoundary.moves)).toEqual(upperBoundary.moves);
    expect(isSolved(upperBoundary.state)).toBe(false);

    expect(() => generateEasyScramble(7, () => Number.NaN)).toThrow(RangeError);
    expect(() => generateEasyScramble(7, () => Number.POSITIVE_INFINITY)).toThrow(RangeError);
  });
});

describe('T7: Classic presets (Checkerboard, Superflip, Cube-in-a-Cube)', () => {
  it('getClassicPreset returns exact metadata for all 3 ids and throws RangeError on unknown id', () => {
    for (const expected of CLASSIC_PRESETS) {
      const actual = getClassicPreset(expected.id);
      expect(actual).toEqual(expected);
    }

    expect(() => getClassicPreset('unknown-preset' as unknown as ClassicPresetId)).toThrow(
      RangeError,
    );
    expect(() => createClassicPresetCube('unknown-preset' as unknown as ClassicPresetId)).toThrow(
      RangeError,
    );
  });

  it('builds Checkerboard with 6 moves, exact facelets, and order 2', () => {
    const built = createClassicPresetCube('checkerboard');
    expect(built.preset.id).toBe('checkerboard');
    expect(built.moves).toEqual(parseMoves('R2 L2 U2 D2 F2 B2'));
    expect(built.moves).toHaveLength(6);
    expect(built.facelets).toBe(VERIFIED_PRESET_FACELETS.checkerboard);
    expect(toFacelets(built.state)).toBe(built.facelets);
    expect(isSolved(built.state)).toBe(false);
    expect(isSolved(applyMoves(built.state, built.moves))).toBe(true);
  });

  it('builds Superflip with 20 moves, identity permutations, all 12 edges flipped, exact facelets, and order 2', () => {
    const built = createClassicPresetCube('superflip');
    expect(built.preset.id).toBe('superflip');
    expect(built.moves).toHaveLength(20);
    expect(Array.from(built.state.cp)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(Array.from(built.state.co)).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
    expect(Array.from(built.state.ep)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    expect(Array.from(built.state.eo)).toEqual([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]);
    expect(built.facelets).toBe(VERIFIED_PRESET_FACELETS.superflip);
    expect(toFacelets(built.state)).toBe(built.facelets);
    expect(isSolved(built.state)).toBe(false);
    expect(isSolved(applyMoves(built.state, built.moves))).toBe(true);
  });

  it('builds Cube-in-a-Cube with 15 moves, exact facelets, valid parity, and exact fromFacelets round-trip', () => {
    const built = createClassicPresetCube('cube-in-a-cube');
    expect(built.preset.id).toBe('cube-in-a-cube');
    expect(built.moves).toEqual(parseMoves("F L F U' R U F2 L2 U' L' B D' B' L2 U"));
    expect(built.moves).toHaveLength(15);
    expect(built.facelets).toBe(VERIFIED_PRESET_FACELETS['cube-in-a-cube']);
    expect(toFacelets(built.state)).toBe(built.facelets);
    expect(isSolved(built.state)).toBe(false);
    assertValidCubieInvariants(built.state);
    expect(cubiesEqual(fromFacelets(built.facelets), built.state)).toBe(true);
  });

  it('createClassicPresetCube returns fresh independent state and moves on each call', () => {
    const first = createClassicPresetCube('checkerboard');
    const second = createClassicPresetCube('checkerboard');

    expect(first.moves).not.toBe(second.moves);
    expect(first.state.cp).not.toBe(second.state.cp);
    expect(first.state.co).not.toBe(second.state.co);
    expect(first.state.ep).not.toBe(second.state.ep);
    expect(first.state.eo).not.toBe(second.state.eo);

    first.moves.push('U');
    first.state.cp[0] = 7;

    expect(second.moves).toHaveLength(6);
    expect(second.state.cp[0]).toBe(0);
  });
});

describe('T8: fromFacelets invalid input handling & toFacelets bounds safety', () => {
  it('FaceletError preserves code, message, name, and ErrorOptions cause', () => {
    const cause = new Error('root');
    const err = new FaceletError('INVALID_CUBIE', 'bad cubie', { cause });
    expect(err).toBeInstanceOf(Error);
    expect(err).toBeInstanceOf(FaceletError);
    expect(err.name).toBe('FaceletError');
    expect(err.code).toBe('INVALID_CUBIE');
    expect(err.message).toBe('bad cubie');
    expect(err.cause).toBe(cause);
  });

  it('throws FaceletError(INVALID_LENGTH) for empty, 53-char, and 55-char inputs', () => {
    const inputs = ['', SOLVED_FACELETS.slice(0, 53), `${SOLVED_FACELETS}U`];
    for (const input of inputs) {
      const err = expectFaceletError(() => fromFacelets(input));
      expect(err.code).toBe('INVALID_LENGTH');
    }
  });

  it('throws FaceletError(INVALID_CHAR) for lowercase or non-URFDLB characters', () => {
    const lower = withReplacedStickers(SOLVED_FACELETS, [[0, 'u']]);
    const unknown = withReplacedStickers(SOLVED_FACELETS, [[10, 'X']]);

    expect(expectFaceletError(() => fromFacelets(lower)).code).toBe('INVALID_CHAR');
    expect(expectFaceletError(() => fromFacelets(unknown)).code).toBe('INVALID_CHAR');
  });

  it('throws FaceletError(INVALID_CENTERS) when centers are swapped while preserving 9 of each color', () => {
    const swappedCenters = withSwappedStickers(
      SOLVED_FACELETS,
      CENTER_FACELET_INDICES.U,
      CENTER_FACELET_INDICES.D,
    );
    expect(expectFaceletError(() => fromFacelets(swappedCenters)).code).toBe('INVALID_CENTERS');
  });

  it('throws FaceletError(INVALID_COLOR_COUNTS) when centers are valid but color counts are not 9 each', () => {
    const tenUeightR = withReplacedStickers(SOLVED_FACELETS, [[9, 'U']]);
    expect(expectFaceletError(() => fromFacelets(tenUeightR)).code).toBe('INVALID_COLOR_COUNTS');
  });

  it('throws FaceletError(INVALID_CUBIE) for impossible/mirrored corners, missing U/D corners, duplicate corners, impossible edges, and duplicate edges', () => {
    // (a1) Mirrored URF corner: swap facelets 9 (R) and 20 (F) on corner 0 -> [U, F, R]
    const mirroredCorner = withSwappedStickers(SOLVED_FACELETS, 9, 20);
    assertValidFaceletStructure(mirroredCorner);
    expect(expectFaceletError(() => fromFacelets(mirroredCorner)).code).toBe('INVALID_CUBIE');

    // (a2) Corner missing U/D sticker: swap 8 (U on URF) with 18 (F on UFL) -> [F, R, F] and [U, U, L]
    const missingUdCorner = withSwappedStickers(SOLVED_FACELETS, 8, 18);
    assertValidFaceletStructure(missingUdCorner);
    expect(expectFaceletError(() => fromFacelets(missingUdCorner)).code).toBe('INVALID_CUBIE');

    // (b) Duplicate corner pieces (two URF + two DLF; all 8 corners individually valid, 9 per color)
    // Corner 1 [6, 18, 38] -> [U, R, F]; Corner 4 [29, 26, 15] -> [D, L, F]
    const duplicateCorner = withReplacedStickers(SOLVED_FACELETS, [
      [6, 'U'],
      [18, 'R'],
      [38, 'F'],
      [29, 'D'],
      [26, 'L'],
      [15, 'F'],
    ]);
    assertValidFaceletStructure(duplicateCorner);
    expect(expectFaceletError(() => fromFacelets(duplicateCorner)).code).toBe('INVALID_CUBIE');

    // (c) Impossible opposite-color edge: swap 10 (R of UR) with 32 (D of DR) -> [U, D] and [R, R]
    const impossibleEdge = withSwappedStickers(SOLVED_FACELETS, 10, 32);
    assertValidFaceletStructure(impossibleEdge);
    expect(expectFaceletError(() => fromFacelets(impossibleEdge)).code).toBe('INVALID_CUBIE');

    // (d) Duplicate edge pieces (two UR + two DL; all 12 edges individually valid, 9 per color)
    // Edge 2 [3, 37] -> [U, R]; Edge 4 [32, 16] -> [D, L]
    const duplicateEdge = withReplacedStickers(SOLVED_FACELETS, [
      [3, 'U'],
      [37, 'R'],
      [32, 'D'],
      [16, 'L'],
    ]);
    assertValidFaceletStructure(duplicateEdge);
    expect(expectFaceletError(() => fromFacelets(duplicateEdge)).code).toBe('INVALID_CUBIE');
  });

  it('enforces deterministic validation priority: length -> char -> centers -> color counts -> cubies', () => {
    // Length + invalid char -> INVALID_LENGTH
    const lenAndChar = 'X'.repeat(53);
    expect(expectFaceletError(() => fromFacelets(lenAndChar)).code).toBe('INVALID_LENGTH');

    // Invalid char at center position -> INVALID_CHAR (not INVALID_CENTERS)
    const charAtCenter = withReplacedStickers(SOLVED_FACELETS, [[CENTER_FACELET_INDICES.U, 'X']]);
    expect(expectFaceletError(() => fromFacelets(charAtCenter)).code).toBe('INVALID_CHAR');

    // Wrong center + wrong color counts -> INVALID_CENTERS (not INVALID_COLOR_COUNTS)
    const centerAndCounts = withReplacedStickers(SOLVED_FACELETS, [[CENTER_FACELET_INDICES.U, 'D']]);
    expect(expectFaceletError(() => fromFacelets(centerAndCounts)).code).toBe('INVALID_CENTERS');

    // Wrong color counts + invalid corner -> INVALID_COLOR_COUNTS (not INVALID_CUBIE)
    const countsAndCubie = withReplacedStickers(SOLVED_FACELETS, [[8, 'R']]);
    expect(expectFaceletError(() => fromFacelets(countsAndCubie)).code).toBe('INVALID_COLOR_COUNTS');
  });

  it('defers parity checks (codes 6-8) to validator so structurally valid unsolvable states still parse', () => {
    // Single corner twist on URF (co[0] = 1)
    const twisted = createSolvedCube();
    twisted.co[0] = 1;
    const twistedFacelets = toFacelets(twisted);
    expect(cubiesEqual(fromFacelets(twistedFacelets), twisted)).toBe(true);

    // Single edge flip on UR (eo[0] = 1)
    const flipped = createSolvedCube();
    flipped.eo[0] = 1;
    const flippedFacelets = toFacelets(flipped);
    expect(cubiesEqual(fromFacelets(flippedFacelets), flipped)).toBe(true);

    // Single edge swap (odd permutation parity)
    const oddSwap = createSolvedCube();
    oddSwap.ep[0] = 1;
    oddSwap.ep[1] = 0;
    const oddSwapFacelets = toFacelets(oddSwap);
    expect(cubiesEqual(fromFacelets(oddSwapFacelets), oddSwap)).toBe(true);
  });

  it('toFacelets throws RangeError on malformed array lengths or out-of-range piece/orientation entries', () => {
    const solved = createSolvedCube();

    expect(() =>
      toFacelets({ ...solved, cp: new Uint8Array([0, 1, 2, 3, 4, 5, 6]) }),
    ).toThrow(RangeError);
    expect(() => toFacelets({ ...solved, co: new Uint8Array(9) })).toThrow(RangeError);
    expect(() =>
      toFacelets({ ...solved, ep: new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) }),
    ).toThrow(RangeError);
    expect(() => toFacelets({ ...solved, eo: new Uint8Array(13) })).toThrow(RangeError);

    const badCp = cloneCube(solved);
    badCp.cp[0] = 8;
    expect(() => toFacelets(badCp)).toThrow(RangeError);

    const badCo = cloneCube(solved);
    badCo.co[0] = 3;
    expect(() => toFacelets(badCo)).toThrow(RangeError);

    const badEp = cloneCube(solved);
    badEp.ep[0] = 12;
    expect(() => toFacelets(badEp)).toThrow(RangeError);

    const badEo = cloneCube(solved);
    badEo.eo[0] = 2;
    expect(() => toFacelets(badEo)).toThrow(RangeError);
  });
});

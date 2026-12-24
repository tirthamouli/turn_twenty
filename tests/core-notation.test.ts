import { describe, expect, expectTypeOf, it } from 'vitest';
import type {
  Axis,
  ClassicPreset,
  ClassicPresetId,
  CornerName,
  CubieState,
  CubieTransform,
  EdgeName,
  Face,
  FaceletString,
  Modifier,
  Move,
  MovePermutation,
  NotationErrorCode,
  QuarterTurns,
  QuatTuple,
  Rng,
  SolvePhase,
  SolveProgress,
  SolverMode,
  SolveResult,
  SolveSubPhase,
  ValidationErrorCode,
  ValidationResult,
  Vec3Tuple,
} from '../src/core/types';
import {
  ALL_MOVES,
  AXIS_CANONICAL_FACES,
  BASE_MOVE_PERMUTATIONS,
  CENTER_FACELET_INDICES,
  CLASSIC_PRESETS,
  CORNER_COLORS,
  CORNER_FACELETS,
  CORNER_NAMES,
  CORNER_POSITIONS,
  CUBIE_BODY_COLOR,
  EDGE_COLORS,
  EDGE_FACELETS,
  EDGE_NAMES,
  EDGE_POSITIONS,
  FACE_AXIS,
  FACE_CW_AXIS_SIGN,
  FACE_LAYER,
  FACE_NORMALS,
  FACE_OFFSET,
  FACELET_COUNT,
  FACES,
  MODIFIERS,
  OPPOSITE_FACE,
  PLAIN_ENGLISH_FACE_NAMES,
  SOLVED_FACELETS,
  WCA_STICKER_COLORS,
} from '../src/core/constants';
import {
  formatMoves,
  getMoveFace,
  getMoveModifier,
  getMoveQuarterTurns,
  invertMove,
  invertMoves,
  isFace,
  isMove,
  makeMove,
  normalizeMoves,
  NotationError,
  parseMove,
  parseMoves,
  plainEnglishMoveLabel,
} from '../src/core/notation';

interface PlainCubieArrays {
  readonly cp: readonly number[];
  readonly co: readonly number[];
  readonly ep: readonly number[];
  readonly eo: readonly number[];
}

const IDENTITY_ARRAYS: PlainCubieArrays = {
  cp: [0, 1, 2, 3, 4, 5, 6, 7],
  co: [0, 0, 0, 0, 0, 0, 0, 0],
  ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
  eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
};

function composePermutation(
  state: PlainCubieArrays,
  movePerm: MovePermutation,
): PlainCubieArrays {
  const cp: number[] = [];
  const co: number[] = [];
  for (let i = 0; i < 8; i += 1) {
    const srcIdx = movePerm.cp[i];
    const delta = movePerm.co[i];
    if (srcIdx === undefined || delta === undefined) {
      throw new Error(`Missing corner move permutation entry at ${String(i)}`);
    }
    const prevPiece = state.cp[srcIdx];
    const prevOri = state.co[srcIdx];
    if (prevPiece === undefined || prevOri === undefined) {
      throw new Error(`Out-of-range corner index ${String(srcIdx)}`);
    }
    cp.push(prevPiece);
    co.push((prevOri + delta) % 3);
  }

  const ep: number[] = [];
  const eo: number[] = [];
  for (let i = 0; i < 12; i += 1) {
    const srcIdx = movePerm.ep[i];
    const delta = movePerm.eo[i];
    if (srcIdx === undefined || delta === undefined) {
      throw new Error(`Missing edge move permutation entry at ${String(i)}`);
    }
    const prevPiece = state.ep[srcIdx];
    const prevOri = state.eo[srcIdx];
    if (prevPiece === undefined || prevOri === undefined) {
      throw new Error(`Out-of-range edge index ${String(srcIdx)}`);
    }
    ep.push(prevPiece);
    eo.push((prevOri + delta) % 2);
  }

  return { cp, co, ep, eo };
}

function permutationParity(perm: readonly number[]): number {
  let inversions = 0;
  for (let i = 0; i < perm.length; i += 1) {
    const left = perm[i];
    if (left === undefined) {
      throw new Error(`Missing permutation entry at ${String(i)}`);
    }
    for (let j = i + 1; j < perm.length; j += 1) {
      const right = perm[j];
      if (right === undefined) {
        throw new Error(`Missing permutation entry at ${String(j)}`);
      }
      if (left > right) {
        inversions += 1;
      }
    }
  }
  return inversions % 2;
}

function expectNotationError(fn: () => unknown): NotationError {
  try {
    fn();
  } catch (err: unknown) {
    expect(err).toBeInstanceOf(NotationError);
    if (err instanceof NotationError) {
      return err;
    }
  }
  throw new Error('Expected function to throw NotationError');
}

describe('Core shared domain type contracts (src/core/types.ts)', () => {
  it('exports exact primitive union, tuple, and interface contracts', () => {
    expectTypeOf<Face>().toEqualTypeOf<'U' | 'D' | 'L' | 'R' | 'F' | 'B'>();
    expectTypeOf<Modifier>().toEqualTypeOf<'' | "'" | '2'>();
    expectTypeOf<Move>().toEqualTypeOf<`${Face}${Modifier}`>();
    expectTypeOf<Axis>().toEqualTypeOf<'x' | 'y' | 'z'>();
    expectTypeOf<QuarterTurns>().toEqualTypeOf<1 | 2 | 3>();
    expectTypeOf<FaceletString>().toEqualTypeOf<string>();
    expectTypeOf<CornerName>().toEqualTypeOf<
      'URF' | 'UFL' | 'ULB' | 'UBR' | 'DFR' | 'DLF' | 'DBL' | 'DRB'
    >();
    expectTypeOf<EdgeName>().toEqualTypeOf<
      'UR' | 'UF' | 'UL' | 'UB' | 'DR' | 'DF' | 'DL' | 'DB' | 'FR' | 'FL' | 'BL' | 'BR'
    >();
    expectTypeOf<Rng>().toEqualTypeOf<() => number>();
    expectTypeOf<ValidationErrorCode>().toEqualTypeOf<
      | 'INVALID_LENGTH'
      | 'INVALID_CHAR'
      | 'INVALID_CENTERS'
      | 'INVALID_COLOR_COUNTS'
      | 'INVALID_CUBIE'
      | 'CORNER_TWIST_PARITY'
      | 'EDGE_FLIP_PARITY'
      | 'PERMUTATION_PARITY'
    >();
    expectTypeOf<NotationErrorCode>().toEqualTypeOf<'INVALID_MOVE_TOKEN'>();
    expectTypeOf<Vec3Tuple>().toEqualTypeOf<readonly [number, number, number]>();
    expectTypeOf<QuatTuple>().toEqualTypeOf<readonly [number, number, number, number]>();
    expectTypeOf<ClassicPresetId>().toEqualTypeOf<
      'checkerboard' | 'superflip' | 'cube-in-a-cube'
    >();
    expectTypeOf<SolverMode>().toEqualTypeOf<'fast' | 'optimal'>();
    expectTypeOf<SolvePhase>().toEqualTypeOf<
      'initializing' | 'searching' | 'done' | 'cancelled' | 'error'
    >();
    expectTypeOf<SolveSubPhase>().toEqualTypeOf<'phase1' | 'phase2'>();

    expectTypeOf<CubieState>().toEqualTypeOf<{
      readonly cp: Uint8Array;
      readonly co: Uint8Array;
      readonly ep: Uint8Array;
      readonly eo: Uint8Array;
    }>();
    expectTypeOf<MovePermutation>().toEqualTypeOf<{
      readonly cp: readonly [number, number, number, number, number, number, number, number];
      readonly co: readonly [number, number, number, number, number, number, number, number];
      readonly ep: readonly [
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
      ];
      readonly eo: readonly [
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
      ];
    }>();
    expectTypeOf<ValidationResult>().toEqualTypeOf<{
      readonly valid: boolean;
      readonly error?: string;
      readonly code?: ValidationErrorCode;
    }>();
    expectTypeOf<CubieTransform>().toEqualTypeOf<{
      readonly id: string;
      readonly homePosition: Vec3Tuple;
      readonly position: Vec3Tuple;
      readonly quaternion: QuatTuple;
    }>();
    expectTypeOf<ClassicPreset>().toEqualTypeOf<{
      readonly id: ClassicPresetId;
      readonly name: string;
      readonly notation: string;
      readonly description: string;
    }>();
    expectTypeOf<SolveProgress>().toEqualTypeOf<{
      readonly phase: SolvePhase;
      readonly subPhase?: SolveSubPhase;
      readonly currentDepth?: number;
      readonly nodesExplored?: number;
      readonly bestMoveCount?: number;
      readonly elapsedMs: number;
      readonly message?: string;
    }>();
    expectTypeOf<SolveResult>().toEqualTypeOf<{
      readonly mode: SolverMode;
      readonly moves: readonly Move[];
      readonly moveCount: number;
      readonly solveTimeMs: number;
      readonly isProvablyOptimal: boolean;
    }>();

    const cubie: CubieState = {
      cp: new Uint8Array(8),
      co: new Uint8Array(8),
      ep: new Uint8Array(12),
      eo: new Uint8Array(12),
    };
    const validation: ValidationResult = {
      valid: false,
      code: 'CORNER_TWIST_PARITY',
      error: 'Corner twist sum is not divisible by 3',
    };
    const transform: CubieTransform = {
      id: 'cubie_1_1_1',
      homePosition: [1, 1, 1],
      position: [1, 1, 1],
      quaternion: [0, 0, 0, 1],
    };
    const progress: SolveProgress = {
      phase: 'searching',
      subPhase: 'phase1',
      currentDepth: 7,
      nodesExplored: 1024,
      bestMoveCount: 20,
      elapsedMs: 12.5,
      message: 'Searching phase 1',
    };
    const result: SolveResult = {
      mode: 'fast',
      moves: ['R', 'U', "R'"],
      moveCount: 3,
      solveTimeMs: 4.2,
      isProvablyOptimal: false,
    };

    expect(cubie.cp.length).toBe(8);
    expect(validation.valid).toBe(false);
    expect(transform.quaternion[3]).toBe(1);
    expect(progress.phase).toBe('searching');
    expect(result.moveCount).toBe(result.moves.length);
  });
});

describe('T1: Constants & WCA / Kociemba Structural Invariants', () => {
  it('defines FACES in URFDLB order, MODIFIERS, and 18 unique ALL_MOVES in FACES x MODIFIERS order', () => {
    expect(FACES).toEqual(['U', 'R', 'F', 'D', 'L', 'B']);
    expect(MODIFIERS).toEqual(['', "'", '2']);
    expect(ALL_MOVES).toHaveLength(18);
    expect(new Set(ALL_MOVES).size).toBe(18);

    const expectedMoves: Move[] = [];
    for (const face of FACES) {
      for (const modifier of MODIFIERS) {
        expectedMoves.push(`${face}${modifier}`);
      }
    }
    expect(ALL_MOVES).toEqual(expectedMoves);
  });

  it('defines SOLVED_FACELETS (54 chars, URFDLB), FACE_OFFSET, and CENTER_FACELET_INDICES', () => {
    expect(FACELET_COUNT).toBe(54);
    expect(SOLVED_FACELETS).toHaveLength(54);
    expect(SOLVED_FACELETS).toBe('UUUUUUUUURRRRRRRRRFFFFFFFFFDDDDDDDDDLLLLLLLLLBBBBBBBBB');
    expect(FACE_OFFSET).toEqual({ U: 0, R: 9, F: 18, D: 27, L: 36, B: 45 });
    expect(CENTER_FACELET_INDICES).toEqual({ U: 4, R: 13, F: 22, D: 31, L: 40, B: 49 });

    for (const face of FACES) {
      const offset = FACE_OFFSET[face];
      const slice = SOLVED_FACELETS.slice(offset, offset + 9);
      expect(slice).toBe(face.repeat(9));
      expect(CENTER_FACELET_INDICES[face]).toBe(offset + 4);
      expect(SOLVED_FACELETS[CENTER_FACELET_INDICES[face]]).toBe(face);
    }
  });

  it('defines exact WCA sticker palette, cubie body color, and plain-English face names', () => {
    expect(WCA_STICKER_COLORS).toEqual({
      U: '#F6F7F9',
      D: '#FFD500',
      R: '#C41E3A',
      L: '#FF5800',
      F: '#009E60',
      B: '#0051BA',
    });
    expect(CUBIE_BODY_COLOR).toBe('#181A1F');
    expect(PLAIN_ENGLISH_FACE_NAMES).toEqual({
      U: 'Top',
      D: 'Bottom',
      L: 'Left',
      R: 'Right',
      F: 'Front',
      B: 'Back',
    });
  });

  it('enforces WCA right-handed axis, opposite face involution, layer, normal, and CW sign invariants', () => {
    expect(FACE_AXIS).toEqual({ U: 'y', D: 'y', R: 'x', L: 'x', F: 'z', B: 'z' });
    expect(AXIS_CANONICAL_FACES).toEqual({ y: ['U', 'D'], x: ['R', 'L'], z: ['F', 'B'] });
    expect(FACE_LAYER).toEqual({ U: 1, D: -1, R: 1, L: -1, F: 1, B: -1 });
    expect(FACE_NORMALS).toEqual({
      U: [0, 1, 0],
      D: [0, -1, 0],
      R: [1, 0, 0],
      L: [-1, 0, 0],
      F: [0, 0, 1],
      B: [0, 0, -1],
    });
    expect(FACE_CW_AXIS_SIGN).toEqual({ U: -1, D: 1, R: -1, L: 1, F: -1, B: 1 });

    for (const face of FACES) {
      const opp = OPPOSITE_FACE[face];
      expect(opp).not.toBe(face);
      expect(OPPOSITE_FACE[opp]).toBe(face);
      expect(FACE_AXIS[opp]).toBe(FACE_AXIS[face]);
      expect(FACE_LAYER[opp]).toBe(-FACE_LAYER[face]);
      expect(FACE_CW_AXIS_SIGN[opp]).toBe(-FACE_CW_AXIS_SIGN[face]);
      expect(FACE_CW_AXIS_SIGN[face]).toBe(-FACE_LAYER[face]);

      const [nx, ny, nz] = FACE_NORMALS[face];
      const [ox, oy, oz] = FACE_NORMALS[opp];
      expect([ox, oy, oz]).toEqual([-nx || 0, -ny || 0, -nz || 0]);
    }

    const axes: readonly Axis[] = ['x', 'y', 'z'];
    for (const axis of axes) {
      const [posFace, negFace] = AXIS_CANONICAL_FACES[axis];
      expect(FACE_AXIS[posFace]).toBe(axis);
      expect(FACE_AXIS[negFace]).toBe(axis);
      expect(FACE_LAYER[posFace]).toBe(1);
      expect(FACE_LAYER[negFace]).toBe(-1);
      expect(OPPOSITE_FACE[posFace]).toBe(negFace);
    }
  });

  it('partitions all 54 facelet indices across 6 centers, 8 corners, and 12 edges with matching colors and positions', () => {
    expect(CORNER_NAMES).toEqual(['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB']);
    expect(EDGE_NAMES).toEqual([
      'UR',
      'UF',
      'UL',
      'UB',
      'DR',
      'DF',
      'DL',
      'DB',
      'FR',
      'FL',
      'BL',
      'BR',
    ]);
    expect(CORNER_FACELETS).toHaveLength(8);
    expect(CORNER_COLORS).toHaveLength(8);
    expect(CORNER_POSITIONS).toHaveLength(8);
    expect(EDGE_FACELETS).toHaveLength(12);
    expect(EDGE_COLORS).toHaveLength(12);
    expect(EDGE_POSITIONS).toHaveLength(12);

    const seenIndices = new Set<number>();

    for (const face of FACES) {
      seenIndices.add(CENTER_FACELET_INDICES[face]);
    }

    for (let i = 0; i < 8; i += 1) {
      const facelets = CORNER_FACELETS[i];
      const colors = CORNER_COLORS[i];
      const pos = CORNER_POSITIONS[i];
      if (facelets === undefined || colors === undefined || pos === undefined) {
        throw new Error(`Missing corner entry at index ${String(i)}`);
      }
      const [f0, f1, f2] = facelets;
      const [c0, c1, c2] = colors;
      seenIndices.add(f0);
      seenIndices.add(f1);
      seenIndices.add(f2);
      expect(SOLVED_FACELETS[f0]).toBe(c0);
      expect(SOLVED_FACELETS[f1]).toBe(c1);
      expect(SOLVED_FACELETS[f2]).toBe(c2);

      const [n0x, n0y, n0z] = FACE_NORMALS[c0];
      const [n1x, n1y, n1z] = FACE_NORMALS[c1];
      const [n2x, n2y, n2z] = FACE_NORMALS[c2];
      expect(pos).toEqual([n0x + n1x + n2x, n0y + n1y + n2y, n0z + n1z + n2z]);
    }

    for (let i = 0; i < 12; i += 1) {
      const facelets = EDGE_FACELETS[i];
      const colors = EDGE_COLORS[i];
      const pos = EDGE_POSITIONS[i];
      if (facelets === undefined || colors === undefined || pos === undefined) {
        throw new Error(`Missing edge entry at index ${String(i)}`);
      }
      const [f0, f1] = facelets;
      const [c0, c1] = colors;
      seenIndices.add(f0);
      seenIndices.add(f1);
      expect(SOLVED_FACELETS[f0]).toBe(c0);
      expect(SOLVED_FACELETS[f1]).toBe(c1);

      const [n0x, n0y, n0z] = FACE_NORMALS[c0];
      const [n1x, n1y, n1z] = FACE_NORMALS[c1];
      expect(pos).toEqual([n0x + n1x, n0y + n1y, n0z + n1z]);
    }

    expect(seenIndices.size).toBe(54);
    for (let idx = 0; idx < 54; idx += 1) {
      expect(seenIndices.has(idx)).toBe(true);
    }
  });

  it('verifies every BASE_MOVE_PERMUTATIONS[face] bijection, orientation sum, parity, and exact order 4', () => {
    for (const face of FACES) {
      const perm = BASE_MOVE_PERMUTATIONS[face];
      expect(perm.cp).toHaveLength(8);
      expect(perm.co).toHaveLength(8);
      expect(perm.ep).toHaveLength(12);
      expect(perm.eo).toHaveLength(12);

      expect(new Set(perm.cp)).toEqual(new Set([0, 1, 2, 3, 4, 5, 6, 7]));
      expect(new Set(perm.ep)).toEqual(new Set([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]));

      let coSum = 0;
      for (const twist of perm.co) {
        expect([0, 1, 2]).toContain(twist);
        coSum += twist;
      }
      expect(coSum % 3).toBe(0);

      let eoSum = 0;
      for (const flip of perm.eo) {
        expect([0, 1]).toContain(flip);
        eoSum += flip;
      }
      expect(eoSum % 2).toBe(0);

      const cornerParity = permutationParity(perm.cp);
      const edgeParity = permutationParity(perm.ep);
      expect(cornerParity).toBe(edgeParity);
      expect(cornerParity).toBe(1);

      let state: PlainCubieArrays = IDENTITY_ARRAYS;
      for (let step = 1; step <= 4; step += 1) {
        state = composePermutation(state, perm);
        if (step < 4) {
          expect(state).not.toEqual(IDENTITY_ARRAYS);
        } else {
          expect(state).toEqual(IDENTITY_ARRAYS);
        }
      }
    }
  });

  it('defines CLASSIC_PRESETS that parse cleanly via parseMoves with exact move counts', () => {
    const byId = new Map<ClassicPresetId, ClassicPreset>();
    for (const preset of CLASSIC_PRESETS) {
      expect(preset.name.trim().length).toBeGreaterThan(0);
      expect(preset.description.trim().length).toBeGreaterThan(0);
      byId.set(preset.id, preset);
    }

    expect(CLASSIC_PRESETS).toHaveLength(3);
    const checkerboard = byId.get('checkerboard');
    const superflip = byId.get('superflip');
    const cubeInACube = byId.get('cube-in-a-cube');
    if (checkerboard === undefined || superflip === undefined || cubeInACube === undefined) {
      throw new Error('Missing expected classic preset');
    }

    expect(parseMoves(checkerboard.notation)).toHaveLength(6);
    expect(checkerboard.notation).toBe('R2 L2 U2 D2 F2 B2');

    expect(parseMoves(superflip.notation)).toHaveLength(20);
    expect(superflip.notation).toBe("U R2 F B R B2 R U2 L B2 R U' D' R2 F R' L B2 U2 F2");

    expect(parseMoves(cubeInACube.notation)).toHaveLength(15);
    expect(cubeInACube.notation).toBe("F L F U' R U F2 L2 U' L' B D' B' L2 U");
  });
});

describe('T2: Type Guards & Move Decomposers', () => {
  it('isFace accepts all 6 uppercase faces and rejects invalid inputs', () => {
    for (const face of FACES) {
      expect(isFace(face)).toBe(true);
    }
    const invalidFaces = ['u', 'd', 'l', 'r', 'f', 'b', '', 'X', 'U2', "R'", ' U', 'U ', 'M'];
    for (const bad of invalidFaces) {
      expect(isFace(bad)).toBe(false);
    }
  });

  it('isMove accepts all 18 HTM moves and rejects lowercase, invalid modifiers, slice/wide/rotation, whitespace, and empty strings', () => {
    for (const move of ALL_MOVES) {
      expect(isMove(move)).toBe(true);
    }
    const invalidMoves = [
      '',
      'r',
      "u'",
      'f2',
      'X',
      'R3',
      "R2'",
      "U''",
      "R'2",
      'M',
      "E'",
      'S2',
      'Rw',
      'Uw2',
      'x',
      'y',
      'z',
      ' R',
      'R ',
      ' R ',
      'R U',
    ];
    for (const bad of invalidMoves) {
      expect(isMove(bad)).toBe(false);
    }
  });

  it('getMoveFace, getMoveModifier, getMoveQuarterTurns round-trip with makeMove across all 18 moves', () => {
    for (const face of FACES) {
      for (const modifier of MODIFIERS) {
        const move: Move = `${face}${modifier}`;
        expect(getMoveFace(move)).toBe(face);
        expect(getMoveModifier(move)).toBe(modifier);
        const expectedTurns: QuarterTurns = modifier === '' ? 1 : modifier === '2' ? 2 : 3;
        expect(getMoveQuarterTurns(move)).toBe(expectedTurns);
        expect(makeMove(getMoveFace(move), getMoveQuarterTurns(move))).toBe(move);
      }
    }
  });

  it('makeMove normalizes positive, zero, and negative quarterTurns modulo 4', () => {
    expect(makeMove('R', 0)).toBeNull();
    expect(makeMove('R', 4)).toBeNull();
    expect(makeMove('R', -4)).toBeNull();
    expect(makeMove('R', 8)).toBeNull();

    expect(makeMove('R', 1)).toBe('R');
    expect(makeMove('R', 5)).toBe('R');
    expect(makeMove('R', -3)).toBe('R');

    expect(makeMove('U', 2)).toBe('U2');
    expect(makeMove('U', -2)).toBe('U2');
    expect(makeMove('U', 6)).toBe('U2');

    expect(makeMove('F', 3)).toBe("F'");
    expect(makeMove('F', -1)).toBe("F'");
    expect(makeMove('F', -5)).toBe("F'");
    expect(makeMove('F', 7)).toBe("F'");
  });
});

describe('T3: Singmaster Parsing & Error Handling', () => {
  it('parseMove parses every move in ALL_MOVES identically', () => {
    for (const move of ALL_MOVES) {
      expect(parseMove(move)).toBe(move);
    }
  });

  it('parseMove throws NotationError with code INVALID_MOVE_TOKEN and exact token on invalid input', () => {
    const invalidTokens = ['X', 'R3', 'r', "U''", "R2'", '', ' R '];
    for (const token of invalidTokens) {
      const err = expectNotationError(() => parseMove(token));
      expect(err).toBeInstanceOf(Error);
      expect(err.name).toBe('NotationError');
      expect(err.code).toBe('INVALID_MOVE_TOKEN');
      expect(err.token).toBe(token);
      expect(err.index).toBeUndefined();
    }
  });

  it('NotationError preserves index and ErrorOptions cause', () => {
    const rootCause = new Error('upstream');
    const err = new NotationError('X', 3, { cause: rootCause });
    expect(err.name).toBe('NotationError');
    expect(err.code).toBe('INVALID_MOVE_TOKEN');
    expect(err.token).toBe('X');
    expect(err.index).toBe(3);
    expect(err.cause).toBe(rootCause);
  });

  it('parseMoves returns [] for empty or whitespace-only inputs', () => {
    expect(parseMoves('')).toEqual([]);
    expect(parseMoves('   \t\n  ')).toEqual([]);
    expect(parseMoves('\r\n\t   \n')).toEqual([]);
  });

  it('parseMoves handles leading/trailing whitespace, multiple spaces, tabs, and CRLF/LF newlines', () => {
    const parsed = parseMoves("  R   U'\tF2\r\nD   L'\n  B2  ");
    expect(parsed).toEqual(['R', "U'", 'F2', 'D', "L'", 'B2']);
  });

  it('parseMoves throws NotationError with exact 0-based token index on first invalid token', () => {
    const midErr = expectNotationError(() => parseMoves('R U X F'));
    expect(midErr.code).toBe('INVALID_MOVE_TOKEN');
    expect(midErr.token).toBe('X');
    expect(midErr.index).toBe(2);

    const firstErr = expectNotationError(() => parseMoves('  r U F'));
    expect(firstErr.code).toBe('INVALID_MOVE_TOKEN');
    expect(firstErr.token).toBe('r');
    expect(firstErr.index).toBe(0);

    const lastErr = expectNotationError(() => parseMoves("R\tU'\nR3"));
    expect(lastErr.code).toBe('INVALID_MOVE_TOKEN');
    expect(lastErr.token).toBe('R3');
    expect(lastErr.index).toBe(2);
  });

  it('formatMoves round-trips cleanly with parseMoves and returns empty string for []', () => {
    expect(formatMoves([])).toBe('');
    const alg = "R U R' U' F2 D L2 B'";
    expect(formatMoves(parseMoves(alg))).toBe(alg);
    expect(formatMoves(ALL_MOVES)).toBe(ALL_MOVES.join(' '));
  });
});

describe('T4: Move & Sequence Inversion', () => {
  it('invertMove is an involution and maps X <-> X prime and X2 -> X2 across all 6 faces', () => {
    for (const move of ALL_MOVES) {
      expect(invertMove(invertMove(move))).toBe(move);
    }

    for (const face of FACES) {
      const cw: Move = face;
      const ccw: Move = `${face}'`;
      const half: Move = `${face}2`;
      expect(invertMove(cw)).toBe(ccw);
      expect(invertMove(ccw)).toBe(cw);
      expect(invertMove(half)).toBe(half);
    }
  });

  it('invertMoves reverses and inverts sequences without mutating input', () => {
    expect(invertMoves([])).toEqual([]);

    const sample: Move[] = ['R', 'U', 'F2'];
    const snapshot = [...sample];
    expect(invertMoves(sample)).toEqual(['F2', "U'", "R'"]);
    expect(sample).toEqual(snapshot);

    const longer: Move[] = ['F', 'L', 'F', "U'", 'R', 'U', 'F2', 'L2', "U'", "L'", 'B', "D'", "B'", 'L2', 'U'];
    const longerSnapshot = [...longer];
    expect(invertMoves(invertMoves(longer))).toEqual(longer);
    expect(longer).toEqual(longerSnapshot);
  });
});

describe('T5: Move Sequence Normalization & Opposite-Face Commutation', () => {
  it('merges consecutive same-face moves accurately', () => {
    expect(normalizeMoves(['R', 'R'])).toEqual(['R2']);
    expect(normalizeMoves(['R', "R'"])).toEqual([]);
    expect(normalizeMoves(["R'", 'R'])).toEqual([]);
    expect(normalizeMoves(['R2', 'R'])).toEqual(["R'"]);
    expect(normalizeMoves(['R', 'R2'])).toEqual(["R'"]);
    expect(normalizeMoves(['R2', 'R2'])).toEqual([]);
    expect(normalizeMoves(["R'", "R'"])).toEqual(['R2']);
    expect(normalizeMoves(['R', 'R', 'R', 'R'])).toEqual([]);
  });

  it('commutes opposite-face moves into canonical positive-face-first order and merges', () => {
    expect(normalizeMoves(['R', 'L', "R'"])).toEqual(['L']);
    expect(normalizeMoves(['L', 'R'])).toEqual(['R', 'L']);
    expect(normalizeMoves(['D', 'U'])).toEqual(['U', 'D']);
    expect(normalizeMoves(['B', 'F'])).toEqual(['F', 'B']);
    expect(normalizeMoves(['U', 'D', 'U', "D'"])).toEqual(['U2']);
    expect(normalizeMoves(['U', 'D2', "U'", 'D2'])).toEqual([]);
    expect(normalizeMoves(['L', 'R', 'L', 'R2'])).toEqual(["R'", 'L2']);
  });

  it('collapses nested cascade cancellations to fixpoint', () => {
    expect(normalizeMoves(['U', 'R', "R'", 'U'])).toEqual(['U2']);
    expect(normalizeMoves(['U', 'R', 'L', "R'", "L'", "U'"])).toEqual([]);
    expect(normalizeMoves(['F', 'U', 'D', "U'", "D'", "F'"])).toEqual([]);
    expect(normalizeMoves(['R', 'U', 'F', 'B', "F'", "B'", "U'", "R'"])).toEqual([]);
  });

  it('preserves non-commuting sequences intact', () => {
    expect(normalizeMoves(['R', 'U', "R'", "U'"])).toEqual(['R', 'U', "R'", "U'"]);
  });

  it('is idempotent, handles empty input, and never mutates the input array', () => {
    expect(normalizeMoves([])).toEqual([]);

    const sequences: readonly (readonly Move[])[] = [
      ['L', 'R', 'U', 'D', "U'", 'D', 'R2', 'L2', 'F', 'B', 'F2'],
      ['U', 'R', 'L', "R'", "L'", 'U', 'D', 'D', 'F', 'B', 'B', 'F'],
      ['R', 'U', "R'", "U'", 'R', 'U', "R'", "U'"],
      ['B', 'F', "B'", 'L', 'R', "L'", 'D', 'U', "D'"],
    ];

    for (const seq of sequences) {
      const copy = [...seq];
      const once = normalizeMoves(copy);
      expect(copy).toEqual(seq);
      const twice = normalizeMoves(once);
      expect(twice).toEqual(once);
    }
  });
});

describe('T6: Plain-English Move Labels (UI Spec v2 Parity)', () => {
  it('maps all 18 HTM moves to exact UI Spec v2 plain-English labels', () => {
    const expectedLabels: Readonly<Record<Move, string>> = {
      U: 'Top Clockwise (U)',
      "U'": "Top Counter-Clockwise (U')",
      U2: 'Top 180° (U2)',
      D: 'Bottom Clockwise (D)',
      "D'": "Bottom Counter-Clockwise (D')",
      D2: 'Bottom 180° (D2)',
      L: 'Left Clockwise (L)',
      "L'": "Left Counter-Clockwise (L')",
      L2: 'Left 180° (L2)',
      R: 'Right Clockwise (R)',
      "R'": "Right Counter-Clockwise (R')",
      R2: 'Right 180° (R2)',
      F: 'Front Clockwise (F)',
      "F'": "Front Counter-Clockwise (F')",
      F2: 'Front 180° (F2)',
      B: 'Back Clockwise (B)',
      "B'": "Back Counter-Clockwise (B')",
      B2: 'Back 180° (B2)',
    };

    for (const move of ALL_MOVES) {
      expect(plainEnglishMoveLabel(move)).toBe(expectedLabels[move]);
    }

    expect(plainEnglishMoveLabel('F2')).toBe('Front 180° (F2)');
    expect(plainEnglishMoveLabel("U'")).toBe("Top Counter-Clockwise (U')");
    expect(plainEnglishMoveLabel('R')).toBe('Right Clockwise (R)');
  });
});

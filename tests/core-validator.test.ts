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
  SolveResult,
  SolverMode,
  SolveSubPhase,
  ValidationErrorCode,
  ValidationResult,
  Vec3Tuple,
} from '../src/core/types';
import {
  ALL_MOVES,
  CENTER_FACELET_INDICES,
  CLASSIC_PRESETS,
  CORNER_FACELETS,
  EDGE_FACELETS,
  FACE_NORMALS,
  FACES,
  SOLVED_FACELETS,
} from '../src/core/constants';
import {
  applyMove,
  cloneCube,
  createClassicPresetCube,
  createSolvedCube,
  generateRandomStateCube,
  toFacelets,
} from '../src/core/cube';
import {
  isValidFacelets,
  validateCubieState,
  validateFacelets,
} from '../src/core/validator';
import {
  cubieIdFromHomePosition,
  projectCubieTransforms,
  rotateVecByQuat,
} from '../src/core/transforms';
import * as CoreBarrel from '../src/core';
import type {
  Axis as BarrelAxis,
  ClassicPreset as BarrelClassicPreset,
  ClassicPresetCube as BarrelClassicPresetCube,
  ClassicPresetId as BarrelClassicPresetId,
  CornerName as BarrelCornerName,
  CubieState as BarrelCubieState,
  CubieTransform as BarrelCubieTransform,
  EasyScramble as BarrelEasyScramble,
  EdgeName as BarrelEdgeName,
  Face as BarrelFace,
  FaceletString as BarrelFaceletString,
  Modifier as BarrelModifier,
  Move as BarrelMove,
  MovePermutation as BarrelMovePermutation,
  NotationErrorCode as BarrelNotationErrorCode,
  QuarterTurns as BarrelQuarterTurns,
  QuatTuple as BarrelQuatTuple,
  Rng as BarrelRng,
  SolvePhase as BarrelSolvePhase,
  SolveProgress as BarrelSolveProgress,
  SolveResult as BarrelSolveResult,
  SolverMode as BarrelSolverMode,
  SolveSubPhase as BarrelSolveSubPhase,
  ValidationErrorCode as BarrelValidationErrorCode,
  ValidationResult as BarrelValidationResult,
  Vec3Tuple as BarrelVec3Tuple,
} from '../src/core';

const EPSILON = 1e-12;

function createMulberry32(seed: number): Rng {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function normalizeZero(value: number): number {
  return value === 0 ? 0 : value;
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

function assertValidCentersAndCounts(facelets: FaceletString): void {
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
      throw new Error(`Unexpected facelet character "${String(ch)}" at index ${String(i)}`);
    }
  }
  for (const face of FACES) {
    expect(counts[face]).toBe(9);
  }
}

function expectValidResult(result: ValidationResult): void {
  expect(result).toEqual({ valid: true });
  expect(Object.keys(result)).toEqual(['valid']);
  expect(result.code).toBeUndefined();
  expect(result.error).toBeUndefined();
}

function expectInvalidResult(
  result: ValidationResult,
  expectedCode: ValidationErrorCode,
): void {
  expect(result.valid).toBe(false);
  expect(result.code).toBe(expectedCode);
  expect(typeof result.error).toBe('string');
  expect((result.error ?? '').length).toBeGreaterThan(0);
}

function assertNoNegativeZero(values: readonly number[]): void {
  for (const value of values) {
    expect(Object.is(value, -0)).toBe(false);
  }
}

/**
 * Independent test-local Hamilton quaternion-vector rotation:
 * p' = q * (v, 0) * q* where q = [qx, qy, qz, qw].
 * Intentionally avoids using src/core/transforms.ts internals.
 */
function independentRotateVecByQuat(vec: Vec3Tuple, quat: QuatTuple): Vec3Tuple {
  const [vx, vy, vz] = vec;
  const [qx, qy, qz, qw] = quat;

  // t = q * (vx, vy, vz, 0)
  const tw = -qx * vx - qy * vy - qz * vz;
  const tx = qw * vx + qy * vz - qz * vy;
  const ty = qw * vy + qz * vx - qx * vz;
  const tz = qw * vz + qx * vy - qy * vx;

  // p' = t * (-qx, -qy, -qz, qw)
  const rx = tx * qw - tw * qx - ty * qz + tz * qy;
  const ry = ty * qw - tw * qy - tz * qx + tx * qz;
  const rz = tz * qw - tw * qz - tx * qy + ty * qx;

  return [normalizeZero(rx), normalizeZero(ry), normalizeZero(rz)];
}

function vecDot(a: Vec3Tuple, b: Vec3Tuple): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function matrixDet3x3(c0: Vec3Tuple, c1: Vec3Tuple, c2: Vec3Tuple): number {
  return (
    c0[0] * (c1[1] * c2[2] - c1[2] * c2[1]) -
    c1[0] * (c0[1] * c2[2] - c0[2] * c2[1]) +
    c2[0] * (c0[1] * c1[2] - c0[2] * c1[1])
  );
}

function assertQuaternionInvariants(quat: QuatTuple): void {
  assertNoNegativeZero(quat);
  const [qx, qy, qz, qw] = quat;
  const norm = Math.hypot(qx, qy, qz, qw);
  expect(Math.abs(norm - 1)).toBeLessThan(EPSILON);

  // Canonical double-cover sign: first non-zero component in (qw, qx, qy, qz) is positive
  const canonicalOrder: readonly [number, number, number, number] = [qw, qx, qy, qz];
  let firstNonZero = 0;
  for (const component of canonicalOrder) {
    if (Math.abs(component) > EPSILON) {
      firstNonZero = component;
      break;
    }
  }
  expect(firstNonZero).toBeGreaterThan(0);

  // Check rotation matrix R = [R*ex, R*ey, R*ez] is exact 90-degree orthogonal SO(3)
  const col0 = independentRotateVecByQuat([1, 0, 0], quat);
  const col1 = independentRotateVecByQuat([0, 1, 0], quat);
  const col2 = independentRotateVecByQuat([0, 0, 1], quat);
  const cols: readonly [Vec3Tuple, Vec3Tuple, Vec3Tuple] = [col0, col1, col2];

  for (const col of cols) {
    for (const entry of col) {
      const snapped = Math.round(entry);
      expect([-1, 0, 1]).toContain(snapped);
      expect(Math.abs(entry - snapped)).toBeLessThan(EPSILON);
    }
  }

  // R^T * R = I
  for (let i = 0; i < 3; i += 1) {
    const ci = cols[i];
    if (ci === undefined) {
      throw new Error(`Missing matrix column ${String(i)}`);
    }
    for (let j = 0; j < 3; j += 1) {
      const cj = cols[j];
      if (cj === undefined) {
        throw new Error(`Missing matrix column ${String(j)}`);
      }
      const expected = i === j ? 1 : 0;
      expect(Math.abs(vecDot(ci, cj) - expected)).toBeLessThan(EPSILON);
    }
  }

  // det(R) = +1
  expect(Math.abs(matrixDet3x3(col0, col1, col2) - 1)).toBeLessThan(EPSILON);
}

function snapUnitNormalToFace(vec: Vec3Tuple): Face {
  const rx = normalizeZero(Math.round(vec[0]));
  const ry = normalizeZero(Math.round(vec[1]));
  const rz = normalizeZero(Math.round(vec[2]));
  expect(Math.abs(vec[0] - rx)).toBeLessThan(EPSILON);
  expect(Math.abs(vec[1] - ry)).toBeLessThan(EPSILON);
  expect(Math.abs(vec[2] - rz)).toBeLessThan(EPSILON);

  if (rx === 0 && ry === 1 && rz === 0) return 'U';
  if (rx === 0 && ry === -1 && rz === 0) return 'D';
  if (rx === 1 && ry === 0 && rz === 0) return 'R';
  if (rx === -1 && ry === 0 && rz === 0) return 'L';
  if (rx === 0 && ry === 0 && rz === 1) return 'F';
  if (rx === 0 && ry === 0 && rz === -1) return 'B';

  throw new Error(`Rotated normal [${String(vec[0])}, ${String(vec[1])}, ${String(vec[2])}] is not a cardinal unit vector`);
}

/**
 * Independent WCA 3D-position + outward-face -> URFDLB (0..53) facelet index mapper.
 */
function independentPositionAndFaceToIndex(pos: Vec3Tuple, face: Face): number {
  const [x, y, z] = pos;
  switch (face) {
    case 'U':
      expect(y).toBe(1);
      return (z + 1) * 3 + (x + 1);
    case 'R':
      expect(x).toBe(1);
      return 9 + (1 - y) * 3 + (1 - z);
    case 'F':
      expect(z).toBe(1);
      return 18 + (1 - y) * 3 + (x + 1);
    case 'D':
      expect(y).toBe(-1);
      return 27 + (1 - z) * 3 + (x + 1);
    case 'L':
      expect(x).toBe(-1);
      return 36 + (1 - y) * 3 + (z + 1);
    case 'B':
      expect(z).toBe(-1);
      return 45 + (1 - y) * 3 + (1 - x);
  }
}

function getHomeStickers(homePos: Vec3Tuple): readonly (readonly [Face, Vec3Tuple])[] {
  const [hx, hy, hz] = homePos;
  const stickers: (readonly [Face, Vec3Tuple])[] = [];
  if (hy === 1) stickers.push(['U', [0, 1, 0]]);
  if (hy === -1) stickers.push(['D', [0, -1, 0]]);
  if (hx === 1) stickers.push(['R', [1, 0, 0]]);
  if (hx === -1) stickers.push(['L', [-1, 0, 0]]);
  if (hz === 1) stickers.push(['F', [0, 0, 1]]);
  if (hz === -1) stickers.push(['B', [0, 0, -1]]);
  return stickers;
}

function reconstructFaceletsFromTransforms(transforms: readonly CubieTransform[]): FaceletString {
  expect(transforms).toHaveLength(27);
  const out: (Face | null)[] = new Array<Face | null>(54).fill(null);

  for (const transform of transforms) {
    const homeStickers = getHomeStickers(transform.homePosition);
    for (const [color, homeNormal] of homeStickers) {
      const independentRotated = independentRotateVecByQuat(homeNormal, transform.quaternion);
      const apiRotated = rotateVecByQuat(homeNormal, transform.quaternion);
      assertNoNegativeZero(apiRotated);
      expect(Math.abs(apiRotated[0] - independentRotated[0])).toBeLessThan(EPSILON);
      expect(Math.abs(apiRotated[1] - independentRotated[1])).toBeLessThan(EPSILON);
      expect(Math.abs(apiRotated[2] - independentRotated[2])).toBeLessThan(EPSILON);

      const currentFace = snapUnitNormalToFace(independentRotated);
      const faceletIndex = independentPositionAndFaceToIndex(transform.position, currentFace);
      expect(out[faceletIndex]).toBeNull();
      out[faceletIndex] = color;
    }
  }

  for (let i = 0; i < 54; i += 1) {
    expect(out[i]).not.toBeNull();
  }

  return out.join('');
}

describe('T01: validator — valid states', () => {
  it('accepts solved facelets with exact { valid: true } and isValidFacelets === true', () => {
    const result = validateFacelets(SOLVED_FACELETS);
    expectValidResult(result);
    expect(isValidFacelets(SOLVED_FACELETS)).toBe(true);
  });

  it('accepts all 18 single moves from solved and all 3 classic presets', () => {
    const solved = createSolvedCube();
    for (const move of ALL_MOVES) {
      const facelets = toFacelets(applyMove(solved, move));
      expectValidResult(validateFacelets(facelets));
      expect(isValidFacelets(facelets)).toBe(true);
    }

    for (const preset of CLASSIC_PRESETS) {
      const built = createClassicPresetCube(preset.id);
      expectValidResult(validateFacelets(built.facelets));
      expect(isValidFacelets(built.facelets)).toBe(true);
    }
  });

  it('accepts 50 seeded random-state cubes (Mulberry32) and even-parity simultaneous 2-corner + 2-edge swaps', () => {
    const rng = createMulberry32(0x20260606);
    for (let i = 0; i < 50; i += 1) {
      const facelets = toFacelets(generateRandomStateCube(rng));
      expectValidResult(validateFacelets(facelets));
      expect(isValidFacelets(facelets)).toBe(true);
    }

    // Simultaneous 2-corner swap + 2-edge swap (both odd -> even total parity)
    const evenSwap = createSolvedCube();
    evenSwap.cp[0] = 1;
    evenSwap.cp[1] = 0;
    evenSwap.ep[0] = 1;
    evenSwap.ep[1] = 0;
    const evenSwapFacelets = toFacelets(evenSwap);
    expectValidResult(validateFacelets(evenSwapFacelets));
    expect(isValidFacelets(evenSwapFacelets)).toBe(true);

    // Non-zero twists/flips that still satisfy mod-3 and mod-2 parity invariants
    const validTwistsAndFlips = createSolvedCube();
    validTwistsAndFlips.co[0] = 1;
    validTwistsAndFlips.co[1] = 2;
    validTwistsAndFlips.eo[0] = 1;
    validTwistsAndFlips.eo[7] = 1;
    const validTwistsFacelets = toFacelets(validTwistsAndFlips);
    expectValidResult(validateFacelets(validTwistsFacelets));
    expect(isValidFacelets(validTwistsFacelets)).toBe(true);
  });
});

describe('T02: validator — INVALID_LENGTH (code 1)', () => {
  it('rejects empty, 53-char, and 55-char strings without throwing', () => {
    const inputs: readonly FaceletString[] = [
      '',
      SOLVED_FACELETS.slice(0, 53),
      `${SOLVED_FACELETS}U`,
    ];

    for (const input of inputs) {
      const result = validateFacelets(input);
      expectInvalidResult(result, 'INVALID_LENGTH');
      expect(isValidFacelets(input)).toBe(false);
    }
  });

  it('prioritizes INVALID_LENGTH over INVALID_CHAR on 53-char string containing X', () => {
    const shortWithInvalidChar = `X${SOLVED_FACELETS.slice(1, 53)}`;
    expect(shortWithInvalidChar).toHaveLength(53);
    expectInvalidResult(validateFacelets(shortWithInvalidChar), 'INVALID_LENGTH');
    expect(isValidFacelets(shortWithInvalidChar)).toBe(false);
  });
});

describe('T03: validator — INVALID_CHAR (code 2)', () => {
  it('rejects 54-char strings containing X, lowercase u, space, or digit 1', () => {
    const invalidChars = ['X', 'u', ' ', '1'] as const;
    for (const ch of invalidChars) {
      const corrupted = withReplacedStickers(SOLVED_FACELETS, [[0, ch]]);
      expect(corrupted).toHaveLength(54);
      expectInvalidResult(validateFacelets(corrupted), 'INVALID_CHAR');
      expect(isValidFacelets(corrupted)).toBe(false);
    }
  });

  it('prioritizes INVALID_CHAR over INVALID_CENTERS when both Z and corrupted center exist', () => {
    const invalidCharAndCenter = withReplacedStickers(SOLVED_FACELETS, [
      [0, 'Z'],
      [CENTER_FACELET_INDICES.U, 'D'],
    ]);
    expect(invalidCharAndCenter).toHaveLength(54);
    expectInvalidResult(validateFacelets(invalidCharAndCenter), 'INVALID_CHAR');
    expect(isValidFacelets(invalidCharAndCenter)).toBe(false);
  });
});

describe('T04: validator — INVALID_CENTERS (code 3)', () => {
  it('rejects swapping each of the 6 center indices (4,13,22,31,40,49) with a non-center of another color', () => {
    const swaps: readonly (readonly [Face, number, number])[] = [
      ['U', CENTER_FACELET_INDICES.U, 9], // 4 (U) <-> 9 (R)
      ['R', CENTER_FACELET_INDICES.R, 0], // 13 (R) <-> 0 (U)
      ['F', CENTER_FACELET_INDICES.F, 0], // 22 (F) <-> 0 (U)
      ['D', CENTER_FACELET_INDICES.D, 0], // 31 (D) <-> 0 (U)
      ['L', CENTER_FACELET_INDICES.L, 0], // 40 (L) <-> 0 (U)
      ['B', CENTER_FACELET_INDICES.B, 0], // 49 (B) <-> 0 (U)
    ];

    for (const [face, centerIdx, otherIdx] of swaps) {
      expect(SOLVED_FACELETS[centerIdx]).toBe(face);
      const corrupted = withSwappedStickers(SOLVED_FACELETS, centerIdx, otherIdx);
      expect(corrupted).toHaveLength(54);
      // Verify 9-of-each counts are strictly preserved so failure is genuinely INVALID_CENTERS
      const counts: Record<Face, number> = { U: 0, R: 0, F: 0, D: 0, L: 0, B: 0 };
      for (const ch of corrupted) {
        if (ch === 'U' || ch === 'R' || ch === 'F' || ch === 'D' || ch === 'L' || ch === 'B') {
          counts[ch] += 1;
        }
      }
      for (const colorFace of FACES) {
        expect(counts[colorFace]).toBe(9);
      }

      expectInvalidResult(validateFacelets(corrupted), 'INVALID_CENTERS');
      expect(isValidFacelets(corrupted)).toBe(false);
    }
  });

  it('prioritizes INVALID_CENTERS over INVALID_COLOR_COUNTS', () => {
    const badCenterAndCounts = withReplacedStickers(SOLVED_FACELETS, [
      [CENTER_FACELET_INDICES.U, 'D'],
    ]);
    expectInvalidResult(validateFacelets(badCenterAndCounts), 'INVALID_CENTERS');
    expect(isValidFacelets(badCenterAndCounts)).toBe(false);
  });
});

describe('T05: validator — INVALID_COLOR_COUNTS (code 4)', () => {
  it('rejects non-center replacements breaking 9-of-each counts while keeping valid centers', () => {
    // 8 U, 10 R
    const eightUTenR = withReplacedStickers(SOLVED_FACELETS, [[0, 'R']]);
    expectInvalidResult(validateFacelets(eightUTenR), 'INVALID_COLOR_COUNTS');
    expect(isValidFacelets(eightUTenR)).toBe(false);

    // 8 B, 10 D
    const eightBTenD = withReplacedStickers(SOLVED_FACELETS, [[45, 'D']]);
    expectInvalidResult(validateFacelets(eightBTenD), 'INVALID_COLOR_COUNTS');
    expect(isValidFacelets(eightBTenD)).toBe(false);
  });

  it('prioritizes INVALID_COLOR_COUNTS over INVALID_CUBIE', () => {
    // Replace URF's U sticker (index 8) with R -> corner 0 becomes (R,R,F) AND counts become 8 U / 10 R
    const badCountsAndCubie = withReplacedStickers(SOLVED_FACELETS, [[8, 'R']]);
    expectInvalidResult(validateFacelets(badCountsAndCubie), 'INVALID_COLOR_COUNTS');
    expect(isValidFacelets(badCountsAndCubie)).toBe(false);
  });
});

describe('T06: validator — INVALID_CUBIE (code 5)', () => {
  it('rejects all 5 impossible/duplicate cubie categories with centers and 9-of-each color counts preserved', () => {
    const urf = CORNER_FACELETS[0];
    const ufl = CORNER_FACELETS[1];
    const dfr = CORNER_FACELETS[4];
    const ur = EDGE_FACELETS[0];
    const uf = EDGE_FACELETS[1];
    const dr = EDGE_FACELETS[4];
    if (
      urf === undefined ||
      ufl === undefined ||
      dfr === undefined ||
      ur === undefined ||
      uf === undefined ||
      dr === undefined
    ) {
      throw new Error('Missing expected corner/edge facelet constants');
    }

    // (a) Wrong chiral corner winding: swap facelets 9 (R) and 20 (F) on URF [8, 9, 20] -> (U, F, R)
    expect(urf).toEqual([8, 9, 20]);
    const wrongChiralCorner = withSwappedStickers(SOLVED_FACELETS, urf[1], urf[2]);
    assertValidCentersAndCounts(wrongChiralCorner);
    expectInvalidResult(validateFacelets(wrongChiralCorner), 'INVALID_CUBIE');
    expect(isValidFacelets(wrongChiralCorner)).toBe(false);

    // (b) Impossible opposite-color corner: swap facelets 9 (R on URF) and 29 (D on DFR) -> (U, D, F)
    expect(dfr).toEqual([29, 26, 15]);
    const oppositeColorCorner = withSwappedStickers(SOLVED_FACELETS, urf[1], dfr[0]);
    assertValidCentersAndCounts(oppositeColorCorner);
    expectInvalidResult(validateFacelets(oppositeColorCorner), 'INVALID_CUBIE');
    expect(isValidFacelets(oppositeColorCorner)).toBe(false);

    // (c1) Duplicate corner piece: cycle 18='R', 38='F', 10='L' creating duplicate URF at slot 1
    expect(ufl).toEqual([6, 18, 38]);
    expect(ur).toEqual([5, 10]);
    const duplicateCornerCycle = withReplacedStickers(SOLVED_FACELETS, [
      [ufl[1], 'R'],
      [ufl[2], 'F'],
      [ur[1], 'L'],
    ]);
    assertValidCentersAndCounts(duplicateCornerCycle);
    expectInvalidResult(validateFacelets(duplicateCornerCycle), 'INVALID_CUBIE');
    expect(isValidFacelets(duplicateCornerCycle)).toBe(false);

    // (c2) Pure duplicate corner piece with all 12 edges valid & distinct: two URF + two DLF
    const duplicateCornerPure = withReplacedStickers(SOLVED_FACELETS, [
      [ufl[0], 'U'],
      [ufl[1], 'R'],
      [ufl[2], 'F'],
      [dfr[0], 'D'],
      [dfr[1], 'L'],
      [dfr[2], 'F'],
    ]);
    assertValidCentersAndCounts(duplicateCornerPure);
    expectInvalidResult(validateFacelets(duplicateCornerPure), 'INVALID_CUBIE');
    expect(isValidFacelets(duplicateCornerPure)).toBe(false);

    // (d) Impossible edge pair: swap 10 (R of UR) and 32 (D of DR) -> (U, D) and (R, R)
    expect(dr).toEqual([32, 16]);
    const impossibleEdge = withSwappedStickers(SOLVED_FACELETS, ur[1], dr[0]);
    assertValidCentersAndCounts(impossibleEdge);
    expectInvalidResult(validateFacelets(impossibleEdge), 'INVALID_CUBIE');
    expect(isValidFacelets(impossibleEdge)).toBe(false);

    // (e) Duplicate edge piece: swap 19 (F of UF) and 16 (R of DR) -> duplicate UR and DF
    expect(uf).toEqual([7, 19]);
    const duplicateEdge = withSwappedStickers(SOLVED_FACELETS, uf[1], dr[1]);
    assertValidCentersAndCounts(duplicateEdge);
    expectInvalidResult(validateFacelets(duplicateEdge), 'INVALID_CUBIE');
    expect(isValidFacelets(duplicateEdge)).toBe(false);
  });
});

describe('T07: validator — CORNER_TWIST_PARITY (code 6)', () => {
  it('rejects single corner twisted co[0]=1 (sum=1) and co[0]=2 (sum=2)', () => {
    const twist1 = createSolvedCube();
    twist1.co[0] = 1;
    const facelets1 = toFacelets(twist1);
    expectInvalidResult(validateFacelets(facelets1), 'CORNER_TWIST_PARITY');
    expect(isValidFacelets(facelets1)).toBe(false);

    const twist2 = createSolvedCube();
    twist2.co[0] = 2;
    const facelets2 = toFacelets(twist2);
    expectInvalidResult(validateFacelets(facelets2), 'CORNER_TWIST_PARITY');
    expect(isValidFacelets(facelets2)).toBe(false);
  });

  it('prioritizes CORNER_TWIST_PARITY over EDGE_FLIP_PARITY and PERMUTATION_PARITY', () => {
    const allParityBroken = createSolvedCube();
    allParityBroken.co[0] = 1;
    allParityBroken.eo[0] = 1;
    allParityBroken.cp[0] = 1;
    allParityBroken.cp[1] = 0;

    const facelets = toFacelets(allParityBroken);
    expectInvalidResult(validateFacelets(facelets), 'CORNER_TWIST_PARITY');
    expect(isValidFacelets(facelets)).toBe(false);
  });
});

describe('T08: validator — EDGE_FLIP_PARITY (code 7)', () => {
  it('rejects 1 flipped edge (sum=1) and 3 flipped edges (sum=3)', () => {
    const flip1 = createSolvedCube();
    flip1.eo[0] = 1;
    const facelets1 = toFacelets(flip1);
    expectInvalidResult(validateFacelets(facelets1), 'EDGE_FLIP_PARITY');
    expect(isValidFacelets(facelets1)).toBe(false);

    const flip3 = createSolvedCube();
    flip3.eo[0] = 1;
    flip3.eo[4] = 1;
    flip3.eo[8] = 1;
    const facelets3 = toFacelets(flip3);
    expectInvalidResult(validateFacelets(facelets3), 'EDGE_FLIP_PARITY');
    expect(isValidFacelets(facelets3)).toBe(false);
  });

  it('prioritizes EDGE_FLIP_PARITY over PERMUTATION_PARITY when corner twists are valid', () => {
    const flipAndSwap = createSolvedCube();
    flipAndSwap.co[0] = 1;
    flipAndSwap.co[1] = 2; // valid mod-3 sum
    flipAndSwap.eo[0] = 1; // broken edge flip parity
    flipAndSwap.ep[0] = 1;
    flipAndSwap.ep[1] = 0; // broken permutation parity

    const facelets = toFacelets(flipAndSwap);
    expectInvalidResult(validateFacelets(facelets), 'EDGE_FLIP_PARITY');
    expect(isValidFacelets(facelets)).toBe(false);
  });
});

describe('T09: validator — PERMUTATION_PARITY (code 8)', () => {
  it('rejects single 2-corner swap with identity edges and single 2-edge swap with identity corners', () => {
    const twoCornerSwap = createSolvedCube();
    twoCornerSwap.cp[0] = 1;
    twoCornerSwap.cp[1] = 0;
    const cornerSwapFacelets = toFacelets(twoCornerSwap);
    expectInvalidResult(validateFacelets(cornerSwapFacelets), 'PERMUTATION_PARITY');
    expect(isValidFacelets(cornerSwapFacelets)).toBe(false);

    const twoEdgeSwap = createSolvedCube();
    twoEdgeSwap.ep[0] = 1;
    twoEdgeSwap.ep[1] = 0;
    const edgeSwapFacelets = toFacelets(twoEdgeSwap);
    expectInvalidResult(validateFacelets(edgeSwapFacelets), 'PERMUTATION_PARITY');
    expect(isValidFacelets(edgeSwapFacelets)).toBe(false);
  });
});

describe('T10: validator — validateCubieState direct checks', () => {
  it('accepts solved and seeded random CubieStates without mutating input', () => {
    const solved = createSolvedCube();
    expectValidResult(validateCubieState(solved));

    const rng = createMulberry32(0x12345678);
    for (let i = 0; i < 20; i += 1) {
      const cube = generateRandomStateCube(rng);
      const snapshot = cloneCube(cube);
      expectValidResult(validateCubieState(cube));
      expect(Array.from(cube.cp)).toEqual(Array.from(snapshot.cp));
      expect(Array.from(cube.co)).toEqual(Array.from(snapshot.co));
      expect(Array.from(cube.ep)).toEqual(Array.from(snapshot.ep));
      expect(Array.from(cube.eo)).toEqual(Array.from(snapshot.eo));
    }
  });

  it('returns INVALID_CUBIE for malformed lengths, out-of-range indices, duplicate pieces, and out-of-range orientations', () => {
    const solved = createSolvedCube();

    // Malformed lengths
    expectInvalidResult(
      validateCubieState({ ...solved, cp: new Uint8Array([0, 1, 2, 3, 4, 5, 6]) }),
      'INVALID_CUBIE',
    );
    expectInvalidResult(
      validateCubieState({ ...solved, co: new Uint8Array(9) }),
      'INVALID_CUBIE',
    );
    expectInvalidResult(
      validateCubieState({ ...solved, ep: new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) }),
      'INVALID_CUBIE',
    );
    expectInvalidResult(
      validateCubieState({ ...solved, eo: new Uint8Array(13) }),
      'INVALID_CUBIE',
    );

    // Out-of-range cp & duplicate cp
    const outOfRangeCp = cloneCube(solved);
    outOfRangeCp.cp[0] = 8;
    expectInvalidResult(validateCubieState(outOfRangeCp), 'INVALID_CUBIE');

    const duplicateCp = cloneCube(solved);
    duplicateCp.cp[1] = 0;
    expectInvalidResult(validateCubieState(duplicateCp), 'INVALID_CUBIE');

    // Out-of-range ep & duplicate ep
    const outOfRangeEp = cloneCube(solved);
    outOfRangeEp.ep[0] = 12;
    expectInvalidResult(validateCubieState(outOfRangeEp), 'INVALID_CUBIE');

    const duplicateEp = cloneCube(solved);
    duplicateEp.ep[1] = 0;
    expectInvalidResult(validateCubieState(duplicateEp), 'INVALID_CUBIE');

    // Out-of-range co & eo
    const outOfRangeCo = cloneCube(solved);
    outOfRangeCo.co[0] = 3;
    expectInvalidResult(validateCubieState(outOfRangeCo), 'INVALID_CUBIE');

    const outOfRangeEo = cloneCube(solved);
    outOfRangeEo.eo[0] = 2;
    expectInvalidResult(validateCubieState(outOfRangeEo), 'INVALID_CUBIE');
  });

  it('enforces priority order: INVALID_CUBIE -> CORNER_TWIST_PARITY -> EDGE_FLIP_PARITY -> PERMUTATION_PARITY', () => {
    // Structural error beats all parity errors
    const structAndParity = createSolvedCube();
    structAndParity.cp[1] = 0; // duplicate corner
    structAndParity.co[0] = 1;
    structAndParity.eo[0] = 1;
    expectInvalidResult(validateCubieState(structAndParity), 'INVALID_CUBIE');

    // Corner twist beats edge flip & permutation parity
    const twistFlipPerm = createSolvedCube();
    twistFlipPerm.co[0] = 1;
    twistFlipPerm.eo[0] = 1;
    twistFlipPerm.cp[0] = 1;
    twistFlipPerm.cp[1] = 0;
    expectInvalidResult(validateCubieState(twistFlipPerm), 'CORNER_TWIST_PARITY');

    // Edge flip beats permutation parity
    const flipPerm = createSolvedCube();
    flipPerm.eo[0] = 1;
    flipPerm.ep[0] = 1;
    flipPerm.ep[1] = 0;
    expectInvalidResult(validateCubieState(flipPerm), 'EDGE_FLIP_PARITY');

    // Permutation parity alone
    const permOnly = createSolvedCube();
    permOnly.cp[0] = 1;
    permOnly.cp[1] = 0;
    expectInvalidResult(validateCubieState(permOnly), 'PERMUTATION_PARITY');
  });
});

describe('T11: transforms — 27-cubie structure, IDs, coordinates, and quaternion invariants', () => {
  it('cubieIdFromHomePosition normalizes -0 to 0 and formats cubie_x_y_z', () => {
    expect(cubieIdFromHomePosition([1, 1, 1])).toBe('cubie_1_1_1');
    expect(cubieIdFromHomePosition([0, 0, 0])).toBe('cubie_0_0_0');
    expect(cubieIdFromHomePosition([-1, -1, -1])).toBe('cubie_-1_-1_-1');
    expect(cubieIdFromHomePosition([-0, -0, -0])).toBe('cubie_0_0_0');
    expect(cubieIdFromHomePosition([1, -0, -1])).toBe('cubie_1_0_-1');
  });

  it('solved cube projects all 27 cubies in deterministic lexicographic order with identity transforms and zero -0', () => {
    const transforms = projectCubieTransforms(createSolvedCube());
    expect(transforms).toHaveLength(27);

    const expectedHomePositions: Vec3Tuple[] = [];
    for (const hx of [-1, 0, 1] as const) {
      for (const hy of [-1, 0, 1] as const) {
        for (const hz of [-1, 0, 1] as const) {
          expectedHomePositions.push([hx, hy, hz]);
        }
      }
    }

    const seenIds = new Set<string>();
    for (let i = 0; i < 27; i += 1) {
      const transform = transforms[i];
      const expectedHome = expectedHomePositions[i];
      if (transform === undefined || expectedHome === undefined) {
        throw new Error(`Missing cubie transform at index ${String(i)}`);
      }
      const expectedId = cubieIdFromHomePosition(expectedHome);
      expect(transform.id).toBe(expectedId);
      seenIds.add(transform.id);

      assertNoNegativeZero(transform.homePosition);
      assertNoNegativeZero(transform.position);
      assertNoNegativeZero(transform.quaternion);

      expect(transform.homePosition).toEqual(expectedHome);
      expect(transform.position).toEqual(expectedHome);
      expect(transform.quaternion).toEqual([0, 0, 0, 1]);
      assertQuaternionInvariants(transform.quaternion);
    }
    expect(seenIds.size).toBe(27);

    // Core is always at index 13
    const core = transforms[13];
    expect(core).toEqual({
      id: 'cubie_0_0_0',
      homePosition: [0, 0, 0],
      position: [0, 0, 0],
      quaternion: [0, 0, 0, 1],
    });
  });

  it('preserves stable IDs, fixed core/centers, unique {-1,0,1}^3 coverage, zero -0, and exact SO(3) quaternions across scrambled states', () => {
    const rng = createMulberry32(0x99887766);
    const states: CubieState[] = [
      ...ALL_MOVES.map((move) => applyMove(createSolvedCube(), move)),
      ...CLASSIC_PRESETS.map((preset) => createClassicPresetCube(preset.id).state),
    ];
    for (let i = 0; i < 15; i += 1) {
      states.push(generateRandomStateCube(rng));
    }

    const solvedTransforms = projectCubieTransforms(createSolvedCube());

    for (const state of states) {
      const transforms = projectCubieTransforms(state);
      expect(transforms).toHaveLength(27);

      const occupiedPositions = new Set<string>();
      for (let i = 0; i < 27; i += 1) {
        const t = transforms[i];
        const ref = solvedTransforms[i];
        if (t === undefined || ref === undefined) {
          throw new Error(`Missing transform at index ${String(i)}`);
        }
        // Index, id, and homePosition are invariant across all states
        expect(t.id).toBe(ref.id);
        expect(t.homePosition).toEqual(ref.homePosition);

        assertNoNegativeZero(t.homePosition);
        assertNoNegativeZero(t.position);
        assertNoNegativeZero(t.quaternion);

        for (const coord of t.position) {
          expect([-1, 0, 1]).toContain(coord);
        }
        occupiedPositions.add(`${String(t.position[0])},${String(t.position[1])},${String(t.position[2])}`);

        assertQuaternionInvariants(t.quaternion);
      }
      expect(occupiedPositions.size).toBe(27);

      // Core at index 13 is always fixed with identity quaternion
      const core = transforms[13];
      expect(core).toEqual({
        id: 'cubie_0_0_0',
        homePosition: [0, 0, 0],
        position: [0, 0, 0],
        quaternion: [0, 0, 0, 1],
      });

      // All 6 centers remain fixed at FACE_NORMALS with identity quaternion
      for (const face of FACES) {
        const [cx, cy, cz] = FACE_NORMALS[face];
        const centerIndex = (cx + 1) * 9 + (cy + 1) * 3 + (cz + 1);
        const center = transforms[centerIndex];
        expect(center).toEqual({
          id: cubieIdFromHomePosition([cx, cy, cz]),
          homePosition: [cx, cy, cz],
          position: [cx, cy, cz],
          quaternion: [0, 0, 0, 1],
        });
      }
    }
  });

  it('projectCubieTransforms throws RangeError on malformed CubieState', () => {
    const solved = createSolvedCube();

    expect(() =>
      projectCubieTransforms({ ...solved, cp: new Uint8Array([0, 1, 2, 3, 4, 5, 6]) }),
    ).toThrow(RangeError);
    expect(() => projectCubieTransforms({ ...solved, co: new Uint8Array(9) })).toThrow(RangeError);
    expect(() =>
      projectCubieTransforms({ ...solved, ep: new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) }),
    ).toThrow(RangeError);
    expect(() => projectCubieTransforms({ ...solved, eo: new Uint8Array(13) })).toThrow(RangeError);

    const outOfRangeCp = cloneCube(solved);
    outOfRangeCp.cp[0] = 8;
    expect(() => projectCubieTransforms(outOfRangeCp)).toThrow(RangeError);

    const duplicateCp = cloneCube(solved);
    duplicateCp.cp[1] = 0;
    expect(() => projectCubieTransforms(duplicateCp)).toThrow(RangeError);

    const outOfRangeEp = cloneCube(solved);
    outOfRangeEp.ep[0] = 12;
    expect(() => projectCubieTransforms(outOfRangeEp)).toThrow(RangeError);

    const duplicateEp = cloneCube(solved);
    duplicateEp.ep[1] = 0;
    expect(() => projectCubieTransforms(duplicateEp)).toThrow(RangeError);

    const outOfRangeCo = cloneCube(solved);
    outOfRangeCo.co[0] = 3;
    expect(() => projectCubieTransforms(outOfRangeCo)).toThrow(RangeError);

    const outOfRangeEo = cloneCube(solved);
    outOfRangeEo.eo[0] = 2;
    expect(() => projectCubieTransforms(outOfRangeEo)).toThrow(RangeError);
  });
});

describe('T12: transforms — independent 54-facelet reconstruction parity proof', () => {
  it('reconstructs toFacelets(cube) bit-for-bit for solved, all 18 single moves, and all 3 classic presets', () => {
    const solved = createSolvedCube();
    expect(reconstructFaceletsFromTransforms(projectCubieTransforms(solved))).toBe(SOLVED_FACELETS);

    for (const move of ALL_MOVES) {
      const state = applyMove(solved, move);
      const reconstructed = reconstructFaceletsFromTransforms(projectCubieTransforms(state));
      expect(reconstructed).toBe(toFacelets(state));
    }

    for (const preset of CLASSIC_PRESETS) {
      const built = createClassicPresetCube(preset.id);
      const reconstructed = reconstructFaceletsFromTransforms(projectCubieTransforms(built.state));
      expect(reconstructed).toBe(built.facelets);
    }
  });

  it('reconstructs toFacelets(cube) bit-for-bit across 50 seeded random scrambles and multi-move sequences', () => {
    const rng = createMulberry32(0xc0ffee06);

    for (let i = 0; i < 50; i += 1) {
      const randomCube = generateRandomStateCube(rng);
      const transforms = projectCubieTransforms(randomCube);
      const reconstructed = reconstructFaceletsFromTransforms(transforms);
      expect(reconstructed).toBe(toFacelets(randomCube));
    }

    // Also verify a sequence of random moves applied incrementally
    let incremental = createSolvedCube();
    for (let step = 0; step < 30; step += 1) {
      const moveIndex = Math.floor(rng() * ALL_MOVES.length);
      const move = ALL_MOVES[moveIndex];
      if (move === undefined) {
        throw new Error(`Missing move at index ${String(moveIndex)}`);
      }
      incremental = applyMove(incremental, move);
      const reconstructed = reconstructFaceletsFromTransforms(projectCubieTransforms(incremental));
      expect(reconstructed).toBe(toFacelets(incremental));
    }

    // Also verify rotateVecByQuat directly on known WCA 90-degree rotations and -0 normalization
    const halfSqrt2 = Math.SQRT1_2;
    // U CW = -90 deg around +Y sends +X (R) to +Z (F)
    const uCwRotated = rotateVecByQuat([1, 0, 0], [0, -halfSqrt2, 0, halfSqrt2]);
    assertNoNegativeZero(uCwRotated);
    expect(Math.abs(uCwRotated[0])).toBeLessThan(EPSILON);
    expect(Math.abs(uCwRotated[1])).toBeLessThan(EPSILON);
    expect(Math.abs(uCwRotated[2] - 1)).toBeLessThan(EPSILON);

    // Zero vector with -0 inputs never emits -0
    const zeroRotated = rotateVecByQuat([-0, -0, -0], [0, 0, 0, 1]);
    assertNoNegativeZero(zeroRotated);
    expect(zeroRotated).toEqual([0, 0, 0]);
  });
});

describe('T13: barrel — src/core/index.ts exports and type contracts', () => {
  it('re-exports validator, transforms, cube, notation, and constants runtime APIs through ../src/core', () => {
    // Validator exports
    expect(CoreBarrel.validateFacelets).toBe(validateFacelets);
    expect(CoreBarrel.validateCubieState).toBe(validateCubieState);
    expect(CoreBarrel.isValidFacelets).toBe(isValidFacelets);

    // Transforms exports
    expect(CoreBarrel.cubieIdFromHomePosition).toBe(cubieIdFromHomePosition);
    expect(CoreBarrel.rotateVecByQuat).toBe(rotateVecByQuat);
    expect(CoreBarrel.projectCubieTransforms).toBe(projectCubieTransforms);

    // Representative constants, notation, and cube exports
    expect(CoreBarrel.SOLVED_FACELETS).toBe(SOLVED_FACELETS);
    expect(CoreBarrel.ALL_MOVES).toBe(ALL_MOVES);
    expect(CoreBarrel.CLASSIC_PRESETS).toBe(CLASSIC_PRESETS);
    expect(CoreBarrel.FACES).toBe(FACES);
    expect(CoreBarrel.FACE_NORMALS).toBe(FACE_NORMALS);
    expect(typeof CoreBarrel.parseMove).toBe('function');
    expect(typeof CoreBarrel.parseMoves).toBe('function');
    expect(typeof CoreBarrel.formatMoves).toBe('function');
    expect(typeof CoreBarrel.invertMove).toBe('function');
    expect(typeof CoreBarrel.invertMoves).toBe('function');
    expect(typeof CoreBarrel.normalizeMoves).toBe('function');
    expect(typeof CoreBarrel.plainEnglishMoveLabel).toBe('function');
    expect(typeof CoreBarrel.NotationError).toBe('function');
    expect(typeof CoreBarrel.FaceletError).toBe('function');
    expect(typeof CoreBarrel.createSolvedCube).toBe('function');
    expect(typeof CoreBarrel.applyMove).toBe('function');
    expect(typeof CoreBarrel.applyMoves).toBe('function');
    expect(typeof CoreBarrel.toFacelets).toBe('function');
    expect(typeof CoreBarrel.fromFacelets).toBe('function');
    expect(typeof CoreBarrel.generateRandomStateCube).toBe('function');
    expect(typeof CoreBarrel.generateEasyScramble).toBe('function');
    expect(typeof CoreBarrel.createClassicPresetCube).toBe('function');

    // End-to-end smoke check exclusively via barrel
    const cube = CoreBarrel.applyMoves(CoreBarrel.createSolvedCube(), CoreBarrel.parseMoves("R U R' U'"));
    const facelets = CoreBarrel.toFacelets(cube);
    expectValidResult(CoreBarrel.validateFacelets(facelets));
    expectValidResult(CoreBarrel.validateCubieState(cube));
    expect(CoreBarrel.isValidFacelets(facelets)).toBe(true);
    expect(CoreBarrel.projectCubieTransforms(cube)).toHaveLength(27);
  });

  it('re-exports exact TypeScript types through ../src/core', () => {
    expectTypeOf<BarrelCubieState>().toEqualTypeOf<CubieState>();
    expectTypeOf<BarrelCubieTransform>().toEqualTypeOf<CubieTransform>();
    expectTypeOf<BarrelFaceletString>().toEqualTypeOf<FaceletString>();
    expectTypeOf<BarrelMove>().toEqualTypeOf<Move>();
    expectTypeOf<BarrelQuatTuple>().toEqualTypeOf<QuatTuple>();
    expectTypeOf<BarrelVec3Tuple>().toEqualTypeOf<Vec3Tuple>();
    expectTypeOf<BarrelValidationErrorCode>().toEqualTypeOf<ValidationErrorCode>();
    expectTypeOf<BarrelValidationResult>().toEqualTypeOf<ValidationResult>();

    expectTypeOf(CoreBarrel.validateFacelets).toEqualTypeOf<
      (facelets: FaceletString) => ValidationResult
    >();
    expectTypeOf(CoreBarrel.validateCubieState).toEqualTypeOf<
      (state: CubieState) => ValidationResult
    >();
    expectTypeOf(CoreBarrel.isValidFacelets).toEqualTypeOf<(facelets: FaceletString) => boolean>();
    expectTypeOf(CoreBarrel.cubieIdFromHomePosition).toEqualTypeOf<(pos: Vec3Tuple) => string>();
    expectTypeOf(CoreBarrel.rotateVecByQuat).toEqualTypeOf<
      (vec: Vec3Tuple, quat: QuatTuple) => Vec3Tuple
    >();
    expectTypeOf(CoreBarrel.projectCubieTransforms).toEqualTypeOf<
      (state: CubieState) => CubieTransform[]
    >();

    // Ensure barrel re-exports all public types from ./types and ./cube identically
    expectTypeOf<BarrelFace>().toEqualTypeOf<Face>();
    expectTypeOf<BarrelAxis>().toEqualTypeOf<Axis>();
    expectTypeOf<BarrelModifier>().toEqualTypeOf<Modifier>();
    expectTypeOf<BarrelCornerName>().toEqualTypeOf<CornerName>();
    expectTypeOf<BarrelEdgeName>().toEqualTypeOf<EdgeName>();
    expectTypeOf<BarrelRng>().toEqualTypeOf<Rng>();
    expectTypeOf<BarrelMovePermutation>().toEqualTypeOf<MovePermutation>();
    expectTypeOf<BarrelNotationErrorCode>().toEqualTypeOf<NotationErrorCode>();
    expectTypeOf<BarrelQuarterTurns>().toEqualTypeOf<QuarterTurns>();
    expectTypeOf<BarrelClassicPresetId>().toEqualTypeOf<ClassicPresetId>();
    expectTypeOf<BarrelClassicPreset>().toEqualTypeOf<ClassicPreset>();
    expectTypeOf<BarrelSolverMode>().toEqualTypeOf<SolverMode>();
    expectTypeOf<BarrelSolvePhase>().toEqualTypeOf<SolvePhase>();
    expectTypeOf<BarrelSolveSubPhase>().toEqualTypeOf<SolveSubPhase>();
    expectTypeOf<BarrelSolveProgress>().toEqualTypeOf<SolveProgress>();
    expectTypeOf<BarrelSolveResult>().toEqualTypeOf<SolveResult>();
    expectTypeOf<BarrelEasyScramble['moves']>().toEqualTypeOf<Move[]>();
    expectTypeOf<BarrelClassicPresetCube['preset']>().toEqualTypeOf<ClassicPreset>();
  });
});

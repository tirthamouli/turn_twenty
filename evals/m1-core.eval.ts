import {
  ALL_MOVES,
  applyMove,
  applyMoves,
  CENTER_FACELET_INDICES,
  CLASSIC_PRESETS,
  CORNER_FACELETS,
  createClassicPresetCube,
  createSolvedCube,
  cubiesEqual,
  FACES,
  formatMoves,
  fromFacelets,
  generateRandomStateCube,
  invertMoves,
  isSolved,
  normalizeMoves,
  NotationError,
  parseMoves,
  projectCubieTransforms,
  rotateVecByQuat,
  SOLVED_FACELETS,
  toFacelets,
  validateCubieState,
  validateFacelets,
} from '../src/core';
import type {
  CubieState,
  CubieTransform,
  Face,
  FaceletString,
  Move,
  QuatTuple,
  Rng,
  ValidationErrorCode,
  Vec3Tuple,
} from '../src/core';
import type { EvalCheckResult, EvalMetricValue, EvalSuiteRunOutput } from './types';

const RANDOM_WALK_STEPS = 10_000;
const ROUNDTRIP_SAMPLES = 1_000;
const SINGMASTER_RANDOM_SAMPLES = 100;
const SINGMASTER_MAX_LEN = 30;
const PROJECTION_RANDOM_SAMPLES = 81;
const PROJECTION_TOTAL_CASES = 1 + ALL_MOVES.length + PROJECTION_RANDOM_SAMPLES;
const EXPECTED_PARITY_CODES = 8;
const EPSILON = 1e-12;

const SEED_RANDOM_WALK = 0x51a7_c0de;
const SEED_ROUNDTRIP = 0x1b87_3593;
const SEED_SINGMASTER = 0x2f6e_2b1c;
const SEED_PROJECTION = 0x7f4a_7c15;

function createMulberry32(seed: number): Rng {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b_79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

function normalizeZero(value: number): number {
  return value === 0 ? 0 : value;
}

function hasNegativeZero(values: readonly number[]): boolean {
  for (const value of values) {
    if (Object.is(value, -0)) {
      return true;
    }
  }
  return false;
}

function replaceFacelets(
  base: FaceletString,
  replacements: readonly (readonly [number, string])[],
): FaceletString {
  const chars = base.split('');
  for (const [index, value] of replacements) {
    chars[index] = value;
  }
  return chars.join('');
}

function swapFacelets(base: FaceletString, i: number, j: number): FaceletString {
  const chars = base.split('');
  const a = chars[i];
  const b = chars[j];
  if (a === undefined || b === undefined) {
    throw new RangeError(`Facelet swap index out of bounds: (${String(i)}, ${String(j)})`);
  }
  chars[i] = b;
  chars[j] = a;
  return chars.join('');
}

function movesEqual(a: readonly Move[], b: readonly Move[]): boolean {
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

function validateOrthogonalQuat(quat: QuatTuple): string | null {
  if (hasNegativeZero(quat)) {
    return `Quaternion contains -0: [${quat.map(String).join(', ')}]`;
  }
  const [qx, qy, qz, qw] = quat;
  const norm = Math.hypot(qx, qy, qz, qw);
  if (Math.abs(norm - 1) >= EPSILON) {
    return `Quaternion is not unit length: norm=${String(norm)}`;
  }

  const col0 = rotateVecByQuat([1, 0, 0], quat);
  const col1 = rotateVecByQuat([0, 1, 0], quat);
  const col2 = rotateVecByQuat([0, 0, 1], quat);
  const cols: readonly [Vec3Tuple, Vec3Tuple, Vec3Tuple] = [col0, col1, col2];

  for (const col of cols) {
    for (const entry of col) {
      const snapped = Math.round(entry);
      if ((snapped !== -1 && snapped !== 0 && snapped !== 1) || Math.abs(entry - snapped) >= EPSILON) {
        return `Rotation matrix entry is not exact 90-degree integer: ${String(entry)}`;
      }
    }
  }

  for (let i = 0; i < 3; i += 1) {
    const ci = cols[i];
    if (ci === undefined) {
      return `Missing rotation column ${String(i)}`;
    }
    for (let j = 0; j < 3; j += 1) {
      const cj = cols[j];
      if (cj === undefined) {
        return `Missing rotation column ${String(j)}`;
      }
      const expected = i === j ? 1 : 0;
      const err = Math.abs(vecDot(ci, cj) - expected);
      if (err >= EPSILON) {
        return `Rotation matrix is not orthogonal at (${String(i)},${String(j)}): error=${String(err)}`;
      }
    }
  }

  const detErr = Math.abs(matrixDet3x3(col0, col1, col2) - 1);
  if (detErr >= EPSILON) {
    return `Rotation matrix determinant is not +1: error=${String(detErr)}`;
  }

  return null;
}

function snapNormalToFace(vec: Vec3Tuple): Face | null {
  const rx = normalizeZero(Math.round(vec[0]));
  const ry = normalizeZero(Math.round(vec[1]));
  const rz = normalizeZero(Math.round(vec[2]));
  if (
    Math.abs(vec[0] - rx) >= EPSILON ||
    Math.abs(vec[1] - ry) >= EPSILON ||
    Math.abs(vec[2] - rz) >= EPSILON
  ) {
    return null;
  }
  if (rx === 0 && ry === 1 && rz === 0) return 'U';
  if (rx === 0 && ry === -1 && rz === 0) return 'D';
  if (rx === 1 && ry === 0 && rz === 0) return 'R';
  if (rx === -1 && ry === 0 && rz === 0) return 'L';
  if (rx === 0 && ry === 0 && rz === 1) return 'F';
  if (rx === 0 && ry === 0 && rz === -1) return 'B';
  return null;
}

function positionAndFaceToIndex(pos: Vec3Tuple, face: Face): number | null {
  const [x, y, z] = pos;
  switch (face) {
    case 'U':
      return y === 1 ? (z + 1) * 3 + (x + 1) : null;
    case 'R':
      return x === 1 ? 9 + (1 - y) * 3 + (1 - z) : null;
    case 'F':
      return z === 1 ? 18 + (1 - y) * 3 + (x + 1) : null;
    case 'D':
      return y === -1 ? 27 + (1 - z) * 3 + (x + 1) : null;
    case 'L':
      return x === -1 ? 36 + (1 - y) * 3 + (z + 1) : null;
    case 'B':
      return z === -1 ? 45 + (1 - y) * 3 + (1 - x) : null;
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

function isExactCubieCoord(value: number): boolean {
  return value === -1 || value === 0 || value === 1;
}

function verifyProjectionCase(state: CubieState, label: string): string | null {
  const transforms: readonly CubieTransform[] = projectCubieTransforms(state);
  if (transforms.length !== 27) {
    return `${label}: expected 27 cubie transforms, got ${String(transforms.length)}`;
  }

  const seenIds = new Set<string>();
  const stickers: (Face | null)[] = new Array<Face | null>(54).fill(null);

  for (const transform of transforms) {
    if (seenIds.has(transform.id)) {
      return `${label}: duplicate cubie id ${transform.id}`;
    }
    seenIds.add(transform.id);

    if (hasNegativeZero(transform.homePosition) || hasNegativeZero(transform.position)) {
      return `${label}: negative zero in coordinates for ${transform.id}`;
    }

    for (const coord of transform.homePosition) {
      if (!isExactCubieCoord(coord)) {
        return `${label}: non-integer homePosition coord ${String(coord)} for ${transform.id}`;
      }
    }
    for (const coord of transform.position) {
      if (!isExactCubieCoord(coord)) {
        return `${label}: non-integer position coord ${String(coord)} for ${transform.id}`;
      }
    }

    const quatError = validateOrthogonalQuat(transform.quaternion);
    if (quatError !== null) {
      return `${label} (${transform.id}): ${quatError}`;
    }

    for (const [color, homeNormal] of getHomeStickers(transform.homePosition)) {
      const rotated = rotateVecByQuat(homeNormal, transform.quaternion);
      if (hasNegativeZero(rotated)) {
        return `${label} (${transform.id}): rotated normal contains -0`;
      }
      const outwardFace = snapNormalToFace(rotated);
      if (outwardFace === null) {
        return `${label} (${transform.id}): rotated normal [${rotated.map(String).join(', ')}] is not cardinal`;
      }
      const index = positionAndFaceToIndex(transform.position, outwardFace);
      if (index === null || index < 0 || index >= 54) {
        return `${label} (${transform.id}): invalid sticker mapping for face ${outwardFace}`;
      }
      if (stickers[index] !== null) {
        return `${label}: duplicate sticker mapped to facelet index ${String(index)}`;
      }
      stickers[index] = color;
    }
  }

  for (let i = 0; i < 54; i += 1) {
    if (stickers[i] === null) {
      return `${label}: missing sticker at facelet index ${String(i)}`;
    }
  }

  const reconstructed = stickers.join('');
  const expected = toFacelets(state);
  if (reconstructed !== expected) {
    return `${label}: facelet mismatch (expected ${expected}, got ${reconstructed})`;
  }

  return null;
}

function runRandomWalkCheck(): { readonly check: EvalCheckResult; readonly steps: number } {
  const rng = createMulberry32(SEED_RANDOM_WALK);
  const walk: Move[] = [];
  let state = createSolvedCube();

  for (let step = 0; step < RANDOM_WALK_STEPS; step += 1) {
    const moveIndex = Math.floor(rng() * ALL_MOVES.length);
    const move = ALL_MOVES[moveIndex];
    if (move === undefined) {
      return {
        steps: step,
        check: {
          id: 'random-walk-10k',
          name: '10,000-step random walk legality & exact inverse',
          status: 'fail',
          detail: `Invalid move index ${String(moveIndex)} at step ${String(step)}`,
        },
      };
    }
    walk.push(move);
    state = applyMove(state, move);
    const validation = validateFacelets(toFacelets(state));
    if (!validation.valid) {
      return {
        steps: step,
        check: {
          id: 'random-walk-10k',
          name: '10,000-step random walk legality & exact inverse',
          status: 'fail',
          detail: `Step ${String(step + 1)} failed validation (${String(validation.code)}): ${String(validation.error)}`,
        },
      };
    }
  }

  const returned = applyMoves(state, invertMoves(walk));
  if (!isSolved(returned)) {
    return {
      steps: RANDOM_WALK_STEPS,
      check: {
        id: 'random-walk-10k',
        name: '10,000-step random walk legality & exact inverse',
        status: 'fail',
        detail: 'Applying invertMoves(walk) did not return the cube to solved state',
      },
    };
  }

  return {
    steps: RANDOM_WALK_STEPS,
    check: {
      id: 'random-walk-10k',
      name: '10,000-step random walk legality & exact inverse',
      status: 'pass',
      detail: `${String(RANDOM_WALK_STEPS)} valid states and exact inverse return verified`,
    },
  };
}

function runGroupLawsCheck(): { readonly check: EvalCheckResult; readonly verified: boolean } {
  const solved = createSolvedCube();

  // X^4 = I for all 6 faces
  for (const face of FACES) {
    let state = solved;
    for (let i = 0; i < 4; i += 1) {
      state = applyMove(state, face);
    }
    if (!isSolved(state)) {
      return {
        verified: false,
        check: {
          id: 'group-laws',
          name: 'Group laws & classic preset invariants',
          status: 'fail',
          detail: `Order law failed: ${face}^4 !== I`,
        },
      };
    }
  }

  // M * M^-1 = I for all 18 moves
  for (const move of ALL_MOVES) {
    const cancelled = applyMoves(applyMove(solved, move), invertMoves([move]));
    if (!isSolved(cancelled)) {
      return {
        verified: false,
        check: {
          id: 'group-laws',
          name: 'Group laws & classic preset invariants',
          status: 'fail',
          detail: `Inverse law failed for move ${move}`,
        },
      };
    }
  }

  // (R U R' U')^6 = I
  const sexyMove = parseMoves("R U R' U'");
  let sexyState = solved;
  for (let i = 0; i < 6; i += 1) {
    sexyState = applyMoves(sexyState, sexyMove);
  }
  if (!isSolved(sexyState)) {
    return {
      verified: false,
      check: {
        id: 'group-laws',
        name: 'Group laws & classic preset invariants',
        status: 'fail',
        detail: "(R U R' U')^6 !== I",
      },
    };
  }

  // (R U)^105 = I
  const ruMove = parseMoves('R U');
  let ruState = solved;
  for (let i = 0; i < 105; i += 1) {
    ruState = applyMoves(ruState, ruMove);
  }
  if (!isSolved(ruState)) {
    return {
      verified: false,
      check: {
        id: 'group-laws',
        name: 'Group laws & classic preset invariants',
        status: 'fail',
        detail: '(R U)^105 !== I',
      },
    };
  }

  // All 3 classic presets validate cleanly + superflip exact structure
  for (const preset of CLASSIC_PRESETS) {
    const { state } = createClassicPresetCube(preset.id);
    const cubieCheck = validateCubieState(state);
    const faceletCheck = validateFacelets(toFacelets(state));
    if (!cubieCheck.valid || !faceletCheck.valid) {
      return {
        verified: false,
        check: {
          id: 'group-laws',
          name: 'Group laws & classic preset invariants',
          status: 'fail',
          detail: `Preset '${preset.id}' failed validation`,
        },
      };
    }

    if (preset.id === 'superflip') {
      for (let i = 0; i < 8; i += 1) {
        if (state.cp[i] !== i || state.co[i] !== 0) {
          return {
            verified: false,
            check: {
              id: 'group-laws',
              name: 'Group laws & classic preset invariants',
              status: 'fail',
              detail: `Superflip corner invariant violated at slot ${String(i)}`,
            },
          };
        }
      }
      for (let i = 0; i < 12; i += 1) {
        if (state.ep[i] !== i || state.eo[i] !== 1) {
          return {
            verified: false,
            check: {
              id: 'group-laws',
              name: 'Group laws & classic preset invariants',
              status: 'fail',
              detail: `Superflip edge invariant violated at slot ${String(i)}`,
            },
          };
        }
      }
    }
  }

  return {
    verified: true,
    check: {
      id: 'group-laws',
      name: 'Group laws & classic preset invariants',
      status: 'pass',
      detail: `X^4=I (6 faces), M*M^-1=I (18 moves), (RUR'U')^6=I, (RU)^105=I, and ${String(CLASSIC_PRESETS.length)} presets verified`,
    },
  };
}

function runRoundtripCheck(): { readonly check: EvalCheckResult; readonly count: number } {
  const rng = createMulberry32(SEED_ROUNDTRIP);

  for (let i = 0; i < ROUNDTRIP_SAMPLES; i += 1) {
    const state = generateRandomStateCube(rng);
    const facelets = toFacelets(state);
    const validation = validateFacelets(facelets);
    if (!validation.valid) {
      return {
        count: i,
        check: {
          id: 'facelet-cubie-roundtrips',
          name: '1,000 random-state cubie↔facelet bijection roundtrips',
          status: 'fail',
          detail: `Sample ${String(i)} produced invalid facelets (${String(validation.code)}): ${String(validation.error)}`,
        },
      };
    }

    const decoded = fromFacelets(facelets);
    if (!cubiesEqual(state, decoded)) {
      return {
        count: i,
        check: {
          id: 'facelet-cubie-roundtrips',
          name: '1,000 random-state cubie↔facelet bijection roundtrips',
          status: 'fail',
          detail: `Sample ${String(i)} failed cubie roundtrip equality`,
        },
      };
    }

    const reEncoded = toFacelets(decoded);
    if (reEncoded !== facelets) {
      return {
        count: i,
        check: {
          id: 'facelet-cubie-roundtrips',
          name: '1,000 random-state cubie↔facelet bijection roundtrips',
          status: 'fail',
          detail: `Sample ${String(i)} failed facelet roundtrip equality`,
        },
      };
    }
  }

  return {
    count: ROUNDTRIP_SAMPLES,
    check: {
      id: 'facelet-cubie-roundtrips',
      name: '1,000 random-state cubie↔facelet bijection roundtrips',
      status: 'pass',
      detail: `${String(ROUNDTRIP_SAMPLES)} exact cubie↔facelet bijections verified`,
    },
  };
}

function runParityErrorCodesCheck(): { readonly check: EvalCheckResult; readonly verified: number } {
  const urf = CORNER_FACELETS[0];
  const ufl = CORNER_FACELETS[1];
  const dfr = CORNER_FACELETS[4];
  if (urf === undefined || ufl === undefined || dfr === undefined) {
    return {
      verified: 0,
      check: {
        id: 'parity-error-codes',
        name: 'All 8 solvability ValidationErrorCode negative fixtures',
        status: 'fail',
        detail: 'Missing CORNER_FACELETS entries for deterministic negative fixtures',
      },
    };
  }

  const fixtures: readonly (readonly [ValidationErrorCode, FaceletString])[] = [
    ['INVALID_LENGTH', SOLVED_FACELETS.slice(0, 53)],
    ['INVALID_CHAR', replaceFacelets(SOLVED_FACELETS, [[0, 'X']])],
    [
      'INVALID_CENTERS',
      swapFacelets(SOLVED_FACELETS, CENTER_FACELET_INDICES.U, CENTER_FACELET_INDICES.R),
    ],
    ['INVALID_COLOR_COUNTS', replaceFacelets(SOLVED_FACELETS, [[0, 'R']])],
    ['INVALID_CUBIE', swapFacelets(SOLVED_FACELETS, urf[0], dfr[0])],
    [
      'CORNER_TWIST_PARITY',
      replaceFacelets(SOLVED_FACELETS, [
        [urf[0], 'F'],
        [urf[1], 'U'],
        [urf[2], 'R'],
      ]),
    ],
    ['EDGE_FLIP_PARITY', swapFacelets(SOLVED_FACELETS, 5, 10)],
    [
      'PERMUTATION_PARITY',
      replaceFacelets(SOLVED_FACELETS, [
        [urf[0], 'U'],
        [urf[1], 'F'],
        [urf[2], 'L'],
        [ufl[0], 'U'],
        [ufl[1], 'R'],
        [ufl[2], 'F'],
      ]),
    ],
  ];

  let verified = 0;
  for (const [expectedCode, fixture] of fixtures) {
    const result = validateFacelets(fixture);
    if (
      result.valid ||
      result.code !== expectedCode ||
      typeof result.error !== 'string' ||
      result.error.length === 0
    ) {
      return {
        verified,
        check: {
          id: 'parity-error-codes',
          name: 'All 8 solvability ValidationErrorCode negative fixtures',
          status: 'fail',
          detail: `Expected ${expectedCode}, received valid=${String(result.valid)}, code=${String(result.code)}, error=${String(result.error)}`,
        },
      };
    }
    verified += 1;
  }

  return {
    verified,
    check: {
      id: 'parity-error-codes',
      name: 'All 8 solvability ValidationErrorCode negative fixtures',
      status: 'pass',
      detail: `${String(verified)}/8 ValidationErrorCode fixtures verified`,
    },
  };
}

function runSingmasterCheck(): { readonly check: EvalCheckResult; readonly count: number } {
  const solved = createSolvedCube();

  // All 18 single moves roundtrip
  for (const move of ALL_MOVES) {
    const formatted = formatMoves([move]);
    const parsed = parseMoves(formatted);
    if (!movesEqual(parsed, [move])) {
      return {
        count: 0,
        check: {
          id: 'singmaster-roundtrips',
          name: 'Singmaster parse/format/invert/normalize & NotationError checks',
          status: 'fail',
          detail: `Single-move roundtrip failed for ${move} -> "${formatted}"`,
        },
      };
    }
  }

  // Invalid tokens must throw NotationError
  for (const invalidToken of ['X', 'R3', 'r']) {
    let threwNotationError = false;
    try {
      parseMoves(invalidToken);
    } catch (error: unknown) {
      threwNotationError = error instanceof NotationError;
    }
    if (!threwNotationError) {
      return {
        count: 0,
        check: {
          id: 'singmaster-roundtrips',
          name: 'Singmaster parse/format/invert/normalize & NotationError checks',
          status: 'fail',
          detail: `Expected NotationError for invalid token '${invalidToken}'`,
        },
      };
    }
  }

  // 100 seeded random sequences (length 1..30)
  const rng = createMulberry32(SEED_SINGMASTER);
  for (let i = 0; i < SINGMASTER_RANDOM_SAMPLES; i += 1) {
    const length = 1 + Math.floor(rng() * SINGMASTER_MAX_LEN);
    const seq: Move[] = [];
    for (let j = 0; j < length; j += 1) {
      const move = ALL_MOVES[Math.floor(rng() * ALL_MOVES.length)];
      if (move === undefined) {
        return {
          count: i,
          check: {
            id: 'singmaster-roundtrips',
            name: 'Singmaster parse/format/invert/normalize & NotationError checks',
            status: 'fail',
            detail: `Move lookup failed at sequence ${String(i)}`,
          },
        };
      }
      seq.push(move);
    }

    const roundtripped = parseMoves(formatMoves(seq));
    if (!movesEqual(roundtripped, seq)) {
      return {
        count: i,
        check: {
          id: 'singmaster-roundtrips',
          name: 'Singmaster parse/format/invert/normalize & NotationError checks',
          status: 'fail',
          detail: `parseMoves(formatMoves(seq)) mismatch at sequence ${String(i)}`,
        },
      };
    }

    const inv = invertMoves(seq);
    if (!movesEqual(invertMoves(inv), seq)) {
      return {
        count: i,
        check: {
          id: 'singmaster-roundtrips',
          name: 'Singmaster parse/format/invert/normalize & NotationError checks',
          status: 'fail',
          detail: `invertMoves double-involution failed at sequence ${String(i)}`,
        },
      };
    }

    const applied = applyMoves(solved, seq);
    if (!isSolved(applyMoves(applied, inv))) {
      return {
        count: i,
        check: {
          id: 'singmaster-roundtrips',
          name: 'Singmaster parse/format/invert/normalize & NotationError checks',
          status: 'fail',
          detail: `invertMoves state cancellation failed at sequence ${String(i)}`,
        },
      };
    }

    const normalized = normalizeMoves(seq);
    if (!cubiesEqual(applied, applyMoves(solved, normalized))) {
      return {
        count: i,
        check: {
          id: 'singmaster-roundtrips',
          name: 'Singmaster parse/format/invert/normalize & NotationError checks',
          status: 'fail',
          detail: `normalizeMoves state equivalence failed at sequence ${String(i)}`,
        },
      };
    }
  }

  return {
    count: SINGMASTER_RANDOM_SAMPLES,
    check: {
      id: 'singmaster-roundtrips',
      name: 'Singmaster parse/format/invert/normalize & NotationError checks',
      status: 'pass',
      detail: `18 single moves, ${String(SINGMASTER_RANDOM_SAMPLES)} random sequences (len 1..30), and 3 invalid tokens verified`,
    },
  };
}

function runProjectionParityCheck(): { readonly check: EvalCheckResult; readonly cases: number } {
  const rng = createMulberry32(SEED_PROJECTION);
  const solved = createSolvedCube();
  let cases = 0;

  const solvedError = verifyProjectionCase(solved, 'solved');
  if (solvedError !== null) {
    return {
      cases,
      check: {
        id: 'projection-3d-parity',
        name: '100-case 27-cubie 3D projection & 54-sticker parity',
        status: 'fail',
        detail: solvedError,
      },
    };
  }
  cases += 1;

  for (const move of ALL_MOVES) {
    const error = verifyProjectionCase(applyMove(solved, move), `move:${move}`);
    if (error !== null) {
      return {
        cases,
        check: {
          id: 'projection-3d-parity',
          name: '100-case 27-cubie 3D projection & 54-sticker parity',
          status: 'fail',
          detail: error,
        },
      };
    }
    cases += 1;
  }

  for (let i = 0; i < PROJECTION_RANDOM_SAMPLES; i += 1) {
    const error = verifyProjectionCase(generateRandomStateCube(rng), `random:${String(i)}`);
    if (error !== null) {
      return {
        cases,
        check: {
          id: 'projection-3d-parity',
          name: '100-case 27-cubie 3D projection & 54-sticker parity',
          status: 'fail',
          detail: error,
        },
      };
    }
    cases += 1;
  }

  return {
    cases,
    check: {
      id: 'projection-3d-parity',
      name: '100-case 27-cubie 3D projection & 54-sticker parity',
      status: 'pass',
      detail: `${String(cases)} states verified (27 cubies, exact integer coords, orthogonal SO(3) quats, 54/54 sticker parity)`,
    },
  };
}

export function runM1CoreEval(): EvalSuiteRunOutput {
  const randomWalk = runRandomWalkCheck();
  const groupLaws = runGroupLawsCheck();
  const roundtrips = runRoundtripCheck();
  const parityCodes = runParityErrorCodesCheck();
  const singmaster = runSingmasterCheck();
  const projection = runProjectionParityCheck();

  const checks: readonly EvalCheckResult[] = [
    randomWalk.check,
    groupLaws.check,
    roundtrips.check,
    parityCodes.check,
    singmaster.check,
    projection.check,
  ];

  const metrics: Readonly<Record<string, EvalMetricValue>> = {
    random_walk_steps: randomWalk.steps,
    parity_error_codes_verified: parityCodes.verified,
    facelet_cubie_roundtrips: roundtrips.count,
    projection_parity_cases: projection.cases,
    singmaster_roundtrips: singmaster.count,
    group_laws_verified: groupLaws.verified,
  };

  const thresholdsMet =
    randomWalk.steps >= RANDOM_WALK_STEPS &&
    parityCodes.verified >= EXPECTED_PARITY_CODES &&
    roundtrips.count >= ROUNDTRIP_SAMPLES &&
    projection.cases >= PROJECTION_TOTAL_CASES &&
    singmaster.count >= SINGMASTER_RANDOM_SAMPLES &&
    groupLaws.verified;

  const allChecksPassed = checks.every((check) => check.status === 'pass');

  return {
    status: allChecksPassed && thresholdsMet ? 'pass' : 'fail',
    metrics,
    checks,
  };
}

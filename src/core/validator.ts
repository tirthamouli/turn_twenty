import { FaceletError, fromFacelets, getPermutationParity } from './cube';
import type { CubieState, FaceletString, ValidationResult } from './types';

const CORNER_COUNT = 8;
const EDGE_COUNT = 12;

export function validateCubieState(state: CubieState): ValidationResult {
  if (
    state.cp.length !== CORNER_COUNT ||
    state.co.length !== CORNER_COUNT ||
    state.ep.length !== EDGE_COUNT ||
    state.eo.length !== EDGE_COUNT
  ) {
    return {
      valid: false,
      code: 'INVALID_CUBIE',
      error: `Invalid CubieState array lengths: expected (8,8,12,12), received (${String(state.cp.length)},${String(state.co.length)},${String(state.ep.length)},${String(state.eo.length)})`,
    };
  }

  const seenCorners = new Uint8Array(CORNER_COUNT);
  let coSum = 0;

  for (let i = 0; i < CORNER_COUNT; i += 1) {
    const piece = state.cp[i];
    if (piece === undefined || !Number.isInteger(piece) || piece < 0 || piece >= CORNER_COUNT) {
      return {
        valid: false,
        code: 'INVALID_CUBIE',
        error: `Corner piece index out of range at slot ${String(i)}: expected 0..7, received ${String(piece)}`,
      };
    }
    if (seenCorners[piece] === 1) {
      return {
        valid: false,
        code: 'INVALID_CUBIE',
        error: `Duplicate corner piece ${String(piece)} detected at slot ${String(i)}`,
      };
    }
    seenCorners[piece] = 1;

    const ori = state.co[i];
    if (ori === undefined || !Number.isInteger(ori) || ori < 0 || ori > 2) {
      return {
        valid: false,
        code: 'INVALID_CUBIE',
        error: `Corner orientation out of range at slot ${String(i)}: expected 0..2, received ${String(ori)}`,
      };
    }
    coSum += ori;
  }

  const seenEdges = new Uint8Array(EDGE_COUNT);
  let eoSum = 0;

  for (let i = 0; i < EDGE_COUNT; i += 1) {
    const piece = state.ep[i];
    if (piece === undefined || !Number.isInteger(piece) || piece < 0 || piece >= EDGE_COUNT) {
      return {
        valid: false,
        code: 'INVALID_CUBIE',
        error: `Edge piece index out of range at slot ${String(i)}: expected 0..11, received ${String(piece)}`,
      };
    }
    if (seenEdges[piece] === 1) {
      return {
        valid: false,
        code: 'INVALID_CUBIE',
        error: `Duplicate edge piece ${String(piece)} detected at slot ${String(i)}`,
      };
    }
    seenEdges[piece] = 1;

    const ori = state.eo[i];
    if (ori === undefined || !Number.isInteger(ori) || ori < 0 || ori > 1) {
      return {
        valid: false,
        code: 'INVALID_CUBIE',
        error: `Edge orientation out of range at slot ${String(i)}: expected 0..1, received ${String(ori)}`,
      };
    }
    eoSum += ori;
  }

  // 6. CORNER_TWIST_PARITY
  if (coSum % 3 !== 0) {
    return {
      valid: false,
      code: 'CORNER_TWIST_PARITY',
      error: `Invalid corner twist parity: sum of corner orientations is ${String(coSum)} (must be divisible by 3)`,
    };
  }

  // 7. EDGE_FLIP_PARITY
  if (eoSum % 2 !== 0) {
    return {
      valid: false,
      code: 'EDGE_FLIP_PARITY',
      error: `Invalid edge flip parity: sum of edge orientations is ${String(eoSum)} (must be divisible by 2)`,
    };
  }

  // 8. PERMUTATION_PARITY
  const cornerParity = getPermutationParity(state.cp);
  const edgeParity = getPermutationParity(state.ep);
  if (cornerParity !== edgeParity) {
    return {
      valid: false,
      code: 'PERMUTATION_PARITY',
      error: `Invalid permutation parity: corner parity (${String(cornerParity)}) does not match edge parity (${String(edgeParity)})`,
    };
  }

  return { valid: true };
}

export function validateFacelets(facelets: FaceletString): ValidationResult {
  let state: CubieState;
  try {
    state = fromFacelets(facelets);
  } catch (error: unknown) {
    if (error instanceof FaceletError) {
      return {
        valid: false,
        code: error.code,
        error: error.message,
      };
    }
    throw error;
  }

  return validateCubieState(state);
}

export function isValidFacelets(facelets: FaceletString): boolean {
  return validateFacelets(facelets).valid;
}

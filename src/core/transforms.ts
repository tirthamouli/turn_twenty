import {
  CORNER_COLORS,
  CORNER_POSITIONS,
  EDGE_COLORS,
  EDGE_POSITIONS,
  FACE_NORMALS,
  FACES,
} from './constants';
import type { CubieState, CubieTransform, QuatTuple, Vec3Tuple } from './types';

const CORNER_COUNT = 8;
const EDGE_COUNT = 12;
const CUBIE_COUNT = 27;
const SIGN_EPSILON = 1e-12;
const IDENTITY_QUAT: QuatTuple = [0, 0, 0, 1];

function normalizeZero(value: number): number {
  return value === 0 ? 0 : value;
}

function normalizeVec3(vec: Vec3Tuple): Vec3Tuple {
  return [normalizeZero(vec[0]), normalizeZero(vec[1]), normalizeZero(vec[2])];
}

function crossVec3(a: Vec3Tuple, b: Vec3Tuple): Vec3Tuple {
  return [
    normalizeZero(a[1] * b[2] - a[2] * b[1]),
    normalizeZero(a[2] * b[0] - a[0] * b[2]),
    normalizeZero(a[0] * b[1] - a[1] * b[0]),
  ];
}

function transformSlotIndex(pos: Vec3Tuple): number {
  return (pos[0] + 1) * 9 + (pos[1] + 1) * 3 + (pos[2] + 1);
}

function canonicalizeQuat(qx: number, qy: number, qz: number, qw: number): QuatTuple {
  const norm = Math.hypot(qx, qy, qz, qw);
  let x = norm === 0 ? 0 : qx / norm;
  let y = norm === 0 ? 0 : qy / norm;
  let z = norm === 0 ? 0 : qz / norm;
  let w = norm === 0 ? 1 : qw / norm;

  const order: readonly [number, number, number, number] = [w, x, y, z];
  for (const component of order) {
    if (Math.abs(component) > SIGN_EPSILON) {
      if (component < 0) {
        x = -x;
        y = -y;
        z = -z;
        w = -w;
      }
      break;
    }
  }

  return [normalizeZero(x), normalizeZero(y), normalizeZero(z), normalizeZero(w)];
}

/**
 * Computes unit quaternion [qx, qy, qz, qw] from R = V * U^T = v0*u0^T + v1*u1^T + v2*u2^T
 * using Shepperd's method matching Three.js right-handed column-vector convention.
 */
function basesToQuat(
  u0: Vec3Tuple,
  u1: Vec3Tuple,
  u2: Vec3Tuple,
  v0: Vec3Tuple,
  v1: Vec3Tuple,
  v2: Vec3Tuple,
): QuatTuple {
  const m00 = v0[0] * u0[0] + v1[0] * u1[0] + v2[0] * u2[0];
  const m01 = v0[0] * u0[1] + v1[0] * u1[1] + v2[0] * u2[1];
  const m02 = v0[0] * u0[2] + v1[0] * u1[2] + v2[0] * u2[2];

  const m10 = v0[1] * u0[0] + v1[1] * u1[0] + v2[1] * u2[0];
  const m11 = v0[1] * u0[1] + v1[1] * u1[1] + v2[1] * u2[1];
  const m12 = v0[1] * u0[2] + v1[1] * u1[2] + v2[1] * u2[2];

  const m20 = v0[2] * u0[0] + v1[2] * u1[0] + v2[2] * u2[0];
  const m21 = v0[2] * u0[1] + v1[2] * u1[1] + v2[2] * u2[1];
  const m22 = v0[2] * u0[2] + v1[2] * u1[2] + v2[2] * u2[2];

  const trace = m00 + m11 + m22;
  let qx: number;
  let qy: number;
  let qz: number;
  let qw: number;

  if (trace > 0) {
    const s = Math.sqrt(trace + 1) * 2;
    qw = 0.25 * s;
    qx = (m21 - m12) / s;
    qy = (m02 - m20) / s;
    qz = (m10 - m01) / s;
  } else if (m00 > m11 && m00 > m22) {
    const s = Math.sqrt(1 + m00 - m11 - m22) * 2;
    qw = (m21 - m12) / s;
    qx = 0.25 * s;
    qy = (m01 + m10) / s;
    qz = (m02 + m20) / s;
  } else if (m11 > m22) {
    const s = Math.sqrt(1 + m11 - m00 - m22) * 2;
    qw = (m02 - m20) / s;
    qx = (m01 + m10) / s;
    qy = 0.25 * s;
    qz = (m12 + m21) / s;
  } else {
    const s = Math.sqrt(1 + m22 - m00 - m11) * 2;
    qw = (m10 - m01) / s;
    qx = (m02 + m20) / s;
    qy = (m12 + m21) / s;
    qz = 0.25 * s;
  }

  return canonicalizeQuat(qx, qy, qz, qw);
}

function assertValidCubieState(state: CubieState): void {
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

  const seenCorners = new Uint8Array(CORNER_COUNT);
  for (let i = 0; i < CORNER_COUNT; i += 1) {
    const piece = state.cp[i];
    const ori = state.co[i];
    if (piece === undefined || !Number.isInteger(piece) || piece < 0 || piece >= CORNER_COUNT) {
      throw new RangeError(
        `Corner piece index out of range at slot ${String(i)}: expected 0..7, received ${String(piece)}`,
      );
    }
    if (seenCorners[piece] === 1) {
      throw new RangeError(
        `Duplicate corner piece ${String(piece)} detected at slot ${String(i)}`,
      );
    }
    seenCorners[piece] = 1;
    if (ori === undefined || !Number.isInteger(ori) || ori < 0 || ori > 2) {
      throw new RangeError(
        `Corner orientation out of range at slot ${String(i)}: expected 0..2, received ${String(ori)}`,
      );
    }
  }

  const seenEdges = new Uint8Array(EDGE_COUNT);
  for (let i = 0; i < EDGE_COUNT; i += 1) {
    const piece = state.ep[i];
    const ori = state.eo[i];
    if (piece === undefined || !Number.isInteger(piece) || piece < 0 || piece >= EDGE_COUNT) {
      throw new RangeError(
        `Edge piece index out of range at slot ${String(i)}: expected 0..11, received ${String(piece)}`,
      );
    }
    if (seenEdges[piece] === 1) {
      throw new RangeError(
        `Duplicate edge piece ${String(piece)} detected at slot ${String(i)}`,
      );
    }
    seenEdges[piece] = 1;
    if (ori === undefined || !Number.isInteger(ori) || ori < 0 || ori > 1) {
      throw new RangeError(
        `Edge orientation out of range at slot ${String(i)}: expected 0..1, received ${String(ori)}`,
      );
    }
  }
}

export function cubieIdFromHomePosition(pos: Vec3Tuple): string {
  const hx = normalizeZero(pos[0]);
  const hy = normalizeZero(pos[1]);
  const hz = normalizeZero(pos[2]);
  return `cubie_${String(hx)}_${String(hy)}_${String(hz)}`;
}

export function rotateVecByQuat(vec: Vec3Tuple, quat: QuatTuple): Vec3Tuple {
  const [vx, vy, vz] = vec;
  const [qx, qy, qz, qw] = quat;

  // 2 * (q x v)
  const tx = 2 * (qy * vz - qz * vy);
  const ty = 2 * (qz * vx - qx * vz);
  const tz = 2 * (qx * vy - qy * vx);

  // v + qw * t + q x t
  const rx = vx + qw * tx + (qy * tz - qz * ty);
  const ry = vy + qw * ty + (qz * tx - qx * tz);
  const rz = vz + qw * tz + (qx * ty - qy * tx);

  return [normalizeZero(rx), normalizeZero(ry), normalizeZero(rz)];
}

export function projectCubieTransforms(state: CubieState): CubieTransform[] {
  assertValidCubieState(state);

  const transforms: (CubieTransform | undefined)[] = new Array<CubieTransform | undefined>(
    CUBIE_COUNT,
  );

  // Inner core cubie at (0, 0, 0) -> always index 13
  const corePos: Vec3Tuple = [0, 0, 0];
  transforms[transformSlotIndex(corePos)] = {
    id: cubieIdFromHomePosition(corePos),
    homePosition: [0, 0, 0],
    position: [0, 0, 0],
    quaternion: [IDENTITY_QUAT[0], IDENTITY_QUAT[1], IDENTITY_QUAT[2], IDENTITY_QUAT[3]],
  };

  // 6 fixed center cubies
  for (const face of FACES) {
    const centerPos = normalizeVec3(FACE_NORMALS[face]);
    transforms[transformSlotIndex(centerPos)] = {
      id: cubieIdFromHomePosition(centerPos),
      homePosition: centerPos,
      position: [centerPos[0], centerPos[1], centerPos[2]],
      quaternion: [IDENTITY_QUAT[0], IDENTITY_QUAT[1], IDENTITY_QUAT[2], IDENTITY_QUAT[3]],
    };
  }

  // 8 corner cubies
  for (let slot = 0; slot < CORNER_COUNT; slot += 1) {
    const piece = state.cp[slot];
    const ori = state.co[slot];
    const slotPos = CORNER_POSITIONS[slot];
    const slotColors = CORNER_COLORS[slot];
    if (
      piece === undefined ||
      ori === undefined ||
      slotPos === undefined ||
      slotColors === undefined
    ) {
      throw new RangeError(`Corner table lookup failed at slot ${String(slot)}`);
    }

    const homePos = CORNER_POSITIONS[piece];
    const homeColors = CORNER_COLORS[piece];
    if (homePos === undefined || homeColors === undefined) {
      throw new RangeError(`Corner table lookup failed for piece ${String(piece)}`);
    }

    const u0 = FACE_NORMALS[homeColors[0]];
    const u1 = FACE_NORMALS[homeColors[1]];
    const u2 = FACE_NORMALS[homeColors[2]];

    const v0Color = slotColors[ori % 3];
    const v1Color = slotColors[(1 + ori) % 3];
    const v2Color = slotColors[(2 + ori) % 3];
    if (v0Color === undefined || v1Color === undefined || v2Color === undefined) {
      throw new RangeError(`Corner destination color lookup failed at slot ${String(slot)}`);
    }

    const v0 = FACE_NORMALS[v0Color];
    const v1 = FACE_NORMALS[v1Color];
    const v2 = FACE_NORMALS[v2Color];

    const normalizedHome = normalizeVec3(homePos);
    const normalizedSlot = normalizeVec3(slotPos);
    transforms[transformSlotIndex(normalizedHome)] = {
      id: cubieIdFromHomePosition(normalizedHome),
      homePosition: normalizedHome,
      position: normalizedSlot,
      quaternion: basesToQuat(u0, u1, u2, v0, v1, v2),
    };
  }

  // 12 edge cubies
  for (let slot = 0; slot < EDGE_COUNT; slot += 1) {
    const piece = state.ep[slot];
    const ori = state.eo[slot];
    const slotPos = EDGE_POSITIONS[slot];
    const slotColors = EDGE_COLORS[slot];
    if (
      piece === undefined ||
      ori === undefined ||
      slotPos === undefined ||
      slotColors === undefined
    ) {
      throw new RangeError(`Edge table lookup failed at slot ${String(slot)}`);
    }

    const homePos = EDGE_POSITIONS[piece];
    const homeColors = EDGE_COLORS[piece];
    if (homePos === undefined || homeColors === undefined) {
      throw new RangeError(`Edge table lookup failed for piece ${String(piece)}`);
    }

    const u0 = FACE_NORMALS[homeColors[0]];
    const u1 = FACE_NORMALS[homeColors[1]];
    const u2 = crossVec3(u0, u1);

    const v0Color = slotColors[ori];
    const v1Color = slotColors[1 - ori];
    if (v0Color === undefined || v1Color === undefined) {
      throw new RangeError(`Edge destination color lookup failed at slot ${String(slot)}`);
    }

    const v0 = FACE_NORMALS[v0Color];
    const v1 = FACE_NORMALS[v1Color];
    const v2 = crossVec3(v0, v1);

    const normalizedHome = normalizeVec3(homePos);
    const normalizedSlot = normalizeVec3(slotPos);
    transforms[transformSlotIndex(normalizedHome)] = {
      id: cubieIdFromHomePosition(normalizedHome),
      homePosition: normalizedHome,
      position: normalizedSlot,
      quaternion: basesToQuat(u0, u1, u2, v0, v1, v2),
    };
  }

  const result: CubieTransform[] = [];
  for (let i = 0; i < CUBIE_COUNT; i += 1) {
    const entry = transforms[i];
    if (entry === undefined) {
      throw new RangeError(`Missing projected cubie transform at index ${String(i)}`);
    }
    result.push(entry);
  }
  return result;
}

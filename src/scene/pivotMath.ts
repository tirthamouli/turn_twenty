import { Quaternion, Vector3, type Object3D } from 'three';
import {
  FACE_AXIS,
  FACE_CW_AXIS_SIGN,
  FACE_LAYER,
  getMoveFace,
  getMoveModifier,
  rotateVecByQuat,
} from '../core';
import type { Axis, CubieTransform, Face, Move, QuatTuple, Vec3Tuple } from '../core';

export interface MoveRotationSpec {
  readonly move: Move;
  readonly face: Face;
  readonly axis: Axis;
  readonly axisVector: Vec3Tuple;
  readonly layer: 1 | -1;
  readonly signedQuarterTurns: -1 | 1 | 2;
  readonly angleRadians: number;
}

export interface PositionLike {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface QuaternionLike {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly w: number;
}

export interface SnappedCubiePose {
  readonly position: Vec3Tuple;
  readonly quaternion: QuatTuple;
}

export interface CubieTransformDriftReport {
  readonly maxPositionDrift: number;
  readonly maxQuaternionDotError: number;
  readonly maxCenterNormalError: number;
  readonly maxOctahedralSnapError: number;
}

export const SLICE_LAYER_EPSILON = 0.5;

const IDENTITY_QUAT: QuatTuple = [0, 0, 0, 1];
const SIGN_EPSILON = 1e-12;

const AXIS_VECTORS: Readonly<Record<Axis, Vec3Tuple>> = {
  x: [1, 0, 0],
  y: [0, 1, 0],
  z: [0, 0, 1],
};

// Pre-allocated module-level scratch objects for zero-allocation hot paths.
const SCRATCH_AXIS_VEC = new Vector3();
const SCRATCH_POS_VEC = new Vector3();
const SCRATCH_CUBIE_QUAT = new Quaternion();
const SCRATCH_ROT_QUAT = new Quaternion();
const SCRATCH_OUT_QUAT = new Quaternion();

function normalizeZero(value: number): number {
  return value === 0 ? 0 : value;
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

function buildOctahedralQuaternions(): readonly QuatTuple[] {
  const s = Math.SQRT1_2;
  const h = 0.5;

  const raw: readonly QuatTuple[] = [
    // Identity (1)
    [0, 0, 0, 1],
    // 180-deg axis rotations (3)
    [1, 0, 0, 0],
    [0, 1, 0, 0],
    [0, 0, 1, 0],
    // +/-90-deg axis rotations (6)
    [s, 0, 0, s],
    [-s, 0, 0, s],
    [0, s, 0, s],
    [0, -s, 0, s],
    [0, 0, s, s],
    [0, 0, -s, s],
    // 180-deg edge-diagonal rotations (6)
    [s, s, 0, 0],
    [s, -s, 0, 0],
    [s, 0, s, 0],
    [s, 0, -s, 0],
    [0, s, s, 0],
    [0, s, -s, 0],
    // +/-120-deg body-diagonal rotations (8)
    [h, h, h, h],
    [h, h, -h, h],
    [h, -h, h, h],
    [h, -h, -h, h],
    [-h, h, h, h],
    [-h, h, -h, h],
    [-h, -h, h, h],
    [-h, -h, -h, h],
  ];

  return raw.map(([qx, qy, qz, qw]) => canonicalizeQuat(qx, qy, qz, qw));
}

export const OCTAHEDRAL_QUATERNIONS: readonly QuatTuple[] = buildOctahedralQuaternions();

function isTuplePosition(pos: Vec3Tuple | PositionLike): pos is Vec3Tuple {
  return Array.isArray(pos);
}

function readAxisCoord(pos: Vec3Tuple | PositionLike, axis: Axis): number {
  if (isTuplePosition(pos)) {
    switch (axis) {
      case 'x':
        return pos[0];
      case 'y':
        return pos[1];
      case 'z':
        return pos[2];
    }
  }
  switch (axis) {
    case 'x':
      return pos.x;
    case 'y':
      return pos.y;
    case 'z':
      return pos.z;
  }
}

function isTupleQuaternion(quat: QuatTuple | QuaternionLike): quat is QuatTuple {
  return Array.isArray(quat);
}

function assertFinite(value: number, label: string): number {
  if (!Number.isFinite(value)) {
    throw new RangeError(`${label} must be finite, received ${String(value)}`);
  }
  return value;
}

function findNearestOctahedralRef(qx: number, qy: number, qz: number, qw: number): QuatTuple {
  assertFinite(qx, 'quaternion.x');
  assertFinite(qy, 'quaternion.y');
  assertFinite(qz, 'quaternion.z');
  assertFinite(qw, 'quaternion.w');

  const norm = Math.hypot(qx, qy, qz, qw);
  if (norm === 0) {
    return IDENTITY_QUAT;
  }

  const nx = qx / norm;
  const ny = qy / norm;
  const nz = qz / norm;
  const nw = qw / norm;

  let best: QuatTuple = IDENTITY_QUAT;
  let bestAbsDot = -1;

  for (const candidate of OCTAHEDRAL_QUATERNIONS) {
    const absDot = Math.abs(
      nx * candidate[0] + ny * candidate[1] + nz * candidate[2] + nw * candidate[3],
    );
    if (absDot > bestAbsDot) {
      bestAbsDot = absDot;
      best = candidate;
    }
  }

  return best;
}

export function getMoveRotationSpec(move: Move): MoveRotationSpec {
  const face = getMoveFace(move);
  const modifier = getMoveModifier(move);
  const axis = FACE_AXIS[face];
  const layer = FACE_LAYER[face];
  const signedQuarterTurns: -1 | 1 | 2 = modifier === '' ? 1 : modifier === "'" ? -1 : 2;
  const angleRadians = normalizeZero(
    signedQuarterTurns * FACE_CW_AXIS_SIGN[face] * (Math.PI / 2),
  );

  return {
    move,
    face,
    axis,
    axisVector: AXIS_VECTORS[axis],
    layer,
    signedQuarterTurns,
    angleRadians,
  };
}

export function selectSliceCubieIndicesInto(
  face: Face,
  positions: readonly (Vec3Tuple | PositionLike)[],
  outIndices: number[],
): number {
  const axis = FACE_AXIS[face];
  const layer = FACE_LAYER[face];
  let count = 0;

  for (let i = 0; i < positions.length; i += 1) {
    const pos = positions[i];
    if (pos === undefined) {
      continue;
    }
    const coord = readAxisCoord(pos, axis);
    if (Math.abs(coord - layer) < SLICE_LAYER_EPSILON) {
      outIndices[count] = i;
      count += 1;
    }
  }

  return count;
}

export function selectSliceCubies(
  face: Face,
  positions: readonly (Vec3Tuple | PositionLike)[],
): number[] {
  const indices: number[] = [];
  selectSliceCubieIndicesInto(face, positions, indices);
  return indices;
}

export function snapGridCoordinate(value: number): -1 | 0 | 1 {
  assertFinite(value, 'grid coordinate');
  const rounded = Math.round(value);
  if (rounded <= -1) {
    return -1;
  }
  if (rounded >= 1) {
    return 1;
  }
  return 0;
}

export function snapPositionToGrid(position: Vec3Tuple | PositionLike): Vec3Tuple {
  if (isTuplePosition(position)) {
    return [
      snapGridCoordinate(position[0]),
      snapGridCoordinate(position[1]),
      snapGridCoordinate(position[2]),
    ];
  }
  return [
    snapGridCoordinate(position.x),
    snapGridCoordinate(position.y),
    snapGridCoordinate(position.z),
  ];
}

export function snapQuaternionToOctahedral(quaternion: QuatTuple | QuaternionLike): QuatTuple {
  const best = isTupleQuaternion(quaternion)
    ? findNearestOctahedralRef(quaternion[0], quaternion[1], quaternion[2], quaternion[3])
    : findNearestOctahedralRef(quaternion.x, quaternion.y, quaternion.z, quaternion.w);
  return [best[0], best[1], best[2], best[3]];
}

export function finalizeCubieSnap(
  position: Vec3Tuple | PositionLike,
  quaternion: QuatTuple | QuaternionLike,
): SnappedCubiePose {
  return {
    position: snapPositionToGrid(position),
    quaternion: snapQuaternionToOctahedral(quaternion),
  };
}

export function finalizeCubieObjectSnap(object: Object3D): void {
  const sx = snapGridCoordinate(object.position.x);
  const sy = snapGridCoordinate(object.position.y);
  const sz = snapGridCoordinate(object.position.z);
  const best = findNearestOctahedralRef(
    object.quaternion.x,
    object.quaternion.y,
    object.quaternion.z,
    object.quaternion.w,
  );
  object.position.set(sx, sy, sz);
  object.quaternion.set(best[0], best[1], best[2], best[3]);
}

export function setPivotRotationAngle(
  pivot: Object3D,
  axis: Axis,
  angleRadians: number,
): void {
  assertFinite(angleRadians, 'angleRadians');
  const angle = normalizeZero(angleRadians);
  switch (axis) {
    case 'x':
      pivot.rotation.set(angle, 0, 0);
      break;
    case 'y':
      pivot.rotation.set(0, angle, 0);
      break;
    case 'z':
      pivot.rotation.set(0, 0, angle);
      break;
  }
}

export function quaternionDotError(
  a: QuatTuple | QuaternionLike,
  b: QuatTuple | QuaternionLike,
): number {
  const ax = assertFinite(isTupleQuaternion(a) ? a[0] : a.x, 'a.x');
  const ay = assertFinite(isTupleQuaternion(a) ? a[1] : a.y, 'a.y');
  const az = assertFinite(isTupleQuaternion(a) ? a[2] : a.z, 'a.z');
  const aw = assertFinite(isTupleQuaternion(a) ? a[3] : a.w, 'a.w');

  const bx = assertFinite(isTupleQuaternion(b) ? b[0] : b.x, 'b.x');
  const by = assertFinite(isTupleQuaternion(b) ? b[1] : b.y, 'b.y');
  const bz = assertFinite(isTupleQuaternion(b) ? b[2] : b.z, 'b.z');
  const bw = assertFinite(isTupleQuaternion(b) ? b[3] : b.w, 'b.w');

  const normA = Math.hypot(ax, ay, az, aw);
  const normB = Math.hypot(bx, by, bz, bw);
  if (normA === 0 || normB === 0) {
    return normA === 0 && normB === 0 ? 0 : 1;
  }

  const absDot = Math.abs((ax * bx + ay * by + az * bz + aw * bw) / (normA * normB));
  return normalizeZero(Math.max(0, 1 - Math.min(1, absDot)));
}

export function applyPivotRotationToPose(
  pose: SnappedCubiePose,
  move: Move,
  easedProgress = 1,
): SnappedCubiePose {
  assertFinite(easedProgress, 'easedProgress');
  const spec = getMoveRotationSpec(move);
  const coord = readAxisCoord(pose.position, spec.axis);

  if (Math.abs(coord - spec.layer) >= SLICE_LAYER_EPSILON) {
    return {
      position: [
        normalizeZero(pose.position[0]),
        normalizeZero(pose.position[1]),
        normalizeZero(pose.position[2]),
      ],
      quaternion: [
        normalizeZero(pose.quaternion[0]),
        normalizeZero(pose.quaternion[1]),
        normalizeZero(pose.quaternion[2]),
        normalizeZero(pose.quaternion[3]),
      ],
    };
  }

  SCRATCH_AXIS_VEC.set(spec.axisVector[0], spec.axisVector[1], spec.axisVector[2]);
  SCRATCH_ROT_QUAT.setFromAxisAngle(SCRATCH_AXIS_VEC, spec.angleRadians * easedProgress);
  SCRATCH_POS_VEC.set(pose.position[0], pose.position[1], pose.position[2]).applyQuaternion(
    SCRATCH_ROT_QUAT,
  );
  SCRATCH_CUBIE_QUAT.set(
    pose.quaternion[0],
    pose.quaternion[1],
    pose.quaternion[2],
    pose.quaternion[3],
  );
  SCRATCH_OUT_QUAT.multiplyQuaternions(SCRATCH_ROT_QUAT, SCRATCH_CUBIE_QUAT);

  return {
    position: [
      normalizeZero(SCRATCH_POS_VEC.x),
      normalizeZero(SCRATCH_POS_VEC.y),
      normalizeZero(SCRATCH_POS_VEC.z),
    ],
    quaternion: [
      normalizeZero(SCRATCH_OUT_QUAT.x),
      normalizeZero(SCRATCH_OUT_QUAT.y),
      normalizeZero(SCRATCH_OUT_QUAT.z),
      normalizeZero(SCRATCH_OUT_QUAT.w),
    ],
  };
}

export function simulatePivotMove(
  transforms: readonly CubieTransform[],
  move: Move,
  snap = true,
): CubieTransform[] {
  const spec = getMoveRotationSpec(move);
  SCRATCH_AXIS_VEC.set(spec.axisVector[0], spec.axisVector[1], spec.axisVector[2]);
  SCRATCH_ROT_QUAT.setFromAxisAngle(SCRATCH_AXIS_VEC, spec.angleRadians);

  const next: CubieTransform[] = [];
  for (const transform of transforms) {
    const coord = readAxisCoord(transform.position, spec.axis);
    if (Math.abs(coord - spec.layer) < SLICE_LAYER_EPSILON) {
      SCRATCH_POS_VEC.set(
        transform.position[0],
        transform.position[1],
        transform.position[2],
      ).applyQuaternion(SCRATCH_ROT_QUAT);
      SCRATCH_CUBIE_QUAT.set(
        transform.quaternion[0],
        transform.quaternion[1],
        transform.quaternion[2],
        transform.quaternion[3],
      );
      SCRATCH_OUT_QUAT.multiplyQuaternions(SCRATCH_ROT_QUAT, SCRATCH_CUBIE_QUAT);

      const pose = snap
        ? finalizeCubieSnap(SCRATCH_POS_VEC, SCRATCH_OUT_QUAT)
        : {
            position: [
              normalizeZero(SCRATCH_POS_VEC.x),
              normalizeZero(SCRATCH_POS_VEC.y),
              normalizeZero(SCRATCH_POS_VEC.z),
            ] as Vec3Tuple,
            quaternion: [
              normalizeZero(SCRATCH_OUT_QUAT.x),
              normalizeZero(SCRATCH_OUT_QUAT.y),
              normalizeZero(SCRATCH_OUT_QUAT.z),
              normalizeZero(SCRATCH_OUT_QUAT.w),
            ] as QuatTuple,
          };

      next.push({
        id: transform.id,
        homePosition: transform.homePosition,
        position: pose.position,
        quaternion: pose.quaternion,
      });
    } else if (snap) {
      const snapped = finalizeCubieSnap(transform.position, transform.quaternion);
      next.push({
        id: transform.id,
        homePosition: transform.homePosition,
        position: snapped.position,
        quaternion: snapped.quaternion,
      });
    } else {
      next.push({
        id: transform.id,
        homePosition: transform.homePosition,
        position: [transform.position[0], transform.position[1], transform.position[2]],
        quaternion: [
          transform.quaternion[0],
          transform.quaternion[1],
          transform.quaternion[2],
          transform.quaternion[3],
        ],
      });
    }
  }

  return next;
}

export function measureCubieTransformDrift(
  actual: readonly CubieTransform[],
  expected: readonly CubieTransform[],
): CubieTransformDriftReport {
  if (actual.length !== expected.length) {
    throw new RangeError(
      `Transform array length mismatch: actual=${String(actual.length)}, expected=${String(expected.length)}`,
    );
  }

  let maxPositionDrift = 0;
  let maxQuaternionDotError = 0;
  let maxCenterNormalError = 0;
  let maxOctahedralSnapError = 0;

  for (let i = 0; i < actual.length; i += 1) {
    const act = actual[i];
    const exp = expected[i];
    if (act === undefined || exp === undefined) {
      throw new RangeError(`Missing cubie transform at index ${String(i)}`);
    }

    const posDrift = Math.max(
      Math.abs(act.position[0] - exp.position[0]),
      Math.abs(act.position[1] - exp.position[1]),
      Math.abs(act.position[2] - exp.position[2]),
    );
    if (posDrift > maxPositionDrift) {
      maxPositionDrift = posDrift;
    }

    const nearestOct = findNearestOctahedralRef(
      act.quaternion[0],
      act.quaternion[1],
      act.quaternion[2],
      act.quaternion[3],
    );
    const snapError = quaternionDotError(act.quaternion, nearestOct);
    if (snapError > maxOctahedralSnapError) {
      maxOctahedralSnapError = snapError;
    }

    const homeNorm =
      Math.abs(exp.homePosition[0]) +
      Math.abs(exp.homePosition[1]) +
      Math.abs(exp.homePosition[2]);

    if (homeNorm === 1) {
      const rotatedNormal = rotateVecByQuat(exp.homePosition, act.quaternion);
      const normalError = Math.hypot(
        rotatedNormal[0] - exp.homePosition[0],
        rotatedNormal[1] - exp.homePosition[1],
        rotatedNormal[2] - exp.homePosition[2],
      );
      if (normalError > maxCenterNormalError) {
        maxCenterNormalError = normalError;
      }
    } else {
      const dotError = quaternionDotError(act.quaternion, exp.quaternion);
      if (dotError > maxQuaternionDotError) {
        maxQuaternionDotError = dotError;
      }
    }
  }

  return {
    maxPositionDrift: normalizeZero(maxPositionDrift),
    maxQuaternionDotError: normalizeZero(maxQuaternionDotError),
    maxCenterNormalError: normalizeZero(maxCenterNormalError),
    maxOctahedralSnapError: normalizeZero(maxOctahedralSnapError),
  };
}

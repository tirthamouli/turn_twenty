import { afterEach, describe, expect, expectTypeOf, it, vi } from 'vitest';
import { Group, PerspectiveCamera, Quaternion, Vector3 } from 'three';
import {
  ALL_MOVES,
  applyMove,
  applyMoves,
  createSolvedCube,
  FACE_AXIS,
  FACE_CW_AXIS_SIGN,
  FACE_LAYER,
  FACE_NORMALS,
  FACE_OFFSET,
  FACES,
  generateRandomStateCube,
  getMoveFace,
  getMoveModifier,
  invertMove,
  invertMoves,
  NotationError,
  projectCubieTransforms,
  rotateVecByQuat,
  toFacelets,
} from '../src/core';
import type {
  Axis,
  CubieTransform,
  Face,
  Move,
  QuatTuple,
  Vec3Tuple,
} from '../src/core';
import { createPlaybackController } from '../src/playback';
import {
  ALL_CUBIE_HOME_POSITIONS,
  getCubieStickers,
  STUDIO_SHADOW_MODE,
} from '../src/scene/materials';
import {
  applyPivotRotationToPose,
  finalizeCubieObjectSnap,
  finalizeCubieSnap,
  getMoveRotationSpec,
  measureCubieTransformDrift,
  OCTAHEDRAL_QUATERNIONS,
  quaternionDotError,
  selectSliceCubieIndicesInto,
  selectSliceCubies,
  setPivotRotationAngle,
  simulatePivotMove,
  SLICE_LAYER_EPSILON,
  snapGridCoordinate,
  snapPositionToGrid,
  snapQuaternionToOctahedral,
} from '../src/scene/pivotMath';
import type {
  CubieTransformDriftReport,
  MoveRotationSpec,
  PositionLike,
  QuaternionLike,
  SnappedCubiePose,
} from '../src/scene/pivotMath';
import { MAX_FRAME_DELTA_MS, PivotAnimator } from '../src/scene/PivotAnimator';
import type { PivotAnimatorProps } from '../src/scene/PivotAnimator';
import { CubeViewport } from '../src/scene/CubeViewport';
import type { CubeViewportHandle, CubeViewportProps } from '../src/scene/CubeViewport';
import {
  CAMERA_MAX_DISTANCE,
  CAMERA_MIN_DISTANCE,
  classifyViewportAspect,
  computeResponsiveCameraFraming,
  CUBE_BOUNDING_RADIUS,
  CUBE_HALF_EXTENT,
  DEFAULT_CAMERA_FOV,
  DEFAULT_CAMERA_POSITION,
  DEFAULT_CAMERA_TARGET,
  DEFAULT_VIEWPORT_ARIA_LABEL,
  ORBIT_DAMPING_FACTOR,
  RESPONSIVE_FILL_HEIGHT,
  RESPONSIVE_FILL_WIDTH,
  ZERO_STAGE_INSETS,
} from '../src/scene/viewportConfig';
import type {
  ResponsiveCameraFraming,
  ViewportAspectClass,
  ViewportStageInsets,
} from '../src/scene/viewportConfig';
import * as sceneBarrel from '../src/scene';

const REACT_MEMO_SYMBOL = Symbol.for('react.memo');
const DRIFT_EPSILON = 1e-12;
const EXPECTED_AXIS_VECTORS: Readonly<Record<Axis, Vec3Tuple>> = {
  x: [1, 0, 0],
  y: [0, 1, 0],
  z: [0, 0, 1],
};
const SIGNED_BASIS_AXES: readonly Vec3Tuple[] = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
  [0, 0, 1],
  [0, 0, -1],
];

function expectIsDefined<T>(value: T | null | undefined, label: string): T {
  if (value === null || value === undefined) {
    throw new Error(`Expected ${label} to be defined`);
  }
  return value;
}

function expectNoNegativeZero(value: number, label: string): void {
  expect(Object.is(value, -0), `${label} must not be -0`).toBe(false);
}

function expectNoNegativeZeroTuple(tuple: readonly number[], label: string): void {
  for (let i = 0; i < tuple.length; i += 1) {
    const component = expectIsDefined(tuple[i], `${label}[${String(i)}]`);
    expectNoNegativeZero(component, `${label}[${String(i)}]`);
  }
}

function createMulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildRandomMoveSequence(count: number, seed: number): Move[] {
  const rng = createMulberry32(seed);
  const moves: Move[] = [];
  for (let i = 0; i < count; i += 1) {
    const index = Math.floor(rng() * ALL_MOVES.length);
    const move = expectIsDefined(ALL_MOVES[index], `ALL_MOVES[${String(index)}]`);
    moves.push(move);
  }
  return moves;
}

function axisCoordinate(pos: Vec3Tuple, axis: Axis): number {
  switch (axis) {
    case 'x':
      return pos[0];
    case 'y':
      return pos[1];
    case 'z':
      return pos[2];
  }
}

function normalToFace(normal: Vec3Tuple): Face {
  const sx = snapGridCoordinate(normal[0]);
  const sy = snapGridCoordinate(normal[1]);
  const sz = snapGridCoordinate(normal[2]);
  for (const face of FACES) {
    const expected = FACE_NORMALS[face];
    if (expected[0] === sx && expected[1] === sy && expected[2] === sz) {
      return face;
    }
  }
  throw new RangeError(
    `Rotated normal (${String(sx)}, ${String(sy)}, ${String(sz)}) does not match any WCA face`,
  );
}

function faceletIndexForSticker(face: Face, pos: Vec3Tuple): number {
  const x = snapGridCoordinate(pos[0]);
  const y = snapGridCoordinate(pos[1]);
  const z = snapGridCoordinate(pos[2]);
  const offset = FACE_OFFSET[face];
  switch (face) {
    case 'U':
      return offset + (z + 1) * 3 + (x + 1);
    case 'R':
      return offset + (1 - y) * 3 + (1 - z);
    case 'F':
      return offset + (1 - y) * 3 + (x + 1);
    case 'D':
      return offset + (1 - z) * 3 + (x + 1);
    case 'L':
      return offset + (1 - y) * 3 + (z + 1);
    case 'B':
      return offset + (1 - y) * 3 + (1 - x);
  }
}

function projectTransformsToFacelets(transforms: readonly CubieTransform[]): string {
  const slots = new Array<string>(54).fill('');
  for (const transform of transforms) {
    const stickers = getCubieStickers(transform.homePosition);
    for (const sticker of stickers) {
      const rotatedNormal = rotateVecByQuat(sticker.normal, transform.quaternion);
      const destFace = normalToFace(rotatedNormal);
      const idx = faceletIndexForSticker(destFace, transform.position);
      expect(slots[idx], `duplicate facelet assignment at index ${String(idx)}`).toBe('');
      slots[idx] = sticker.face;
    }
  }
  return slots.join('');
}

function createHeadlessCubeGraph(): {
  root: Group;
  pivot: Group;
  cubies: Group[];
} {
  const root = new Group();
  root.name = 'turn20-cube-root';
  const pivot = new Group();
  pivot.name = 'turn20-cube-pivot';
  root.add(pivot);

  const solvedTransforms = projectCubieTransforms(createSolvedCube());
  const cubies: Group[] = [];
  for (const transform of solvedTransforms) {
    const cubie = new Group();
    cubie.name = transform.id;
    cubie.position.set(transform.position[0], transform.position[1], transform.position[2]);
    cubie.quaternion.set(
      transform.quaternion[0],
      transform.quaternion[1],
      transform.quaternion[2],
      transform.quaternion[3],
    );
    root.add(cubie);
    cubies.push(cubie);
  }
  root.updateMatrixWorld(true);
  return { root, pivot, cubies };
}

function hydrateHeadlessCubeGraph(
  root: Group,
  pivot: Group,
  cubies: readonly Group[],
  transforms: readonly CubieTransform[],
): void {
  while (pivot.children.length > 0) {
    const child = expectIsDefined(pivot.children[pivot.children.length - 1], 'pivot child');
    root.attach(child);
  }
  pivot.rotation.set(0, 0, 0);
  pivot.updateMatrixWorld(true);

  for (let i = 0; i < cubies.length; i += 1) {
    const cubie = expectIsDefined(cubies[i], `cubies[${String(i)}]`);
    const transform = expectIsDefined(transforms[i], `transforms[${String(i)}]`);
    cubie.position.set(transform.position[0], transform.position[1], transform.position[2]);
    cubie.quaternion.set(
      transform.quaternion[0],
      transform.quaternion[1],
      transform.quaternion[2],
      transform.quaternion[3],
    );
  }
  root.updateMatrixWorld(true);
}

function executeLivePivotMove(
  root: Group,
  pivot: Group,
  cubies: readonly Group[],
  move: Move,
): void {
  const spec = getMoveRotationSpec(move);
  const positions = cubies.map((cubie) => cubie.position);
  const sliceIndices = selectSliceCubies(spec.face, positions);
  expect(sliceIndices).toHaveLength(9);

  pivot.rotation.set(0, 0, 0);
  pivot.updateMatrixWorld(true);
  root.updateMatrixWorld(true);

  for (const idx of sliceIndices) {
    const cubie = expectIsDefined(cubies[idx], `cubies[${String(idx)}]`);
    pivot.attach(cubie);
  }
  expect(pivot.children).toHaveLength(9);

  setPivotRotationAngle(pivot, spec.axis, spec.angleRadians);
  pivot.updateMatrixWorld(true);

  while (pivot.children.length > 0) {
    const child = expectIsDefined(pivot.children[pivot.children.length - 1], 'pivot child');
    root.attach(child);
    finalizeCubieObjectSnap(child);
  }

  pivot.rotation.set(0, 0, 0);
  pivot.updateMatrixWorld(true);
  root.updateMatrixWorld(true);
}

function readTransformsFromGraph(cubies: readonly Group[]): CubieTransform[] {
  return cubies.map((cubie, index) => {
    const homePosition = expectIsDefined(
      ALL_CUBIE_HOME_POSITIONS[index],
      `ALL_CUBIE_HOME_POSITIONS[${String(index)}]`,
    );
    return {
      id: cubie.name,
      homePosition,
      position: [cubie.position.x, cubie.position.y, cubie.position.z],
      quaternion: [
        cubie.quaternion.x,
        cubie.quaternion.y,
        cubie.quaternion.z,
        cubie.quaternion.w,
      ],
    };
  });
}

function expectZeroDrift(
  actual: readonly CubieTransform[],
  expected: readonly CubieTransform[],
  label: string,
): void {
  const report = measureCubieTransformDrift(actual, expected);
  expectTypeOf(report).toExtend<CubieTransformDriftReport>();
  expect(report.maxPositionDrift, `${label} maxPositionDrift`).toBe(0);
  expect(report.maxQuaternionDotError, `${label} maxQuaternionDotError`).toBeLessThan(
    DRIFT_EPSILON,
  );
  expect(report.maxCenterNormalError, `${label} maxCenterNormalError`).toBeLessThan(
    DRIFT_EPSILON,
  );
  expect(report.maxOctahedralSnapError, `${label} maxOctahedralSnapError`).toBeLessThan(
    DRIFT_EPSILON,
  );

  for (let i = 0; i < actual.length; i += 1) {
    const transform = expectIsDefined(actual[i], `${label}[${String(i)}]`);
    expectNoNegativeZeroTuple(transform.position, `${label}[${String(i)}].position`);
    expectNoNegativeZeroTuple(transform.quaternion, `${label}[${String(i)}].quaternion`);
  }
}

function expectIsUnitSignedBasisVector(vec: Vec3Tuple, label: string): void {
  const isMatch = SIGNED_BASIS_AXES.some(
    (axis) =>
      Math.abs(vec[0] - axis[0]) < DRIFT_EPSILON &&
      Math.abs(vec[1] - axis[1]) < DRIFT_EPSILON &&
      Math.abs(vec[2] - axis[2]) < DRIFT_EPSILON,
  );
  expect(isMatch, `${label} should be an exact signed basis axis, got ${JSON.stringify(vec)}`).toBe(
    true,
  );
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('T1: Signed 3D Move Rotation Specs (All 18 HTM Moves & Prime Shortest-Path)', () => {
  it('computes exact face, axis, axisVector, layer, signedQuarterTurns, and angleRadians for all 18 moves', () => {
    expect(ALL_MOVES).toHaveLength(18);

    for (const move of ALL_MOVES) {
      const spec = getMoveRotationSpec(move);
      expectTypeOf(spec).toExtend<MoveRotationSpec>();

      const face = getMoveFace(move);
      const modifier = getMoveModifier(move);
      const axis = FACE_AXIS[face];
      const expectedSignedTurns = modifier === '' ? 1 : modifier === "'" ? -1 : 2;
      const rawAngle = expectedSignedTurns * FACE_CW_AXIS_SIGN[face] * (Math.PI / 2);
      const expectedAngle = rawAngle === 0 ? 0 : rawAngle;

      expect(spec.move).toBe(move);
      expect(spec.face).toBe(face);
      expect(spec.axis).toBe(axis);
      expect(spec.axisVector).toEqual(EXPECTED_AXIS_VECTORS[axis]);
      expect(spec.layer).toBe(FACE_LAYER[face]);
      expect(spec.signedQuarterTurns).toBe(expectedSignedTurns);
      expect(spec.angleRadians).toBe(expectedAngle);
      expectNoNegativeZero(spec.angleRadians, `${move}.angleRadians`);
    }
  });

  it('animates prime moves strictly +/-90 deg and double moves strictly +/-180 deg with opposite inverse signs', () => {
    for (const face of FACES) {
      const cwMove: Move = face;
      const ccwMove: Move = `${face}'`;
      const doubleMove: Move = `${face}2`;

      const cwSpec = getMoveRotationSpec(cwMove);
      const ccwSpec = getMoveRotationSpec(ccwMove);
      const doubleSpec = getMoveRotationSpec(doubleMove);

      expect(cwSpec.signedQuarterTurns).toBe(1);
      expect(ccwSpec.signedQuarterTurns).toBe(-1);
      expect(doubleSpec.signedQuarterTurns).toBe(2);

      expect(Math.abs(cwSpec.angleRadians)).toBe(Math.PI / 2);
      expect(Math.abs(ccwSpec.angleRadians)).toBe(Math.PI / 2);
      expect(Math.abs(doubleSpec.angleRadians)).toBe(Math.PI);

      expect(ccwSpec.angleRadians).toBe(-cwSpec.angleRadians);
      expect(Math.sign(cwSpec.angleRadians)).toBe(-Math.sign(ccwSpec.angleRadians));
      expect(invertMove(cwMove)).toBe(ccwMove);
    }
  });

  it('throws NotationError for invalid move tokens', () => {
    const invalidTokens = ['', 'X', 'U3', "u'", 'RR', "U2'", 'M', 'U '];
    for (const token of invalidTokens) {
      expect(() => getMoveRotationSpec(token as Move)).toThrow(NotationError);
    }
  });
});

describe('T2: WCA Slice Selection (9 Cubies Per Face, Disjointness, Intersections, Noise Tolerance)', () => {
  it('selects strictly 9 unique cubies for every face from both Vec3Tuple[] and Three.js Vector3[]', () => {
    expect(SLICE_LAYER_EPSILON).toBe(0.5);

    const vectorPositions = ALL_CUBIE_HOME_POSITIONS.map(
      (pos) => new Vector3(pos[0], pos[1], pos[2]),
    );
    const selectedByFace = new Map<Face, ReadonlySet<number>>();

    for (const face of FACES) {
      const axis = FACE_AXIS[face];
      const layer = FACE_LAYER[face];

      const fromTuples = selectSliceCubies(face, ALL_CUBIE_HOME_POSITIONS);
      const fromVectors = selectSliceCubies(face, vectorPositions);
      const reusableBuffer: number[] = [];
      const filledCount = selectSliceCubieIndicesInto(
        face,
        ALL_CUBIE_HOME_POSITIONS,
        reusableBuffer,
      );

      expect(fromTuples).toHaveLength(9);
      expect(fromVectors).toEqual(fromTuples);
      expect(filledCount).toBe(9);
      expect(reusableBuffer.slice(0, filledCount)).toEqual(fromTuples);

      const unique = new Set(fromTuples);
      expect(unique.size).toBe(9);
      selectedByFace.set(face, unique);

      for (let i = 0; i < ALL_CUBIE_HOME_POSITIONS.length; i += 1) {
        const pos = expectIsDefined(
          ALL_CUBIE_HOME_POSITIONS[i],
          `ALL_CUBIE_HOME_POSITIONS[${String(i)}]`,
        );
        const onLayer = axisCoordinate(pos, axis) === layer;
        expect(unique.has(i), `${face} slice membership for index ${String(i)}`).toBe(onLayer);
      }
    }

    const oppositePairs: readonly (readonly [Face, Face])[] = [
      ['U', 'D'],
      ['R', 'L'],
      ['F', 'B'],
    ];
    for (const [a, b] of oppositePairs) {
      const setA = expectIsDefined(selectedByFace.get(a), a);
      const setB = expectIsDefined(selectedByFace.get(b), b);
      let overlap = 0;
      for (const idx of setA) {
        if (setB.has(idx)) {
          overlap += 1;
        }
      }
      expect(overlap, `${a}/${b} opposite overlap`).toBe(0);
    }

    for (let i = 0; i < FACES.length; i += 1) {
      for (let j = i + 1; j < FACES.length; j += 1) {
        const faceA = expectIsDefined(FACES[i], `FACES[${String(i)}]`);
        const faceB = expectIsDefined(FACES[j], `FACES[${String(j)}]`);
        if (FACE_AXIS[faceA] === FACE_AXIS[faceB]) {
          continue;
        }
        const setA = expectIsDefined(selectedByFace.get(faceA), faceA);
        const setB = expectIsDefined(selectedByFace.get(faceB), faceB);
        let overlap = 0;
        for (const idx of setA) {
          if (setB.has(idx)) {
            overlap += 1;
          }
        }
        expect(overlap, `${faceA}/${faceB} orthogonal overlap`).toBe(3);
      }
    }
  });

  it('tolerates floating-point drift noise and reuses pre-allocated output buffers', () => {
    const noisyPositions: PositionLike[] = ALL_CUBIE_HOME_POSITIONS.map((pos, idx) => {
      const noiseX = idx % 2 === 0 ? -0.00002 : 0.00003;
      const noiseY = idx % 3 === 0 ? -0.00003 : 0.00002;
      const noiseZ = idx % 5 === 0 ? -0.00002 : 0.00004;
      return {
        x: pos[0] + noiseX,
        y: pos[1] + noiseY,
        z: pos[2] + noiseZ,
      };
    });

    // Place exact spec sample coordinates (0.99998, -0.00003, -1.00002) at slot [1, 0, -1] (index 21)
    noisyPositions[21] = { x: 0.99998, y: -0.00003, z: -1.00002 };

    const buffer: number[] = new Array<number>(9).fill(-1);
    for (const face of FACES) {
      const expected = selectSliceCubies(face, ALL_CUBIE_HOME_POSITIONS);
      const count = selectSliceCubieIndicesInto(face, noisyPositions, buffer);
      expect(count).toBe(9);
      expect(buffer.slice(0, 9)).toEqual(expected);
      expect(selectSliceCubies(face, noisyPositions)).toEqual(expected);
      expect(new Set(expected).size).toBe(9);
    }

    // Compare against clean lattice for cubies [1..26] on a uniform small perturbation
    const uniformlyNoisy: Vec3Tuple[] = ALL_CUBIE_HOME_POSITIONS.map(([x, y, z]) => [
      x === 1 ? 0.99998 : x === -1 ? -1.00002 : -0.00003,
      y === 1 ? 1.00002 : y === -1 ? -0.99998 : -0.00003,
      z === 1 ? 0.99997 : z === -1 ? -1.00002 : 0.00002,
    ]);
    for (const face of FACES) {
      expect(selectSliceCubies(face, uniformlyNoisy)).toEqual(
        selectSliceCubies(face, ALL_CUBIE_HOME_POSITIONS),
      );
    }
  });
});

describe('T3: Octahedral Group Invariants, Snap-to-Grid, -0 Normalization & Quaternion Sign Equivalence', () => {
  it('contains 24 pairwise distinct unit-length octahedral quaternions with zero -0 components mapping all 6 basis axes', () => {
    expect(OCTAHEDRAL_QUATERNIONS).toHaveLength(24);

    for (let i = 0; i < OCTAHEDRAL_QUATERNIONS.length; i += 1) {
      const q = expectIsDefined(
        OCTAHEDRAL_QUATERNIONS[i],
        `OCTAHEDRAL_QUATERNIONS[${String(i)}]`,
      );
      expectNoNegativeZeroTuple(q, `OCTAHEDRAL_QUATERNIONS[${String(i)}]`);
      const norm = Math.hypot(q[0], q[1], q[2], q[3]);
      expect(Math.abs(norm - 1)).toBeLessThan(DRIFT_EPSILON);

      for (const basis of SIGNED_BASIS_AXES) {
        const rotated = rotateVecByQuat(basis, q);
        expectIsUnitSignedBasisVector(rotated, `OCTAHEDRAL[${String(i)}]`);
      }

      for (let j = i + 1; j < OCTAHEDRAL_QUATERNIONS.length; j += 1) {
        const other = expectIsDefined(
          OCTAHEDRAL_QUATERNIONS[j],
          `OCTAHEDRAL_QUATERNIONS[${String(j)}]`,
        );
        expect(quaternionDotError(q, other)).toBeGreaterThan(1e-3);
      }
    }
  });

  it('snaps noisy coordinates and perturbed/negated/unnormalized quaternions across all 24 octahedral rotations with zero -0', () => {
    const samplePose = finalizeCubieSnap([0.99998, -0.00003, -1.00002], [0.00002, -0.00001, 0.00003, 1.00004]);
    expectTypeOf(samplePose).toExtend<SnappedCubiePose>();
    expect(samplePose.position).toEqual([1, 0, -1]);
    expectNoNegativeZeroTuple(samplePose.position, 'samplePose.position');
    expectNoNegativeZeroTuple(samplePose.quaternion, 'samplePose.quaternion');
    expect(quaternionDotError(samplePose.quaternion, [0, 0, 0, 1])).toBeLessThan(DRIFT_EPSILON);

    expect(snapPositionToGrid({ x: -0.00001, y: 1.00002, z: -0.99999 })).toEqual([0, 1, -1]);
    expectNoNegativeZero(snapGridCoordinate(-0), 'snapGridCoordinate(-0)');
    expectNoNegativeZero(snapGridCoordinate(-0.0001), 'snapGridCoordinate(-0.0001)');

    for (let i = 0; i < OCTAHEDRAL_QUATERNIONS.length; i += 1) {
      const canonical = expectIsDefined(
        OCTAHEDRAL_QUATERNIONS[i],
        `OCTAHEDRAL_QUATERNIONS[${String(i)}]`,
      );
      const perturbed: QuatTuple = [
        canonical[0] + 0.0004,
        canonical[1] - 0.0003,
        canonical[2] + 0.0002,
        canonical[3] - 0.0001,
      ];
      const negated: QuatTuple = [
        -canonical[0],
        -canonical[1],
        -canonical[2],
        -canonical[3],
      ];
      const scaled: QuaternionLike = {
        x: canonical[0] * 3.7,
        y: canonical[1] * 3.7,
        z: canonical[2] * 3.7,
        w: canonical[3] * 3.7,
      };

      const snappedPerturbed = snapQuaternionToOctahedral(perturbed);
      const snappedNegated = snapQuaternionToOctahedral(negated);
      const snappedScaled = snapQuaternionToOctahedral(scaled);

      expect(quaternionDotError(snappedPerturbed, canonical)).toBeLessThan(DRIFT_EPSILON);
      expect(quaternionDotError(snappedNegated, canonical)).toBeLessThan(DRIFT_EPSILON);
      expect(quaternionDotError(snappedScaled, canonical)).toBeLessThan(DRIFT_EPSILON);
      expectNoNegativeZeroTuple(snappedPerturbed, `snappedPerturbed[${String(i)}]`);
      expectNoNegativeZeroTuple(snappedNegated, `snappedNegated[${String(i)}]`);
      expectNoNegativeZeroTuple(snappedScaled, `snappedScaled[${String(i)}]`);
    }

    // Explicitly verify gimbal-lock-prone +/-90 deg Y rotations
    const plus90Y = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 2);
    const minus90Y = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), -Math.PI / 2);
    expect(quaternionDotError(snapQuaternionToOctahedral(plus90Y), plus90Y)).toBeLessThan(
      DRIFT_EPSILON,
    );
    expect(quaternionDotError(snapQuaternionToOctahedral(minus90Y), minus90Y)).toBeLessThan(
      DRIFT_EPSILON,
    );
  });

  it('proves quaternion sign equivalence q === -q via quaternionDotError === 0', () => {
    const exactUnitQuats: readonly QuatTuple[] = [
      [0, 0, 0, 1],
      [1, 0, 0, 0],
      [0, 1, 0, 0],
      [0, 0, 1, 0],
      [0.5, 0.5, 0.5, 0.5],
      [0.5, -0.5, 0.5, 0.5],
    ];
    for (const q of exactUnitQuats) {
      const negated: QuatTuple = [-q[0], -q[1], -q[2], -q[3]];
      expect(quaternionDotError(q, negated)).toBe(0);
    }

    for (const q of OCTAHEDRAL_QUATERNIONS) {
      const negated: QuatTuple = [-q[0], -q[1], -q[2], -q[3]];
      expect(quaternionDotError(q, negated)).toBeLessThan(DRIFT_EPSILON);
    }
  });

  it('mutates a Three.js Group in place via finalizeCubieObjectSnap without -0 components', () => {
    const group = new Group();
    group.position.set(0.99998, -0.00003, -1.00002);
    const target = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), -Math.PI / 2);
    group.quaternion.set(
      -(target.x + 0.0003),
      -(target.y - 0.0002),
      -(target.z + 0.0001),
      -(target.w - 0.0004),
    );

    finalizeCubieObjectSnap(group);

    expect([group.position.x, group.position.y, group.position.z]).toEqual([1, 0, -1]);
    expectNoNegativeZeroTuple(
      [group.position.x, group.position.y, group.position.z],
      'group.position',
    );
    expectNoNegativeZeroTuple(
      [group.quaternion.x, group.quaternion.y, group.quaternion.z, group.quaternion.w],
      'group.quaternion',
    );
    expect(quaternionDotError(group.quaternion, target)).toBeLessThan(DRIFT_EPSILON);
  });

  it('throws RangeError on non-finite inputs and snaps zero-norm quaternions to [0, 0, 0, 1]', () => {
    const badValues = [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY];
    for (const bad of badValues) {
      expect(() => snapGridCoordinate(bad)).toThrow(RangeError);
      expect(() => snapPositionToGrid([bad, 0, 0])).toThrow(RangeError);
      expect(() => snapQuaternionToOctahedral([bad, 0, 0, 1])).toThrow(RangeError);
      expect(() => finalizeCubieSnap([0, bad, 0], [0, 0, 0, 1])).toThrow(RangeError);
      expect(() => finalizeCubieSnap([0, 0, 0], [0, 0, bad, 1])).toThrow(RangeError);
    }

    const zeroSnapped = snapQuaternionToOctahedral([0, 0, 0, 0]);
    expect(zeroSnapped).toEqual([0, 0, 0, 1]);
    expectNoNegativeZeroTuple(zeroSnapped, 'zeroSnapped');
  });
});

describe('T4: Single-Move Parity vs src/core projectCubieTransforms Across All 18 Moves', () => {
  it('matches projectCubieTransforms and 54/54 sticker facelets for every move via simulatePivotMove and live Three.js pivot.attach', () => {
    const solved = createSolvedCube();
    const solvedTransforms = projectCubieTransforms(solved);

    for (const move of ALL_MOVES) {
      const expectedCube = applyMove(solved, move);
      const expectedTransforms = projectCubieTransforms(expectedCube);
      const expectedFacelets = toFacelets(expectedCube);

      const simulated = simulatePivotMove(solvedTransforms, move, true);
      expectZeroDrift(simulated, expectedTransforms, `simulatePivotMove(${move})`);
      expect(projectTransformsToFacelets(simulated), `simulated facelets (${move})`).toBe(
        expectedFacelets,
      );

      const { root, pivot, cubies } = createHeadlessCubeGraph();
      executeLivePivotMove(root, pivot, cubies, move);
      expect(pivot.children).toHaveLength(0);
      expect(root.children).toHaveLength(28);

      const liveTransforms = readTransformsFromGraph(cubies);
      expectZeroDrift(liveTransforms, expectedTransforms, `livePivotMove(${move})`);
      expect(projectTransformsToFacelets(liveTransforms), `live facelets (${move})`).toBe(
        expectedFacelets,
      );
    }
  });
});

describe('T5: 500-Move Zero-Drift Stress Chain (Simulated Pivot + Real Three.js pivot.attach + Playback Scrub Parity)', () => {
  it('preserves exact integer coordinates, octahedral quaternions, and 54/54 stickers across 500 random moves', () => {
    const moves = buildRandomMoveSequence(500, 0x20261224);
    let coreState = createSolvedCube();
    let simulated = projectCubieTransforms(coreState);
    const { root, pivot, cubies } = createHeadlessCubeGraph();

    for (let step = 0; step < moves.length; step += 1) {
      const move = expectIsDefined(moves[step], `moves[${String(step)}]`);
      coreState = applyMove(coreState, move);
      simulated = simulatePivotMove(simulated, move, true);
      executeLivePivotMove(root, pivot, cubies, move);
    }

    const expectedTransforms = projectCubieTransforms(coreState);
    const expectedFacelets = toFacelets(coreState);

    expectZeroDrift(simulated, expectedTransforms, '500-move simulated');
    expect(projectTransformsToFacelets(simulated)).toBe(expectedFacelets);

    expect(pivot.children).toHaveLength(0);
    expect(root.children).toHaveLength(28);
    const liveTransforms = readTransformsFromGraph(cubies);
    expectZeroDrift(liveTransforms, expectedTransforms, '500-move live Three.js');
    expect(projectTransformsToFacelets(liveTransforms)).toBe(expectedFacelets);
  });

  it('rotates slice cubies cleanly halfway at t = 0.5 without disturbing non-slice cubies', () => {
    const solved = projectCubieTransforms(createSolvedCube());
    const move: Move = 'R';
    const spec = getMoveRotationSpec(move);
    const sliceSet = new Set(selectSliceCubies(spec.face, ALL_CUBIE_HOME_POSITIONS));

    for (let i = 0; i < solved.length; i += 1) {
      const transform = expectIsDefined(solved[i], `solved[${String(i)}]`);
      const pose: SnappedCubiePose = {
        position: transform.position,
        quaternion: transform.quaternion,
      };
      const midPose = applyPivotRotationToPose(pose, move, 0.5);

      if (sliceSet.has(i)) {
        const expectedMidQuat = new Quaternion().setFromAxisAngle(
          new Vector3(spec.axisVector[0], spec.axisVector[1], spec.axisVector[2]),
          spec.angleRadians * 0.5,
        );
        expect(quaternionDotError(midPose.quaternion, expectedMidQuat)).toBeLessThan(
          DRIFT_EPSILON,
        );
        const homeVec = new Vector3(
          transform.position[0],
          transform.position[1],
          transform.position[2],
        );
        const rotatedHome = homeVec.clone().applyQuaternion(expectedMidQuat);
        expect(Math.abs(midPose.position[0] - rotatedHome.x)).toBeLessThan(DRIFT_EPSILON);
        expect(Math.abs(midPose.position[1] - rotatedHome.y)).toBeLessThan(DRIFT_EPSILON);
        expect(Math.abs(midPose.position[2] - rotatedHome.z)).toBeLessThan(DRIFT_EPSILON);
      } else {
        expect(midPose.position).toEqual(transform.position);
        expect(quaternionDotError(midPose.quaternion, transform.quaternion)).toBeLessThan(
          DRIFT_EPSILON,
        );
      }
    }
  });

  it('stays in exact parity with PlaybackController.advance() and scrubTo(k) rehydration', () => {
    const rng = createMulberry32(0xc0be20);
    const scrambleMoves = buildRandomMoveSequence(12, 0x51a7b3);
    const scrambledCube = applyMoves(createSolvedCube(), scrambleMoves);
    const solutionMoves = invertMoves(scrambleMoves);
    const controller = createPlaybackController({
      initialFacelets: toFacelets(scrambledCube),
      speedMultiplier: 1,
    });

    // Also validate compatibility with a random-state cube facelet initialization
    expect(toFacelets(generateRandomStateCube(rng))).toHaveLength(54);

    controller.loadSolution(
      {
        mode: 'fast',
        moves: solutionMoves,
        moveCount: solutionMoves.length,
        solveTimeMs: 1,
        isProvablyOptimal: false,
      },
      { autoPlay: true },
    );

    const { root, pivot, cubies } = createHeadlessCubeGraph();
    hydrateHeadlessCubeGraph(
      root,
      pivot,
      cubies,
      projectCubieTransforms(controller.getSnapshot().cubeState),
    );

    let activeMoveId: number | null = null;
    let activeMoveSpec: MoveRotationSpec | null = null;

    for (let tick = 0; tick < 2000; tick += 1) {
      const before = controller.getSnapshot();
      if (before.activeAnimation === null) {
        break;
      }
      const prevActive = before.activeAnimation;
      const completed = controller.advance(50);
      const after = controller.getSnapshot();

      if (completed.length === 0 && after.activeAnimation !== null) {
        if (activeMoveId !== after.activeAnimation.id) {
          const spec = getMoveRotationSpec(after.activeAnimation.move);
          const slice = selectSliceCubies(
            spec.face,
            cubies.map((cubie) => cubie.position),
          );
          for (const idx of slice) {
            pivot.attach(expectIsDefined(cubies[idx], `cubies[${String(idx)}]`));
          }
          activeMoveId = after.activeAnimation.id;
          activeMoveSpec = spec;
        }
        if (activeMoveSpec !== null) {
          setPivotRotationAngle(
            pivot,
            activeMoveSpec.axis,
            activeMoveSpec.angleRadians * after.activeAnimation.easedProgress,
          );
          pivot.updateMatrixWorld(true);
        }
      } else if (completed.length === 1) {
        if (activeMoveId === prevActive.id && activeMoveSpec !== null) {
          setPivotRotationAngle(pivot, activeMoveSpec.axis, activeMoveSpec.angleRadians);
          pivot.updateMatrixWorld(true);
          while (pivot.children.length > 0) {
            const child = expectIsDefined(
              pivot.children[pivot.children.length - 1],
              'pivot child',
            );
            root.attach(child);
            finalizeCubieObjectSnap(child);
          }
          pivot.rotation.set(0, 0, 0);
          pivot.updateMatrixWorld(true);
        } else {
          hydrateHeadlessCubeGraph(
            root,
            pivot,
            cubies,
            projectCubieTransforms(after.cubeState),
          );
        }
        activeMoveId = null;
        activeMoveSpec = null;
      } else {
        hydrateHeadlessCubeGraph(
          root,
          pivot,
          cubies,
          projectCubieTransforms(after.cubeState),
        );
        activeMoveId = null;
        activeMoveSpec = null;
      }
    }

    const finished = controller.getSnapshot();
    expect(finished.activeAnimation).toBeNull();
    expect(finished.isSolved).toBe(true);
    expect(pivot.children).toHaveLength(0);
    expectZeroDrift(
      readTransformsFromGraph(cubies),
      projectCubieTransforms(finished.cubeState),
      'PlaybackController finish',
    );
    expect(projectTransformsToFacelets(readTransformsFromGraph(cubies))).toBe(finished.facelets);

    const scrubIndices = [0, 3, Math.floor(solutionMoves.length / 2), solutionMoves.length];
    for (const k of scrubIndices) {
      controller.scrubTo(k);
      const scrubbed = controller.getSnapshot();
      hydrateHeadlessCubeGraph(
        root,
        pivot,
        cubies,
        projectCubieTransforms(scrubbed.cubeState),
      );
      const liveTransforms = readTransformsFromGraph(cubies);
      expectZeroDrift(
        liveTransforms,
        projectCubieTransforms(scrubbed.cubeState),
        `scrubTo(${String(k)})`,
      );
      expect(projectTransformsToFacelets(liveTransforms)).toBe(scrubbed.facelets);
    }
  });
});

describe('T6: Node-Safe Component & Layer 4a Barrel Contract (No WebGL/jsdom Mount)', () => {
  it('runs strictly in Node without DOM or WebGL globals', () => {
    expect(typeof document).toBe('undefined');
    expect(typeof window).toBe('undefined');
    expect(typeof WebGLRenderingContext).toBe('undefined');
  });

  it('exports React.memo PivotAnimator and CubeViewport with expected displayNames, constants, and barrel parity', () => {
    expect(typeof PivotAnimator).toBe('object');
    expect(PivotAnimator).not.toBeNull();
    expect(Reflect.get(PivotAnimator, '$$typeof')).toBe(REACT_MEMO_SYMBOL);
    expect(PivotAnimator.displayName).toBe('PivotAnimator');

    expect(typeof CubeViewport).toBe('object');
    expect(CubeViewport).not.toBeNull();
    expect(Reflect.get(CubeViewport, '$$typeof')).toBe(REACT_MEMO_SYMBOL);
    expect(CubeViewport.displayName).toBe('CubeViewport');

    expect(MAX_FRAME_DELTA_MS).toBe(100);
    expect(DEFAULT_CAMERA_POSITION).toEqual([4.6, 3.8, 5.2]);
    expect(DEFAULT_CAMERA_TARGET).toEqual([0, 0, 0]);
    expect(DEFAULT_CAMERA_FOV).toBe(36);
    expect(CAMERA_MIN_DISTANCE).toBe(5);
    expect(CAMERA_MAX_DISTANCE).toBe(14);
    expect(ORBIT_DAMPING_FACTOR).toBe(0.08);
    expect(DEFAULT_VIEWPORT_ARIA_LABEL).toBe("Interactive 3D Rubik's Cube viewport");
    expect(STUDIO_SHADOW_MODE).toBe('percentage');

    // Barrel re-export parity checks
    expect(sceneBarrel.PivotAnimator).toBe(PivotAnimator);
    expect(sceneBarrel.CubeViewport).toBe(CubeViewport);
    expect(sceneBarrel.STUDIO_SHADOW_MODE).toBe('percentage');
    expect(sceneBarrel.MAX_FRAME_DELTA_MS).toBe(MAX_FRAME_DELTA_MS);
    expect(sceneBarrel.DEFAULT_CAMERA_POSITION).toBe(DEFAULT_CAMERA_POSITION);
    expect(sceneBarrel.DEFAULT_CAMERA_TARGET).toBe(DEFAULT_CAMERA_TARGET);
    expect(sceneBarrel.DEFAULT_CAMERA_FOV).toBe(DEFAULT_CAMERA_FOV);
    expect(sceneBarrel.CAMERA_MIN_DISTANCE).toBe(CAMERA_MIN_DISTANCE);
    expect(sceneBarrel.CAMERA_MAX_DISTANCE).toBe(CAMERA_MAX_DISTANCE);
    expect(sceneBarrel.ORBIT_DAMPING_FACTOR).toBe(ORBIT_DAMPING_FACTOR);
    expect(sceneBarrel.DEFAULT_VIEWPORT_ARIA_LABEL).toBe(DEFAULT_VIEWPORT_ARIA_LABEL);
    expect(sceneBarrel.CUBE_HALF_EXTENT).toBe(CUBE_HALF_EXTENT);
    expect(sceneBarrel.CUBE_BOUNDING_RADIUS).toBe(CUBE_BOUNDING_RADIUS);
    expect(sceneBarrel.RESPONSIVE_FILL_WIDTH).toBe(RESPONSIVE_FILL_WIDTH);
    expect(sceneBarrel.RESPONSIVE_FILL_HEIGHT).toBe(RESPONSIVE_FILL_HEIGHT);
    expect(sceneBarrel.ZERO_STAGE_INSETS).toBe(ZERO_STAGE_INSETS);
    expect(sceneBarrel.classifyViewportAspect).toBe(classifyViewportAspect);
    expect(sceneBarrel.computeResponsiveCameraFraming).toBe(
      computeResponsiveCameraFraming,
    );
    expect(sceneBarrel.finalizeCubieSnap).toBe(finalizeCubieSnap);
    expect(sceneBarrel.getMoveRotationSpec).toBe(getMoveRotationSpec);
    expect(sceneBarrel.selectSliceCubies).toBe(selectSliceCubies);
    expect(sceneBarrel.OCTAHEDRAL_QUATERNIONS).toBe(OCTAHEDRAL_QUATERNIONS);

    expectTypeOf<CubeViewportHandle>().toEqualTypeOf<{ resetCamera(): void }>();
    expectTypeOf<CubeViewportProps>().toExtend<{
      readonly controller: ReturnType<typeof createPlaybackController>;
      readonly theme: 'dark' | 'light';
      readonly stageInsets?: ViewportStageInsets | undefined;
    }>();
    expectTypeOf<PivotAnimatorProps>().toExtend<{
      readonly controller: ReturnType<typeof createPlaybackController>;
    }>();
    expectTypeOf<ViewportAspectClass>().toEqualTypeOf<
      'portrait' | 'landscape' | 'short-landscape'
    >();
    expectTypeOf<ResponsiveCameraFraming>().toExtend<{
      readonly distance: number;
      readonly maxDistance: number;
      readonly position: readonly [number, number, number];
      readonly viewOffsetX: number;
      readonly viewOffsetY: number;
      readonly aspectClass: ViewportAspectClass;
    }>();
  });
});

describe('T7: Unified Bounding-Sphere Camera Framing & 8-Corner Safe-Area Projection (10 Cases)', () => {
  interface FramingTestCase {
    readonly name: string;
    readonly width: number;
    readonly height: number;
    readonly insets: ViewportStageInsets;
  }

  const FRAMING_CASES: readonly FramingTestCase[] = [
    {
      name: 'Desktop 1440x900 Idle (dock open)',
      width: 1440,
      height: 900,
      insets: { top: 64, bottom: 80, left: 0, right: 368 },
    },
    {
      name: 'Desktop 1440x900 Paused (dock open)',
      width: 1440,
      height: 900,
      insets: { top: 64, bottom: 196, left: 0, right: 368 },
    },
    {
      name: 'Desktop 1440x900 Paused (dock closed)',
      width: 1440,
      height: 900,
      insets: { top: 64, bottom: 196, left: 0, right: 0 },
    },
    {
      name: 'Mobile 390x844 Idle',
      width: 390,
      height: 844,
      insets: { top: 60, bottom: 76, left: 0, right: 0 },
    },
    {
      name: 'Mobile 390x844 Paused',
      width: 390,
      height: 844,
      insets: { top: 60, bottom: 208, left: 0, right: 0 },
    },
    {
      name: 'Mobile 390x844 Focus Playing',
      width: 390,
      height: 844,
      insets: { top: 48, bottom: 72, left: 0, right: 0 },
    },
    {
      name: 'Small Mobile 360x740 Paused',
      width: 360,
      height: 740,
      insets: { top: 60, bottom: 208, left: 0, right: 0 },
    },
    {
      name: 'Small Mobile 360x740 Focus Playing',
      width: 360,
      height: 740,
      insets: { top: 48, bottom: 72, left: 0, right: 0 },
    },
    {
      name: 'Landscape 844x390 Paused',
      width: 844,
      height: 390,
      insets: { top: 56, bottom: 136, left: 0, right: 0 },
    },
    {
      name: 'Landscape 844x390 Focus Playing',
      width: 844,
      height: 390,
      insets: { top: 0, bottom: 66, left: 0, right: 0 },
    },
  ];

  const CUBE_CORNERS: readonly Vec3Tuple[] = [
    [-CUBE_HALF_EXTENT, -CUBE_HALF_EXTENT, -CUBE_HALF_EXTENT],
    [-CUBE_HALF_EXTENT, -CUBE_HALF_EXTENT, CUBE_HALF_EXTENT],
    [-CUBE_HALF_EXTENT, CUBE_HALF_EXTENT, -CUBE_HALF_EXTENT],
    [-CUBE_HALF_EXTENT, CUBE_HALF_EXTENT, CUBE_HALF_EXTENT],
    [CUBE_HALF_EXTENT, -CUBE_HALF_EXTENT, -CUBE_HALF_EXTENT],
    [CUBE_HALF_EXTENT, -CUBE_HALF_EXTENT, CUBE_HALF_EXTENT],
    [CUBE_HALF_EXTENT, CUBE_HALF_EXTENT, -CUBE_HALF_EXTENT],
    [CUBE_HALF_EXTENT, CUBE_HALF_EXTENT, CUBE_HALF_EXTENT],
  ];

  it('exports exact responsive framing constants and classifies viewport aspect classes', () => {
    expect(CUBE_HALF_EXTENT).toBe(1.482);
    expect(CUBE_BOUNDING_RADIUS).toBe(2.6);
    expect(RESPONSIVE_FILL_WIDTH).toBe(0.92);
    expect(RESPONSIVE_FILL_HEIGHT).toBe(0.94);
    expect(ZERO_STAGE_INSETS).toEqual({ top: 0, bottom: 0, left: 0, right: 0 });

    expect(classifyViewportAspect(390, 844)).toBe('portrait');
    expect(classifyViewportAspect(360, 740)).toBe('portrait');
    expect(classifyViewportAspect(1440, 900)).toBe('landscape');
    expect(classifyViewportAspect(800, 800)).toBe('landscape');
    expect(classifyViewportAspect(844, 390)).toBe('short-landscape');
    expect(classifyViewportAspect(800, 500)).toBe('short-landscape');
    expect(classifyViewportAspect(800, 501)).toBe('landscape');
    expect(classifyViewportAspect(400, 500)).toBe('portrait');
  });

  it('projects all 8 cube corners inside NDC <= 0.80 and strictly inside inset safe bounds for all 10 cases', () => {
    const baseDistance = Math.hypot(
      DEFAULT_CAMERA_POSITION[0],
      DEFAULT_CAMERA_POSITION[1],
      DEFAULT_CAMERA_POSITION[2],
    );

    for (const testCase of FRAMING_CASES) {
      const { name, width, height, insets } = testCase;
      const framing = computeResponsiveCameraFraming(width, height, insets);

      expect(framing.distance, `${name} distance >= base`).toBeGreaterThanOrEqual(
        baseDistance - DRIFT_EPSILON,
      );
      expect(framing.maxDistance, `${name} maxDistance >= distance`).toBeGreaterThanOrEqual(
        framing.distance,
      );
      expect(framing.maxDistance, `${name} maxDistance >= CAMERA_MAX_DISTANCE`).toBeGreaterThanOrEqual(
        CAMERA_MAX_DISTANCE,
      );
      expect(
        Math.hypot(framing.position[0], framing.position[1], framing.position[2]),
        `${name} position radius`,
      ).toBeCloseTo(framing.distance, 12);

      const camera = new PerspectiveCamera(DEFAULT_CAMERA_FOV, width / height, 0.1, 100);
      camera.position.set(framing.position[0], framing.position[1], framing.position[2]);
      camera.lookAt(DEFAULT_CAMERA_TARGET[0], DEFAULT_CAMERA_TARGET[1], DEFAULT_CAMERA_TARGET[2]);
      camera.setViewOffset(width, height, framing.viewOffsetX, framing.viewOffsetY, width, height);
      camera.updateMatrixWorld(true);
      camera.updateProjectionMatrix();

      let maxAbsNdcX = 0;
      let maxAbsNdcY = 0;
      const projected = new Vector3();

      for (const corner of CUBE_CORNERS) {
        projected.set(corner[0], corner[1], corner[2]).project(camera);
        maxAbsNdcX = Math.max(maxAbsNdcX, Math.abs(projected.x));
        maxAbsNdcY = Math.max(maxAbsNdcY, Math.abs(projected.y));

        const px = (projected.x * 0.5 + 0.5) * width;
        const py = (-projected.y * 0.5 + 0.5) * height;

        expect(
          px,
          `${name} corner px ${String(px)} must be > left inset ${String(insets.left)}`,
        ).toBeGreaterThan(insets.left);
        expect(
          px,
          `${name} corner px ${String(px)} must be < right bound ${String(width - insets.right)}`,
        ).toBeLessThan(width - insets.right);
        expect(
          py,
          `${name} corner py ${String(py)} must be > top inset ${String(insets.top)}`,
        ).toBeGreaterThan(insets.top);
        expect(
          py,
          `${name} corner py ${String(py)} must be < bottom bound ${String(height - insets.bottom)}`,
        ).toBeLessThan(height - insets.bottom);
      }

      expect(maxAbsNdcX, `${name} max(|ndcX|)`).toBeLessThanOrEqual(0.8);
      expect(maxAbsNdcY, `${name} max(|ndcY|)`).toBeLessThanOrEqual(0.8);
    }
  });
});

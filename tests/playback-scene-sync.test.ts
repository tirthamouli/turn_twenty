import { isValidElement, type ReactElement } from 'react';
import { afterEach, describe, expect, expectTypeOf, it, vi } from 'vitest';
import { Environment } from '@react-three/drei';
import { Camera, Group, PerspectiveCamera, Spherical, Vector3 } from 'three';
import type { Object3D } from 'three';
import {
  applyMove,
  applyMoves,
  createSolvedCube,
  FACE_NORMALS,
  FACE_OFFSET,
  FACES,
  invertMoves,
  projectCubieTransforms,
  rotateVecByQuat,
  toFacelets,
} from '../src/core';
import type { CubieState, CubieTransform, Face, Move, Vec3Tuple } from '../src/core';
import {
  createPlaybackController,
  evaluateEasing,
  PlaybackController,
} from '../src/playback';
import type { PlaybackListener } from '../src/playback';
import { ALL_CUBIE_HOME_POSITIONS, getCubieStickers } from '../src/scene/materials';
import {
  getMoveRotationSpec,
  measureCubieTransformDrift,
  snapGridCoordinate,
} from '../src/scene/pivotMath';
import {
  applyResponsiveCameraFraming,
  attachSliceToPivot,
  clearCameraViewOffset,
  createPivotSyncState,
  createResponsiveZoomState,
  detachPivotChildrenToRoot,
  getEnvironmentBakeKey,
  MANUAL_ZOOM_EPSILON,
  recordControlsDistanceChange,
  rehydrateAllCubies,
  resetOrbitCamera,
  resetResponsiveZoomState,
  stepPivotSyncFrame,
  syncZoomTrackerAspectClass,
} from '../src/scene/sceneSync';
import type {
  FramedOrbitControls,
  PivotSyncState,
  ResettableCamera,
  ResponsiveZoomState,
} from '../src/scene/sceneSync';
import {
  CAMERA_MAX_DISTANCE,
  classifyViewportAspect,
  computeResponsiveCameraFraming,
  DEFAULT_CAMERA_FOV,
  DEFAULT_CAMERA_POSITION,
  DEFAULT_CAMERA_TARGET,
  ORBIT_DAMPING_FACTOR,
  ZERO_STAGE_INSETS,
} from '../src/scene/viewportConfig';
import { StudioEnvironment } from '../src/scene/StudioEnvironment';

const DRIFT_EPSILON = 1e-12;
const REACT_MEMO_SYMBOL = Symbol.for('react.memo');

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

function expectExactIntegerCubieCoords(cubie: Object3D, label: string): void {
  const coords: readonly number[] = [cubie.position.x, cubie.position.y, cubie.position.z];
  for (let i = 0; i < coords.length; i += 1) {
    const coord = expectIsDefined(coords[i], `${label}.position[${String(i)}]`);
    expectNoNegativeZero(coord, `${label}.position[${String(i)}]`);
    expect(coord === -1 || coord === 0 || coord === 1, `${label}.position[${String(i)}] must be in {-1, 0, 1}, got ${String(coord)}`).toBe(
      true,
    );
  }
}

function expectZeroDriftAndFacelets(
  cubies: readonly Group[],
  expectedCube: CubieState,
  label: string,
): void {
  const actual = readTransformsFromGraph(cubies);
  const expected = projectCubieTransforms(expectedCube);
  const report = measureCubieTransformDrift(actual, expected);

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

  for (let i = 0; i < cubies.length; i += 1) {
    const cubie = expectIsDefined(cubies[i], `${label} cubie[${String(i)}]`);
    expectExactIntegerCubieCoords(cubie, `${label} cubie[${String(i)}]`);
    const transform = expectIsDefined(actual[i], `${label} transform[${String(i)}]`);
    expectNoNegativeZeroTuple(transform.quaternion, `${label} transform[${String(i)}].quaternion`);
  }

  expect(projectTransformsToFacelets(actual), `${label} 54/54 facelets`).toBe(
    toFacelets(expectedCube),
  );
}

interface OrbitUpdateTraceEntry {
  readonly enableDamping: boolean;
  readonly position: Vec3Tuple;
  readonly target: Vec3Tuple;
}

/**
 * Faithful headless simulator of three-stdlib OrbitControls.update() damping math
 * (sphericalDelta, panOffset, scale, dampingFactor, enableDamping).
 */
class DampedOrbitControlsSimulator implements FramedOrbitControls {
  enableDamping: boolean;
  maxDistance = CAMERA_MAX_DISTANCE;
  readonly dampingFactor: number;
  readonly target: Vector3;
  readonly sphericalDelta = new Spherical(0, 0, 0);
  readonly panOffset = new Vector3(0, 0, 0);
  scale = 1;
  throwOnNextUpdate = false;
  readonly updateTrace: OrbitUpdateTraceEntry[] = [];

  private readonly object: PerspectiveCamera;
  private readonly offset = new Vector3();
  private readonly spherical = new Spherical();

  constructor(
    object: PerspectiveCamera,
    options?: {
      enableDamping?: boolean;
      dampingFactor?: number;
      target?: Vec3Tuple;
    },
  ) {
    this.object = object;
    this.enableDamping = options?.enableDamping ?? true;
    this.dampingFactor = options?.dampingFactor ?? ORBIT_DAMPING_FACTOR;
    const initialTarget = options?.target ?? [0, 0, 0];
    this.target = new Vector3(initialTarget[0], initialTarget[1], initialTarget[2]);
  }

  update(): boolean {
    this.updateTrace.push({
      enableDamping: this.enableDamping,
      position: [this.object.position.x, this.object.position.y, this.object.position.z],
      target: [this.target.x, this.target.y, this.target.z],
    });

    if (this.throwOnNextUpdate) {
      this.throwOnNextUpdate = false;
      throw new Error('Simulated OrbitControls.update failure');
    }

    const position = this.object.position;
    this.offset.copy(position).sub(this.target);
    this.spherical.setFromVector3(this.offset);

    if (this.enableDamping) {
      this.spherical.theta += this.sphericalDelta.theta * this.dampingFactor;
      this.spherical.phi += this.sphericalDelta.phi * this.dampingFactor;
    } else {
      this.spherical.theta += this.sphericalDelta.theta;
      this.spherical.phi += this.sphericalDelta.phi;
    }

    this.spherical.makeSafe();

    if (this.enableDamping) {
      this.target.addScaledVector(this.panOffset, this.dampingFactor);
    } else {
      this.target.add(this.panOffset);
    }

    this.spherical.radius = Math.max(1e-6, this.spherical.radius * this.scale);
    this.offset.setFromSpherical(this.spherical);
    position.copy(this.target).add(this.offset);
    this.object.lookAt(this.target);

    if (this.enableDamping) {
      this.sphericalDelta.theta *= 1 - this.dampingFactor;
      this.sphericalDelta.phi *= 1 - this.dampingFactor;
      this.panOffset.multiplyScalar(1 - this.dampingFactor);
    } else {
      this.sphericalDelta.set(0, 0, 0);
      this.panOffset.set(0, 0, 0);
    }

    this.scale = 1;
    return true;
  }
}

function findElementByType(
  node: unknown,
  targetType: unknown,
): ReactElement<Record<string, unknown>> | null {
  if (Array.isArray(node)) {
    const items: readonly unknown[] = node;
    for (const child of items) {
      const found = findElementByType(child, targetType);
      if (found !== null) {
        return found;
      }
    }
    return null;
  }
  if (!isValidElement<Record<string, unknown>>(node)) {
    return null;
  }
  if (node.type === targetType) {
    return node;
  }
  const children: unknown = node.props['children'];
  if (children !== undefined) {
    return findElementByType(children, targetType);
  }
  return null;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('T1: Intermediate advance() eliminates per-frame listener thrash & heavy allocations', () => {
  it('fires 0 listeners on intermediate ticks, returns frozen EMPTY_MOVES singleton, updates live progress, preserves unchanged field identities, and notifies on discrete transitions', () => {
    const controller = new PlaybackController({ speedMultiplier: 1 });
    const listener = vi.fn<PlaybackListener>();
    controller.subscribe(listener);

    // Discrete transition: enqueueMoves fires listener once.
    controller.enqueueMoves(['R', 'U']);
    expect(listener).toHaveBeenCalledTimes(1);
    listener.mockClear();

    const snapBefore = controller.getSnapshot();
    // useSyncExternalStore contract: repeated reads without mutation return identical reference.
    expect(Object.is(controller.getSnapshot(), snapBefore)).toBe(true);

    // 5 intermediate ticks of 40ms each (200ms < 300ms for R)
    const results: (readonly Move[])[] = [];
    for (let tick = 1; tick <= 5; tick += 1) {
      const completed = controller.advance(40);
      results.push(completed);

      expect(completed).toHaveLength(0);
      expect(Object.isFrozen(completed)).toBe(true);
      expect(listener).not.toHaveBeenCalled();

      const snapMid = controller.getSnapshot();
      // Same-turn caching contract for useSyncExternalStore.
      expect(Object.is(controller.getSnapshot(), snapMid)).toBe(true);

      const active = expectIsDefined(snapMid.activeAnimation, `tick ${String(tick)} active`);
      const expectedElapsed = tick * 40;
      const expectedProgress = expectedElapsed / 300;
      expect(active.move).toBe('R');
      expect(active.elapsedMs).toBeCloseTo(expectedElapsed, 10);
      expect(active.progress).toBeCloseTo(expectedProgress, 10);
      expect(active.easedProgress).toBeCloseTo(evaluateEasing(expectedProgress, false), 10);

      // Zero heavy allocations: unchanged fields retain exact Object.is identity.
      expect(Object.is(snapMid.cubeState, snapBefore.cubeState)).toBe(true);
      expect(Object.is(snapMid.facelets, snapBefore.facelets)).toBe(true);
      expect(Object.is(snapMid.isSolved, snapBefore.isSolved)).toBe(true);
      expect(Object.is(snapMid.comparisonCache, snapBefore.comparisonCache)).toBe(true);
      expect(Object.is(snapMid.queue, snapBefore.queue)).toBe(true);
      expect(Object.is(snapMid.solution, snapBefore.solution)).toBe(true);
      expect(Object.is(snapMid.scrambleSnapshot, snapBefore.scrambleSnapshot)).toBe(true);
    }

    const r1 = expectIsDefined(results[0], 'r1');
    const r2 = expectIsDefined(results[1], 'r2');
    expect(r1).toBe(r2);
    expect(controller.advance(0)).toBe(r1);
    expect(listener).not.toHaveBeenCalled();

    // Discrete transition: move completion (remaining 100ms finishes R, starts U).
    const completedR = controller.advance(100);
    expect(completedR).toEqual(['R']);
    expect(listener).toHaveBeenCalledTimes(1);
    listener.mockClear();

    // Discrete transition: setSpeed fires listener.
    controller.setSpeed(2);
    expect(listener).toHaveBeenCalledTimes(1);
    listener.mockClear();

    // Discrete transition: completeActiveAnimation fires listener.
    expect(controller.completeActiveAnimation()).toBe('U');
    expect(listener).toHaveBeenCalledTimes(1);
    listener.mockClear();

    // Idle advance returns exact same frozen EMPTY_MOVES singleton and fires 0 listeners.
    const idleResult = controller.advance(16);
    expect(idleResult).toBe(r1);
    expect(Object.isFrozen(idleResult)).toBe(true);
    expect(listener).not.toHaveBeenCalled();

    // Discrete transitions: applyScramble, loadSolution, play, pause, scrubTo, resetToSolved.
    const scramble: readonly Move[] = ['R', 'U', 'F'];
    controller.applyScramble(scramble);
    expect(listener).toHaveBeenCalledTimes(1);
    listener.mockClear();

    controller.loadSolution({
      mode: 'fast',
      moves: invertMoves(scramble),
      moveCount: scramble.length,
      solveTimeMs: 2,
      isProvablyOptimal: false,
    });
    expect(listener).toHaveBeenCalledTimes(1);
    listener.mockClear();

    controller.play();
    expect(listener).toHaveBeenCalledTimes(1);
    listener.mockClear();

    controller.pause();
    expect(listener).toHaveBeenCalledTimes(1);
    listener.mockClear();

    controller.scrubTo(1);
    expect(listener).toHaveBeenCalledTimes(1);
    listener.mockClear();

    controller.resetToSolved();
    expect(listener).toHaveBeenCalledTimes(1);
  });
});

describe('T2: stepPivotSyncFrame keeps frameloop="demand" alive via invalidate()', () => {
  it('invokes invalidate() on every active intermediate frame (with 0 store notifications), on move-to-move handoff, and stops once idle', () => {
    const controller = createPlaybackController({ speedMultiplier: 1 });
    const { root, pivot, cubies } = createHeadlessCubeGraph();
    const syncState = createPivotSyncState(-1);
    expectTypeOf(syncState).toEqualTypeOf<PivotSyncState>();

    const invalidate = vi.fn<() => void>();
    const storeListener = vi.fn<PlaybackListener>();
    controller.subscribe(storeListener);

    // Idle tick: syncs initial rehydrateVersion and does not invalidate.
    stepPivotSyncFrame({
      controller,
      rootGroup: root,
      pivotGroup: pivot,
      cubieNodes: cubies,
      syncState,
      deltaSeconds: 0.016,
      invalidate,
    });
    expect(invalidate).not.toHaveBeenCalled();

    controller.enqueueMoves(['R', 'U']);
    storeListener.mockClear();
    invalidate.mockClear();

    // 5 intermediate frames of 50ms each (250ms < 300ms for R)
    for (let i = 1; i <= 5; i += 1) {
      stepPivotSyncFrame({
        controller,
        rootGroup: root,
        pivotGroup: pivot,
        cubieNodes: cubies,
        syncState,
        deltaSeconds: 0.05,
        invalidate,
      });
      expect(invalidate).toHaveBeenCalledTimes(i);
      expect(storeListener).not.toHaveBeenCalled();
    }

    // Frame 6 completes R (300ms) and transitions to queued U -> must still invalidate.
    invalidate.mockClear();
    stepPivotSyncFrame({
      controller,
      rootGroup: root,
      pivotGroup: pivot,
      cubieNodes: cubies,
      syncState,
      deltaSeconds: 0.05,
      invalidate,
    });
    expect(storeListener).toHaveBeenCalledTimes(1);
    expect(controller.getSnapshot().activeAnimation?.move).toBe('U');
    expect(invalidate).toHaveBeenCalledTimes(1);

    // Advance U through 5 intermediate frames + 1 completion frame.
    invalidate.mockClear();
    for (let i = 1; i <= 5; i += 1) {
      stepPivotSyncFrame({
        controller,
        rootGroup: root,
        pivotGroup: pivot,
        cubieNodes: cubies,
        syncState,
        deltaSeconds: 0.05,
        invalidate,
      });
      expect(invalidate).toHaveBeenCalledTimes(i);
    }

    // Complete U -> cube becomes idle.
    stepPivotSyncFrame({
      controller,
      rootGroup: root,
      pivotGroup: pivot,
      cubieNodes: cubies,
      syncState,
      deltaSeconds: 0.05,
      invalidate,
    });
    expect(controller.getSnapshot().activeAnimation).toBeNull();

    // Once idle, subsequent frames must NOT call invalidate().
    invalidate.mockClear();
    for (let i = 0; i < 5; i += 1) {
      stepPivotSyncFrame({
        controller,
        rootGroup: root,
        pivotGroup: pivot,
        cubieNodes: cubies,
        syncState,
        deltaSeconds: 0.016,
        invalidate,
      });
    }
    expect(invalidate).not.toHaveBeenCalled();
    expect(pivot.children).toHaveLength(0);
    expectZeroDriftAndFacelets(
      cubies,
      applyMoves(createSolvedCube(), ['R', 'U']),
      'T2 final pose',
    );
  });
});

describe('T3: External completeActiveAnimation() mid-turn with no queued move', () => {
  it('increments rehydrateVersion and cleanly detaches/snaps all 27 cubies on next frame with 0 drift and 54/54 facelets', () => {
    const controller = new PlaybackController({ speedMultiplier: 1 });
    const { root, pivot, cubies } = createHeadlessCubeGraph();
    const syncState = createPivotSyncState(-1);
    const invalidate = vi.fn<() => void>();

    controller.enqueueMove('R');

    // Advance halfway (2 * 75ms = 150ms = 45 deg rotation on R slice, staying under MAX_FRAME_DELTA_MS=100).
    for (let i = 0; i < 2; i += 1) {
      stepPivotSyncFrame({
        controller,
        rootGroup: root,
        pivotGroup: pivot,
        cubieNodes: cubies,
        syncState,
        deltaSeconds: 0.075,
        invalidate,
      });
    }

    expect(pivot.children).toHaveLength(9);
    expect(syncState.attachedAnimId).not.toBeNull();
    expect(Math.abs(pivot.rotation.x)).toBeCloseTo(Math.PI / 4, 6);

    const versionBefore = controller.getSnapshot().rehydrateVersion;
    const completed = controller.completeActiveAnimation();
    expect(completed).toBe('R');

    const snapAfterComplete = controller.getSnapshot();
    expect(snapAfterComplete.activeAnimation).toBeNull();
    expect(snapAfterComplete.rehydrateVersion).toBe(versionBefore + 1);

    // Next frame must detect rehydrateVersion mismatch, detach pivot, and rehydrate all 27 cubies.
    invalidate.mockClear();
    stepPivotSyncFrame({
      controller,
      rootGroup: root,
      pivotGroup: pivot,
      cubieNodes: cubies,
      syncState,
      deltaSeconds: 0.016,
      invalidate,
    });

    expect(pivot.children).toHaveLength(0);
    expect(root.children).toHaveLength(28);
    expect(syncState.appliedRehydrateVersion).toBe(snapAfterComplete.rehydrateVersion);
    expect(syncState.attachedAnimId).toBeNull();
    expect(syncState.attachedMoveSpec).toBeNull();
    expect(invalidate).not.toHaveBeenCalled();

    expectZeroDriftAndFacelets(
      cubies,
      applyMove(createSolvedCube(), 'R'),
      'T3 mid-turn external complete',
    );
    expect(projectTransformsToFacelets(readTransformsFromGraph(cubies))).toBe(
      snapAfterComplete.facelets,
    );
  });
});

describe('T4: External completeActiveAnimation() mid-turn with queued follow-up moves', () => {
  it('rehydrates R cleanly before selecting U slice and completes [R, U, F2] with 0 drift and 54/54 facelets', () => {
    const controller = new PlaybackController({ speedMultiplier: 1 });
    const { root, pivot, cubies } = createHeadlessCubeGraph();
    const syncState = createPivotSyncState(-1);
    const invalidate = vi.fn<() => void>();

    controller.enqueueMoves(['R', 'U', 'F2']);

    // Advance R halfway (2 * 75ms = 150ms = 45 deg mid-rotation).
    for (let i = 0; i < 2; i += 1) {
      stepPivotSyncFrame({
        controller,
        rootGroup: root,
        pivotGroup: pivot,
        cubieNodes: cubies,
        syncState,
        deltaSeconds: 0.075,
        invalidate,
      });
    }
    const rAnimId = expectIsDefined(controller.getSnapshot().activeAnimation, 'R active').id;
    expect(pivot.children).toHaveLength(9);
    expect(syncState.attachedAnimId).toBe(rAnimId);

    // Externally complete R mid-turn -> U immediately becomes active with a new id.
    const versionBefore = controller.getSnapshot().rehydrateVersion;
    expect(controller.completeActiveAnimation()).toBe('R');

    const afterExternal = controller.getSnapshot();
    expect(afterExternal.rehydrateVersion).toBe(versionBefore + 1);
    const uAnim = expectIsDefined(afterExternal.activeAnimation, 'U active');
    expect(uAnim.move).toBe('U');
    expect(uAnim.id).not.toBe(rAnimId);

    // First tick after external completion: R must rehydrate cleanly before U attaches.
    stepPivotSyncFrame({
      controller,
      rootGroup: root,
      pivotGroup: pivot,
      cubieNodes: cubies,
      syncState,
      deltaSeconds: 0.05,
      invalidate,
    });

    expect(syncState.appliedRehydrateVersion).toBe(afterExternal.rehydrateVersion);
    expect(syncState.attachedAnimId).toBe(uAnim.id);
    expect(pivot.children).toHaveLength(9);

    // Every cubie left on root (non-U slice) must have exact integer coordinates (no +/-0.707 corruption).
    for (const child of root.children) {
      if (child === pivot) {
        continue;
      }
      expectExactIntegerCubieCoords(child, `root child ${child.name}`);
    }

    // Advance remaining frames to finish U and F2.
    for (let tick = 0; tick < 50; tick += 1) {
      if (controller.getSnapshot().activeAnimation === null) {
        break;
      }
      stepPivotSyncFrame({
        controller,
        rootGroup: root,
        pivotGroup: pivot,
        cubieNodes: cubies,
        syncState,
        deltaSeconds: 0.05,
        invalidate,
      });
    }

    expect(controller.getSnapshot().activeAnimation).toBeNull();
    expect(pivot.children).toHaveLength(0);
    expect(root.children).toHaveLength(28);
    expectZeroDriftAndFacelets(
      cubies,
      applyMoves(createSolvedCube(), ['R', 'U', 'F2']),
      'T4 R-external-complete + U + F2',
    );
  });
});

describe('T5: Pre-attach completion, attachedAnimId mismatch guard, and idle completeActiveAnimation()', () => {
  it('(a) handles pre-attach completeActiveAnimation() before any frame has attached R, then finishes U accurately', () => {
    const controller = new PlaybackController({ speedMultiplier: 1 });
    const { root, pivot, cubies } = createHeadlessCubeGraph();
    const syncState = createPivotSyncState(-1);
    const invalidate = vi.fn<() => void>();

    // Sync initial solved state.
    stepPivotSyncFrame({
      controller,
      rootGroup: root,
      pivotGroup: pivot,
      cubieNodes: cubies,
      syncState,
      deltaSeconds: 0.016,
      invalidate,
    });
    expect(syncState.appliedRehydrateVersion).toBe(0);

    // Enqueue ['R', 'U'] and immediately complete 'R' BEFORE any stepPivotSyncFrame attaches it.
    controller.enqueueMoves(['R', 'U']);
    expect(controller.completeActiveAnimation()).toBe('R');
    expect(controller.getSnapshot().rehydrateVersion).toBe(1);
    expect(controller.getSnapshot().activeAnimation?.move).toBe('U');

    // Run frames to finish U.
    for (let tick = 0; tick < 20; tick += 1) {
      if (controller.getSnapshot().activeAnimation === null) {
        break;
      }
      stepPivotSyncFrame({
        controller,
        rootGroup: root,
        pivotGroup: pivot,
        cubieNodes: cubies,
        syncState,
        deltaSeconds: 0.05,
        invalidate,
      });
    }

    expect(controller.getSnapshot().activeAnimation).toBeNull();
    expect(pivot.children).toHaveLength(0);
    expectZeroDriftAndFacelets(
      cubies,
      applyMoves(createSolvedCube(), ['R', 'U']),
      'T5a pre-attach complete',
    );
  });

  it('(b) guards against stale attachedAnimId !== prevActive.id even when appliedRehydrateVersion matches', () => {
    const controller = new PlaybackController({ speedMultiplier: 1 });
    const { root, pivot, cubies } = createHeadlessCubeGraph();
    const syncState = createPivotSyncState(-1);
    const invalidate = vi.fn<() => void>();

    controller.enqueueMoves(['R', 'U']);

    // Attach R at 45 deg (2 * 75ms = 150ms).
    for (let i = 0; i < 2; i += 1) {
      stepPivotSyncFrame({
        controller,
        rootGroup: root,
        pivotGroup: pivot,
        cubieNodes: cubies,
        syncState,
        deltaSeconds: 0.075,
        invalidate,
      });
    }
    expect(pivot.children).toHaveLength(9);
    const staleRId = expectIsDefined(syncState.attachedAnimId, 'stale R id');

    // Externally complete R -> U is active, rehydrateVersion increments.
    expect(controller.completeActiveAnimation()).toBe('R');

    // Force appliedRehydrateVersion to match snapshot so ONLY the belt-and-suspenders
    // attachedAnimId !== prevActive.id guard can detect the mismatch.
    syncState.appliedRehydrateVersion = controller.getSnapshot().rehydrateVersion;
    expect(syncState.attachedAnimId).toBe(staleRId);
    expect(controller.getSnapshot().activeAnimation?.id).not.toBe(staleRId);

    // Step frames until U finishes.
    for (let tick = 0; tick < 20; tick += 1) {
      if (controller.getSnapshot().activeAnimation === null) {
        break;
      }
      stepPivotSyncFrame({
        controller,
        rootGroup: root,
        pivotGroup: pivot,
        cubieNodes: cubies,
        syncState,
        deltaSeconds: 0.05,
        invalidate,
      });
    }

    expect(controller.getSnapshot().activeAnimation).toBeNull();
    expect(pivot.children).toHaveLength(0);
    expectZeroDriftAndFacelets(
      cubies,
      applyMoves(createSolvedCube(), ['R', 'U']),
      'T5b attachedAnimId mismatch guard (active)',
    );

    // Also verify direct helper exports & idle stale-attachment guard (prevActive === null).
    const idleController = new PlaybackController({ speedMultiplier: 1 });
    const idleGraph = createHeadlessCubeGraph();
    const idleSync = createPivotSyncState(0);
    const rSpec = getMoveRotationSpec('R');
    attachSliceToPivot(idleGraph.root, idleGraph.pivot, idleGraph.cubies, rSpec);
    idleGraph.pivot.rotation.set(-Math.PI / 4, 0, 0);
    idleGraph.pivot.updateMatrixWorld(true);
    idleSync.attachedAnimId = 999;
    idleSync.attachedMoveSpec = rSpec;

    stepPivotSyncFrame({
      controller: idleController,
      rootGroup: idleGraph.root,
      pivotGroup: idleGraph.pivot,
      cubieNodes: idleGraph.cubies,
      syncState: idleSync,
      deltaSeconds: 0.016,
      invalidate,
    });

    expect(idleGraph.pivot.children).toHaveLength(0);
    expect(idleSync.attachedAnimId).toBeNull();
    expect(idleSync.attachedMoveSpec).toBeNull();
    expectZeroDriftAndFacelets(
      idleGraph.cubies,
      createSolvedCube(),
      'T5b idle stale attachment guard',
    );

    // Exercise detachPivotChildrenToRoot + rehydrateAllCubies directly.
    attachSliceToPivot(idleGraph.root, idleGraph.pivot, idleGraph.cubies, rSpec);
    expect(idleGraph.pivot.children).toHaveLength(9);
    detachPivotChildrenToRoot(idleGraph.root, idleGraph.pivot, true);
    expect(idleGraph.pivot.children).toHaveLength(0);
    rehydrateAllCubies(
      idleGraph.root,
      idleGraph.pivot,
      idleGraph.cubies,
      projectCubieTransforms(createSolvedCube()),
    );
    expectZeroDriftAndFacelets(idleGraph.cubies, createSolvedCube(), 'T5b direct helpers');
  });

  it('(c) returns null without incrementing rehydrateVersion or firing listeners when idle', () => {
    const controller = new PlaybackController({ speedMultiplier: 1 });
    const listener = vi.fn<PlaybackListener>();
    controller.subscribe(listener);

    const snapBefore = controller.getSnapshot();
    const result = controller.completeActiveAnimation();

    expect(result).toBeNull();
    expect(controller.getSnapshot().rehydrateVersion).toBe(snapBefore.rehydrateVersion);
    expect(Object.is(controller.getSnapshot(), snapBefore)).toBe(true);
    expect(listener).not.toHaveBeenCalled();
  });
});

describe('T6: Multi-move single frame at 10x and synchronous subscriber scrubTo() during advance()', () => {
  it('(a) rehydrates cleanly when a single 100ms frame at 10x completes >1 moves with a queued follow-up and calls invalidate()', () => {
    const controller = new PlaybackController({ speedMultiplier: 10 });
    const { root, pivot, cubies } = createHeadlessCubeGraph();
    const syncState = createPivotSyncState(-1);
    const invalidate = vi.fn<() => void>();

    // 5 quarter turns at 10x (30ms each = 150ms total).
    const sequence: readonly Move[] = ['R', 'U', 'F', 'L', 'D'];
    controller.enqueueMoves(sequence);

    // Single 100ms frame completes R, U, F (90ms) and advances L by 10ms with D queued.
    stepPivotSyncFrame({
      controller,
      rootGroup: root,
      pivotGroup: pivot,
      cubieNodes: cubies,
      syncState,
      deltaSeconds: 0.1,
      invalidate,
    });

    const midSnap = controller.getSnapshot();
    const activeL = expectIsDefined(midSnap.activeAnimation, 'L active after 100ms at 10x');
    expect(activeL.move).toBe('L');
    expect(activeL.elapsedMs).toBeCloseTo(10, 8);
    expect(invalidate).toHaveBeenCalledTimes(1);
    expect(syncState.attachedAnimId).toBe(activeL.id);
    expect(pivot.children).toHaveLength(9);

    // Non-L cubies on root must sit at exact integer coordinates.
    for (const child of root.children) {
      if (child === pivot) {
        continue;
      }
      expectExactIntegerCubieCoords(child, `T6a root child ${child.name}`);
    }

    // Next 100ms frame finishes L (20ms) and D (30ms).
    stepPivotSyncFrame({
      controller,
      rootGroup: root,
      pivotGroup: pivot,
      cubieNodes: cubies,
      syncState,
      deltaSeconds: 0.1,
      invalidate,
    });

    expect(controller.getSnapshot().activeAnimation).toBeNull();
    expect(pivot.children).toHaveLength(0);
    expectZeroDriftAndFacelets(
      cubies,
      applyMoves(createSolvedCube(), sequence),
      'T6a 10x multi-move single frame',
    );
  });

  it('(b) handles a subscriber synchronously calling scrubTo() inside advance() completion notification with 0 drift', () => {
    const controller = new PlaybackController({ speedMultiplier: 1 });
    const scramble: readonly Move[] = ['R', 'U', 'F2', "L'"];
    const solution = invertMoves(scramble);
    controller.applyScramble(scramble);
    controller.loadSolution(
      {
        mode: 'optimal',
        moves: solution,
        moveCount: solution.length,
        solveTimeMs: 5,
        isProvablyOptimal: true,
      },
      { autoPlay: true },
    );

    const { root, pivot, cubies } = createHeadlessCubeGraph();
    const syncState = createPivotSyncState(-1);
    const invalidate = vi.fn<() => void>();

    // Advance halfway into move 0 ('L') (2 * 75ms = 150ms).
    for (let i = 0; i < 2; i += 1) {
      stepPivotSyncFrame({
        controller,
        rootGroup: root,
        pivotGroup: pivot,
        cubieNodes: cubies,
        syncState,
        deltaSeconds: 0.075,
        invalidate,
      });
    }
    expect(pivot.children).toHaveLength(9);

    // Subscriber synchronously scrubs to cursorIndex=3 as soon as move 0 commits.
    let scrubbed = false;
    const unsubscribe = controller.subscribe((snap) => {
      if (!scrubbed && snap.cursorIndex === 1) {
        scrubbed = true;
        controller.scrubTo(3);
      }
    });

    // Complete move 0 (remaining 150ms in two 75ms frames) -> triggers listener -> synchronous scrubTo(3).
    for (let i = 0; i < 2; i += 1) {
      stepPivotSyncFrame({
        controller,
        rootGroup: root,
        pivotGroup: pivot,
        cubieNodes: cubies,
        syncState,
        deltaSeconds: 0.075,
        invalidate,
      });
    }
    unsubscribe();

    expect(scrubbed).toBe(true);
    const afterScrub = controller.getSnapshot();
    expect(afterScrub.cursorIndex).toBe(3);
    expect(afterScrub.activeAnimation).toBeNull();
    expect(syncState.appliedRehydrateVersion).toBe(afterScrub.rehydrateVersion);
    expect(syncState.attachedAnimId).toBeNull();
    expect(pivot.children).toHaveLength(0);
    expectZeroDriftAndFacelets(
      cubies,
      afterScrub.cubeState,
      'T6b synchronous subscriber scrubTo(3)',
    );

    // Also verify post-advance rehydrate when subscriber starts a new animated move synchronously.
    const controller2 = new PlaybackController({ speedMultiplier: 1 });
    const graph2 = createHeadlessCubeGraph();
    const sync2 = createPivotSyncState(-1);
    const inv2 = vi.fn<() => void>();

    controller2.enqueueMove('R');
    for (let i = 0; i < 2; i += 1) {
      stepPivotSyncFrame({
        controller: controller2,
        rootGroup: graph2.root,
        pivotGroup: graph2.pivot,
        cubieNodes: graph2.cubies,
        syncState: sync2,
        deltaSeconds: 0.075,
        invalidate: inv2,
      });
    }

    let triggeredAnimatedScramble = false;
    const unsub2 = controller2.subscribe((snap) => {
      if (!triggeredAnimatedScramble && snap.activeAnimation === null) {
        triggeredAnimatedScramble = true;
        controller2.applyScramble(['D'], { animate: true, fromSolved: true });
      }
    });

    // Advance 75ms (225ms total), then clear invalidate and advance final 75ms to complete R.
    stepPivotSyncFrame({
      controller: controller2,
      rootGroup: graph2.root,
      pivotGroup: graph2.pivot,
      cubieNodes: graph2.cubies,
      syncState: sync2,
      deltaSeconds: 0.075,
      invalidate: inv2,
    });
    inv2.mockClear();
    stepPivotSyncFrame({
      controller: controller2,
      rootGroup: graph2.root,
      pivotGroup: graph2.pivot,
      cubieNodes: graph2.cubies,
      syncState: sync2,
      deltaSeconds: 0.075,
      invalidate: inv2,
    });
    unsub2();

    expect(triggeredAnimatedScramble).toBe(true);
    expect(controller2.getSnapshot().activeAnimation?.move).toBe('D');
    expect(sync2.appliedRehydrateVersion).toBe(controller2.getSnapshot().rehydrateVersion);
    expect(inv2).toHaveBeenCalledTimes(1);

    // Complete D and confirm 0 drift.
    for (let tick = 0; tick < 10; tick += 1) {
      if (controller2.getSnapshot().activeAnimation === null) {
        break;
      }
      stepPivotSyncFrame({
        controller: controller2,
        rootGroup: graph2.root,
        pivotGroup: graph2.pivot,
        cubieNodes: graph2.cubies,
        syncState: sync2,
        deltaSeconds: 0.05,
        invalidate: inv2,
      });
    }
    expect(graph2.pivot.children).toHaveLength(0);
    expectZeroDriftAndFacelets(
      graph2.cubies,
      applyMove(createSolvedCube(), 'D'),
      'T6b synchronous subscriber animated scramble',
    );
  });
});

describe('T7: resetOrbitCamera() flushes OrbitControls damping momentum', () => {
  it('disables damping for flush update, restores enableDamping, zeroes coast velocity across 10 subsequent damped frames, and calls invalidate()', () => {
    const camera = new PerspectiveCamera(36, 1.5, 0.1, 100);
    camera.position.set(-6.5, 2.1, -4.4);
    camera.up.set(0.15, 0.95, -0.2);

    expectTypeOf(camera).toExtend<ResettableCamera>();

    const controls = new DampedOrbitControlsSimulator(camera, {
      enableDamping: true,
      dampingFactor: ORBIT_DAMPING_FACTOR,
      target: [1.25, -0.6, 0.9],
    });
    // Inject active orbit coast velocity, pan velocity, and zoom scale.
    controls.sphericalDelta.theta = 0.65;
    controls.sphericalDelta.phi = -0.35;
    controls.panOffset.set(0.4, -0.25, 0.3);
    controls.scale = 1.12;

    const invalidate = vi.fn<() => void>();

    resetOrbitCamera(
      camera,
      controls,
      DEFAULT_CAMERA_POSITION,
      DEFAULT_CAMERA_TARGET,
      invalidate,
    );

    // First update() must execute with enableDamping === false to flush momentum.
    expect(controls.updateTrace.length).toBeGreaterThanOrEqual(2);
    const firstUpdate = expectIsDefined(controls.updateTrace[0], 'first update trace');
    expect(firstUpdate.enableDamping).toBe(false);

    // enableDamping restored after reset.
    expect(controls.enableDamping).toBe(true);
    expect(invalidate).toHaveBeenCalledTimes(1);

    // Camera pose, up vector, and target match defaults immediately.
    expect(camera.position.x).toBeCloseTo(DEFAULT_CAMERA_POSITION[0], 12);
    expect(camera.position.y).toBeCloseTo(DEFAULT_CAMERA_POSITION[1], 12);
    expect(camera.position.z).toBeCloseTo(DEFAULT_CAMERA_POSITION[2], 12);
    expect(camera.up.x).toBeCloseTo(0, 12);
    expect(camera.up.y).toBeCloseTo(1, 12);
    expect(camera.up.z).toBeCloseTo(0, 12);
    expect(controls.target.x).toBeCloseTo(DEFAULT_CAMERA_TARGET[0], 12);
    expect(controls.target.y).toBeCloseTo(DEFAULT_CAMERA_TARGET[1], 12);
    expect(controls.target.z).toBeCloseTo(DEFAULT_CAMERA_TARGET[2], 12);

    // 10 subsequent damped update() frames must produce ZERO coast drift (< 1e-12).
    const expectedPos = new Vector3(
      DEFAULT_CAMERA_POSITION[0],
      DEFAULT_CAMERA_POSITION[1],
      DEFAULT_CAMERA_POSITION[2],
    );
    const expectedTarget = new Vector3(
      DEFAULT_CAMERA_TARGET[0],
      DEFAULT_CAMERA_TARGET[1],
      DEFAULT_CAMERA_TARGET[2],
    );

    for (let frame = 0; frame < 10; frame += 1) {
      controls.update();
      expect(
        camera.position.distanceTo(expectedPos),
        `frame ${String(frame)} camera coast drift`,
      ).toBeLessThan(DRIFT_EPSILON);
      expect(
        controls.target.distanceTo(expectedTarget),
        `frame ${String(frame)} target coast drift`,
      ).toBeLessThan(DRIFT_EPSILON);
    }
  });

  it('restores enableDamping inside finally even if controls.update() throws, preserves enableDamping=false, and handles null controls/camera fallbacks', () => {
    // 1. Fault injection: controls.update() throws on first flush call.
    const faultCamera = new PerspectiveCamera(36, 1.5, 0.1, 100);
    const faultControls = new DampedOrbitControlsSimulator(faultCamera, {
      enableDamping: true,
    });
    faultControls.throwOnNextUpdate = true;

    expect(() => {
      resetOrbitCamera(
        faultCamera,
        faultControls,
        DEFAULT_CAMERA_POSITION,
        DEFAULT_CAMERA_TARGET,
      );
    }).toThrow('Simulated OrbitControls.update failure');

    expect(faultControls.enableDamping).toBe(true);

    // 2. Respects enableDamping=false when originally disabled.
    const undampedCamera = new PerspectiveCamera(36, 1.5, 0.1, 100);
    const undampedControls = new DampedOrbitControlsSimulator(undampedCamera, {
      enableDamping: false,
    });
    resetOrbitCamera(
      undampedCamera,
      undampedControls,
      DEFAULT_CAMERA_POSITION,
      DEFAULT_CAMERA_TARGET,
    );
    expect(undampedControls.enableDamping).toBe(false);

    // 3. controls === null fallback still resets camera and calls invalidate().
    const fallbackCamera = new PerspectiveCamera(36, 1.5, 0.1, 100);
    fallbackCamera.position.set(-2, -3, -4);
    fallbackCamera.up.set(1, 0, 0);
    const lookAtSpy = vi.spyOn(fallbackCamera, 'lookAt');
    const invalidate = vi.fn<() => void>();

    resetOrbitCamera(
      fallbackCamera,
      null,
      DEFAULT_CAMERA_POSITION,
      DEFAULT_CAMERA_TARGET,
      invalidate,
    );

    expect(fallbackCamera.position.x).toBeCloseTo(DEFAULT_CAMERA_POSITION[0], 12);
    expect(fallbackCamera.position.y).toBeCloseTo(DEFAULT_CAMERA_POSITION[1], 12);
    expect(fallbackCamera.position.z).toBeCloseTo(DEFAULT_CAMERA_POSITION[2], 12);
    expect(fallbackCamera.up.x).toBeCloseTo(0, 12);
    expect(fallbackCamera.up.y).toBeCloseTo(1, 12);
    expect(fallbackCamera.up.z).toBeCloseTo(0, 12);
    expect(lookAtSpy).toHaveBeenCalledWith(
      DEFAULT_CAMERA_TARGET[0],
      DEFAULT_CAMERA_TARGET[1],
      DEFAULT_CAMERA_TARGET[2],
    );
    expect(invalidate).toHaveBeenCalledTimes(1);

    // 4. Both camera and controls null does not throw and still calls invalidate().
    const invalidateNull = vi.fn<() => void>();
    resetOrbitCamera(
      null,
      null,
      DEFAULT_CAMERA_POSITION,
      DEFAULT_CAMERA_TARGET,
      invalidateNull,
    );
    expect(invalidateNull).toHaveBeenCalledTimes(1);
  });
});

describe('T8: StudioEnvironment PMREM <Environment frames={1}> re-bake key on context restore', () => {
  it('runs in pure Node and produces strictly distinct bake keys across themes and contextRestoreCount', () => {
    expect(typeof document).toBe('undefined');
    expect(typeof WebGLRenderingContext).toBe('undefined');

    const darkDefault = getEnvironmentBakeKey('dark');
    const dark0 = getEnvironmentBakeKey('dark', 0);
    const dark1 = getEnvironmentBakeKey('dark', 1);
    const dark2 = getEnvironmentBakeKey('dark', 2);
    const lightDefault = getEnvironmentBakeKey('light');
    const light0 = getEnvironmentBakeKey('light', 0);
    const light1 = getEnvironmentBakeKey('light', 1);
    const light2 = getEnvironmentBakeKey('light', 2);

    expect(darkDefault).toBe(dark0);
    expect(lightDefault).toBe(light0);

    const distinctKeys = [dark0, dark1, dark2, light0, light1, light2];
    for (const key of distinctKeys) {
      expect(typeof key).toBe('string');
      expect(key.length).toBeGreaterThan(0);
    }
    expect(new Set(distinctKeys).size).toBe(6);
  });

  it('passes frames={1} and distinct React keys to <Environment> across context restores and theme switches', () => {
    expect(Reflect.get(StudioEnvironment, '$$typeof')).toBe(REACT_MEMO_SYMBOL);
    expect(typeof StudioEnvironment.type).toBe('function');

    const renderInner = StudioEnvironment.type;
    const treeDark0 = renderInner({ theme: 'dark', contextRestoreCount: 0 });
    const treeDark1 = renderInner({ theme: 'dark', contextRestoreCount: 1 });
    const treeDark2 = renderInner({ theme: 'dark', contextRestoreCount: 2 });
    const treeLight1 = renderInner({ theme: 'light', contextRestoreCount: 1 });

    const envDark0 = expectIsDefined(
      findElementByType(treeDark0, Environment),
      '<Environment> (dark, 0)',
    );
    const envDark1 = expectIsDefined(
      findElementByType(treeDark1, Environment),
      '<Environment> (dark, 1)',
    );
    const envDark2 = expectIsDefined(
      findElementByType(treeDark2, Environment),
      '<Environment> (dark, 2)',
    );
    const envLight1 = expectIsDefined(
      findElementByType(treeLight1, Environment),
      '<Environment> (light, 1)',
    );

    expect(envDark0.props['frames']).toBe(1);
    expect(envDark1.props['frames']).toBe(1);
    expect(envDark2.props['frames']).toBe(1);
    expect(envLight1.props['frames']).toBe(1);

    expect(envDark0.key).toBe(getEnvironmentBakeKey('dark', 0));
    expect(envDark1.key).toBe(getEnvironmentBakeKey('dark', 1));
    expect(envDark2.key).toBe(getEnvironmentBakeKey('dark', 2));
    expect(envLight1.key).toBe(getEnvironmentBakeKey('light', 1));

    const renderedKeys = [envDark0.key, envDark1.key, envDark2.key, envLight1.key];
    expect(new Set(renderedKeys).size).toBe(4);
  });
});

describe('T9: applyResponsiveCameraFraming(), clearCameraViewOffset(), and classifyViewportAspect()', () => {
  it('scales camera along its current orbit direction when preserveManualZoom is false and updates viewOffset + maxDistance', () => {
    const width = 390;
    const height = 844;
    const insets = { top: 60, bottom: 208, left: 0, right: 0 };
    const framing = computeResponsiveCameraFraming(width, height, insets);

    const camera = new PerspectiveCamera(DEFAULT_CAMERA_FOV, width / height, 0.1, 100);
    // Position along an arbitrary rotated orbit direction (not DEFAULT_CAMERA_POSITION).
    camera.position.set(-3, 5, 4);
    const originalDir = camera.position.clone().normalize();
    const controls = new DampedOrbitControlsSimulator(camera, {
      enableDamping: true,
      target: [0, 0, 0],
    });

    const appliedDistance = applyResponsiveCameraFraming(
      camera,
      controls,
      width,
      height,
      framing,
      false,
    );

    expect(appliedDistance).toBeCloseTo(framing.distance, 10);
    expect(camera.position.length()).toBeCloseTo(framing.distance, 10);
    expect(camera.position.clone().normalize().distanceTo(originalDir)).toBeLessThan(DRIFT_EPSILON);
    expect(controls.maxDistance).toBe(framing.maxDistance);
    expect(camera.view).not.toBeNull();
    expect(camera.view?.enabled).toBe(true);
    expect(camera.view?.offsetX).toBe(framing.viewOffsetX);
    expect(camera.view?.offsetY).toBe(framing.viewOffsetY);
    expect(controls.updateTrace.length).toBe(1);
  });

  it('preserves user manual zoom distance when preserveManualZoom is true while updating viewOffset and maxDistance', () => {
    const width = 844;
    const height = 390;
    const pausedFraming = computeResponsiveCameraFraming(width, height, {
      top: 56,
      bottom: 136,
      left: 0,
      right: 0,
    });
    const focusFraming = computeResponsiveCameraFraming(width, height, {
      top: 0,
      bottom: 66,
      left: 0,
      right: 0,
    });

    const camera = new PerspectiveCamera(DEFAULT_CAMERA_FOV, width / height, 0.1, 100);
    camera.position.set(10, 8, 9);
    const manualPosition = camera.position.clone();
    const manualDistance = manualPosition.length();
    const controls = new DampedOrbitControlsSimulator(camera, {
      enableDamping: true,
      target: [0, 0, 0],
    });
    controls.maxDistance = pausedFraming.maxDistance;

    const returnedDistance = applyResponsiveCameraFraming(
      camera,
      controls,
      width,
      height,
      focusFraming,
      true,
    );

    // Camera position untouched; zoom preserved.
    expect(camera.position.distanceTo(manualPosition)).toBe(0);
    expect(returnedDistance).toBeCloseTo(manualDistance, 12);
    // View offset and maxDistance still updated.
    expect(controls.maxDistance).toBe(focusFraming.maxDistance);
    expect(camera.view?.enabled).toBe(true);
    expect(camera.view?.offsetX).toBe(focusFraming.viewOffsetX);
    expect(camera.view?.offsetY).toBe(focusFraming.viewOffsetY);
    expect(controls.updateTrace).toHaveLength(0);
  });

  it('falls back to framing.position when camera coincides with target and clears viewOffset when offsets are zero', () => {
    const width = 1440;
    const height = 900;
    const framing = computeResponsiveCameraFraming(width, height, ZERO_STAGE_INSETS);
    const camera = new PerspectiveCamera(DEFAULT_CAMERA_FOV, width / height, 0.1, 100);
    camera.setViewOffset(width, height, 120, 40, width, height);
    camera.position.set(0, 0, 0);
    const controls = new DampedOrbitControlsSimulator(camera, {
      enableDamping: true,
      target: [0, 0, 0],
    });

    const applied = applyResponsiveCameraFraming(
      camera,
      controls,
      width,
      height,
      framing,
      false,
    );

    expect(applied).toBeCloseTo(framing.distance, 10);
    expect(camera.position.x).toBeCloseTo(framing.position[0], 10);
    expect(camera.position.y).toBeCloseTo(framing.position[1], 10);
    expect(camera.position.z).toBeCloseTo(framing.position[2], 10);
    expect(camera.view === null || !camera.view.enabled).toBe(true);
  });

  it('clears camera.view via clearCameraViewOffset() and safely guards null / non-perspective cameras', () => {
    const camera = new PerspectiveCamera(DEFAULT_CAMERA_FOV, 1.6, 0.1, 100);
    camera.setViewOffset(1440, 900, 184, 66, 1440, 900);
    camera.updateProjectionMatrix();
    expect(camera.view?.enabled).toBe(true);

    clearCameraViewOffset(camera);
    expect(camera.view === null || !camera.view.enabled).toBe(true);

    expect(() => {
      clearCameraViewOffset(null);
      clearCameraViewOffset(new Camera());
    }).not.toThrow();

    const fallbackFraming = computeResponsiveCameraFraming(1440, 900, ZERO_STAGE_INSETS);
    expect(
      applyResponsiveCameraFraming(null, null, 1440, 900, fallbackFraming, false),
    ).toBe(fallbackFraming.distance);
    expect(
      applyResponsiveCameraFraming(new Camera(), null, 1440, 900, fallbackFraming, false),
    ).toBe(fallbackFraming.distance);
  });

  it('resets OrbitControls cleanly to responsive mobile framing position', () => {
    const mobileFraming = computeResponsiveCameraFraming(390, 844, {
      top: 60,
      bottom: 208,
      left: 0,
      right: 0,
    });
    const camera = new PerspectiveCamera(DEFAULT_CAMERA_FOV, 390 / 844, 0.1, 100);
    camera.position.set(1, 2, 3);
    const controls = new DampedOrbitControlsSimulator(camera, {
      enableDamping: true,
      target: [0.5, -0.5, 0.25],
    });
    controls.maxDistance = mobileFraming.maxDistance;
    const invalidate = vi.fn<() => void>();

    resetOrbitCamera(
      camera,
      controls,
      mobileFraming.position,
      DEFAULT_CAMERA_TARGET,
      invalidate,
    );

    expect(camera.position.x).toBeCloseTo(mobileFraming.position[0], 12);
    expect(camera.position.y).toBeCloseTo(mobileFraming.position[1], 12);
    expect(camera.position.z).toBeCloseTo(mobileFraming.position[2], 12);
    expect(camera.position.length()).toBeCloseTo(mobileFraming.distance, 12);
    expect(invalidate).toHaveBeenCalledTimes(1);
  });

  it('classifies portrait, landscape, and short-landscape aspect ratios accurately', () => {
    expect(classifyViewportAspect(390, 844)).toBe('portrait');
    expect(classifyViewportAspect(1440, 900)).toBe('landscape');
    expect(classifyViewportAspect(844, 390)).toBe('short-landscape');
    expect(classifyViewportAspect(800, 500)).toBe('short-landscape');
    expect(classifyViewportAspect(800, 501)).toBe('landscape');
  });

  it('tracks manual zoom via ResponsiveZoomState pure helpers without false positives during damping, framing, or resets', () => {
    expect(MANUAL_ZOOM_EPSILON).toBe(0.25);

    const state = createResponsiveZoomState(12.5);
    expectTypeOf(state).toEqualTypeOf<ResponsiveZoomState>();
    expect(state).toEqual({
      userHasZoomed: false,
      lastAppliedDistance: 12.5,
      lastAspectClass: null,
      isApplyingFraming: false,
    });

    // 1. Initial aspect assignment and damped orbit drift (< 0.25) keep userHasZoomed === false.
    syncZoomTrackerAspectClass(state, 'portrait');
    expect(state.lastAspectClass).toBe('portrait');
    recordControlsDistanceChange(state, 12.5);
    recordControlsDistanceChange(state, 12.74);
    recordControlsDistanceChange(state, 12.26);
    recordControlsDistanceChange(state, 12.75);
    expect(state.userHasZoomed).toBe(false);

    // 2. Programmatic framing 'change' events (> 0.25 while isApplyingFraming === true) do NOT mark zoomed.
    state.isApplyingFraming = true;
    recordControlsDistanceChange(state, 19.03);
    recordControlsDistanceChange(state, 6.2);
    expect(state.userHasZoomed).toBe(false);
    state.isApplyingFraming = false;

    // 3. Manual dolly (> 0.25 when !isApplyingFraming) sets userHasZoomed === true.
    recordControlsDistanceChange(state, 12.76);
    expect(state.userHasZoomed).toBe(true);

    // 4. Same aspect class preserves userHasZoomed.
    syncZoomTrackerAspectClass(state, 'portrait');
    expect(state.userHasZoomed).toBe(true);

    // 5. Aspect-class transition (portrait -> short-landscape) clears userHasZoomed.
    syncZoomTrackerAspectClass(state, 'short-landscape');
    expect(state.lastAspectClass).toBe('short-landscape');
    expect(state.userHasZoomed).toBe(false);

    // Manual zoom in again, then verify short-landscape -> landscape clears it.
    recordControlsDistanceChange(state, 8.0);
    expect(state.userHasZoomed).toBe(true);
    syncZoomTrackerAspectClass(state, 'landscape');
    expect(state.lastAspectClass).toBe('landscape');
    expect(state.userHasZoomed).toBe(false);

    // Manual zoom in again, then verify landscape -> portrait clears it.
    recordControlsDistanceChange(state, 16.0);
    expect(state.userHasZoomed).toBe(true);
    syncZoomTrackerAspectClass(state, 'portrait');
    expect(state.lastAspectClass).toBe('portrait');
    expect(state.userHasZoomed).toBe(false);

    // 6. resetResponsiveZoomState() clears userHasZoomed, updates target distance, and guards 'change' events during reset.
    recordControlsDistanceChange(state, 9.0);
    expect(state.userHasZoomed).toBe(true);
    resetResponsiveZoomState(state, 19.03);
    state.isApplyingFraming = true;
    recordControlsDistanceChange(state, 9.0);
    state.isApplyingFraming = false;
    expect(state.userHasZoomed).toBe(false);
    expect(state.lastAppliedDistance).toBe(19.03);
  });
});

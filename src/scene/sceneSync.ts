import type { Camera, Group } from 'three';
import { projectCubieTransforms } from '../core';
import type { CubieTransform, Vec3Tuple } from '../core';
import type { ActiveAnimation, PlaybackController } from '../playback';
import { ALL_CUBIE_HOME_POSITIONS } from './materials';
import type { StudioTheme } from './materials';
import {
  finalizeCubieObjectSnap,
  getMoveRotationSpec,
  selectSliceCubieIndicesInto,
  setPivotRotationAngle,
} from './pivotMath';
import type { MoveRotationSpec } from './pivotMath';
import {
  DEFAULT_CAMERA_TARGET,
  type ResponsiveCameraFraming,
  type ViewportAspectClass,
} from './viewportConfig';

const DEFAULT_MAX_FRAME_DELTA_MS = 100;
const MIN_CAMERA_DIRECTION_LENGTH = 1e-6;
export const MANUAL_ZOOM_EPSILON = 0.25;

export interface ResponsiveZoomState {
  userHasZoomed: boolean;
  lastAppliedDistance: number;
  lastAspectClass: ViewportAspectClass | null;
  isApplyingFraming: boolean;
}

export function createResponsiveZoomState(
  initialDistance: number,
): ResponsiveZoomState {
  return {
    userHasZoomed: false,
    lastAppliedDistance: initialDistance,
    lastAspectClass: null,
    isApplyingFraming: false,
  };
}

export function syncZoomTrackerAspectClass(
  state: ResponsiveZoomState,
  aspectClass: ViewportAspectClass,
): void {
  if (state.lastAspectClass !== null && state.lastAspectClass !== aspectClass) {
    state.userHasZoomed = false;
  }
  state.lastAspectClass = aspectClass;
}

export function recordControlsDistanceChange(
  state: ResponsiveZoomState,
  currentDistance: number,
  epsilon = MANUAL_ZOOM_EPSILON,
): void {
  if (state.isApplyingFraming) {
    return;
  }
  if (Math.abs(currentDistance - state.lastAppliedDistance) > epsilon) {
    state.userHasZoomed = true;
  }
}

export function resetResponsiveZoomState(
  state: ResponsiveZoomState,
  targetDistance: number,
): void {
  state.userHasZoomed = false;
  state.lastAppliedDistance = targetDistance;
}

interface MutablePosition {
  x: number;
  y: number;
  z: number;
}

// Pre-allocated module-level scratch buffers for zero-allocation useFrame ticks.
const SCRATCH_SLICE_INDICES: number[] = new Array<number>(9).fill(0);
const SCRATCH_POSITIONS: MutablePosition[] = ALL_CUBIE_HOME_POSITIONS.map(([x, y, z]) => ({
  x,
  y,
  z,
}));

export interface PivotSyncState {
  appliedRehydrateVersion: number;
  attachedAnimId: number | null;
  attachedMoveSpec: MoveRotationSpec | null;
}

export interface StepPivotSyncFrameParams {
  readonly controller: PlaybackController;
  readonly rootGroup: Group;
  readonly pivotGroup: Group;
  readonly cubieNodes: readonly (Group | null)[];
  readonly syncState: PivotSyncState;
  readonly deltaSeconds: number;
  readonly invalidate: () => void;
  readonly maxFrameDeltaMs?: number;
}

export interface Vector3Settable {
  set(x: number, y: number, z: number): unknown;
}

export interface Vector3ReadableSettable extends Vector3Settable {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface ResettableCamera {
  readonly position: Vector3Settable;
  readonly up: Vector3Settable;
  lookAt(x: number, y: number, z: number): void;
}

export interface FrustumViewOffsetCamera extends ResettableCamera {
  readonly position: Vector3ReadableSettable;
  setViewOffset(
    fullWidth: number,
    fullHeight: number,
    x: number,
    y: number,
    width: number,
    height: number,
  ): void;
  clearViewOffset(): void;
  updateProjectionMatrix(): void;
}

export interface ResettableOrbitControls {
  enableDamping: boolean;
  readonly target: Vector3Settable;
  update(): unknown;
}

export interface FramedOrbitControls extends ResettableOrbitControls {
  maxDistance: number;
  readonly target: Vector3ReadableSettable;
}

export function createPivotSyncState(initialRehydrateVersion = -1): PivotSyncState {
  return {
    appliedRehydrateVersion: initialRehydrateVersion,
    attachedAnimId: null,
    attachedMoveSpec: null,
  };
}

export function detachPivotChildrenToRoot(
  rootGroup: Group,
  pivotGroup: Group,
  snap: boolean,
): void {
  while (pivotGroup.children.length > 0) {
    const child = pivotGroup.children[pivotGroup.children.length - 1];
    if (child === undefined) {
      break;
    }
    rootGroup.attach(child);
    if (snap) {
      finalizeCubieObjectSnap(child);
    }
  }
  pivotGroup.rotation.set(0, 0, 0);
  pivotGroup.updateMatrixWorld(true);
}

export function rehydrateAllCubies(
  rootGroup: Group,
  pivotGroup: Group,
  cubieNodes: readonly (Group | null)[],
  transforms: readonly CubieTransform[],
): void {
  detachPivotChildrenToRoot(rootGroup, pivotGroup, false);

  for (let i = 0; i < transforms.length; i += 1) {
    const node = cubieNodes[i];
    const transform = transforms[i];
    if (node === null || node === undefined || transform === undefined) {
      continue;
    }
    node.position.set(transform.position[0], transform.position[1], transform.position[2]);
    node.quaternion.set(
      transform.quaternion[0],
      transform.quaternion[1],
      transform.quaternion[2],
      transform.quaternion[3],
    );
  }

  rootGroup.updateMatrixWorld(true);
}

export function attachSliceToPivot(
  rootGroup: Group,
  pivotGroup: Group,
  cubieNodes: readonly (Group | null)[],
  spec: MoveRotationSpec,
): void {
  if (pivotGroup.children.length > 0) {
    detachPivotChildrenToRoot(rootGroup, pivotGroup, false);
  } else {
    pivotGroup.rotation.set(0, 0, 0);
  }
  pivotGroup.updateMatrixWorld(true);
  rootGroup.updateMatrixWorld(true);

  for (let i = 0; i < SCRATCH_POSITIONS.length; i += 1) {
    const scratch = SCRATCH_POSITIONS[i];
    const node = cubieNodes[i];
    if (scratch === undefined || node === null || node === undefined) {
      continue;
    }
    scratch.x = node.position.x;
    scratch.y = node.position.y;
    scratch.z = node.position.z;
  }

  const count = selectSliceCubieIndicesInto(
    spec.face,
    SCRATCH_POSITIONS,
    SCRATCH_SLICE_INDICES,
  );

  for (let i = 0; i < count; i += 1) {
    const cubieIndex = SCRATCH_SLICE_INDICES[i];
    if (cubieIndex === undefined) {
      continue;
    }
    const node = cubieNodes[cubieIndex];
    if (node !== null && node !== undefined) {
      pivotGroup.attach(node);
    }
  }
}

function attachAndApplyAnimation(
  rootGroup: Group,
  pivotGroup: Group,
  cubieNodes: readonly (Group | null)[],
  syncState: PivotSyncState,
  active: ActiveAnimation,
): void {
  let activeSpec = syncState.attachedMoveSpec;
  if (syncState.attachedAnimId !== active.id || activeSpec === null) {
    activeSpec = getMoveRotationSpec(active.move);
    attachSliceToPivot(rootGroup, pivotGroup, cubieNodes, activeSpec);
    syncState.attachedAnimId = active.id;
    syncState.attachedMoveSpec = activeSpec;
  }
  setPivotRotationAngle(
    pivotGroup,
    activeSpec.axis,
    activeSpec.angleRadians * active.easedProgress,
  );
  pivotGroup.updateMatrixWorld(true);
}

export function stepPivotSyncFrame(params: StepPivotSyncFrameParams): void {
  const {
    controller,
    rootGroup,
    pivotGroup,
    cubieNodes,
    syncState,
    deltaSeconds,
    invalidate,
    maxFrameDeltaMs = DEFAULT_MAX_FRAME_DELTA_MS,
  } = params;

  const snapshot = controller.getSnapshot();

  if (snapshot.rehydrateVersion !== syncState.appliedRehydrateVersion) {
    rehydrateAllCubies(
      rootGroup,
      pivotGroup,
      cubieNodes,
      projectCubieTransforms(snapshot.cubeState),
    );
    syncState.appliedRehydrateVersion = snapshot.rehydrateVersion;
    syncState.attachedAnimId = null;
    syncState.attachedMoveSpec = null;
  }

  const prevActive = snapshot.activeAnimation;
  if (
    syncState.attachedAnimId !== null &&
    (prevActive === null || syncState.attachedAnimId !== prevActive.id)
  ) {
    rehydrateAllCubies(
      rootGroup,
      pivotGroup,
      cubieNodes,
      projectCubieTransforms(snapshot.cubeState),
    );
    syncState.attachedAnimId = null;
    syncState.attachedMoveSpec = null;
  }

  if (prevActive === null) {
    return;
  }

  const deltaMs = Math.min(Math.max(0, deltaSeconds * 1000), maxFrameDeltaMs);
  const completed = controller.advance(deltaMs);
  const next = controller.getSnapshot();

  if (next.rehydrateVersion !== syncState.appliedRehydrateVersion) {
    rehydrateAllCubies(
      rootGroup,
      pivotGroup,
      cubieNodes,
      projectCubieTransforms(next.cubeState),
    );
    syncState.appliedRehydrateVersion = next.rehydrateVersion;
    syncState.attachedAnimId = null;
    syncState.attachedMoveSpec = null;
    if (next.activeAnimation !== null) {
      attachAndApplyAnimation(
        rootGroup,
        pivotGroup,
        cubieNodes,
        syncState,
        next.activeAnimation,
      );
      invalidate();
    }
    return;
  }

  if (completed.length === 0 && next.activeAnimation !== null) {
    attachAndApplyAnimation(
      rootGroup,
      pivotGroup,
      cubieNodes,
      syncState,
      next.activeAnimation,
    );
    invalidate();
    return;
  }

  if (completed.length === 1) {
    const prevSpec = syncState.attachedMoveSpec;
    if (syncState.attachedAnimId === prevActive.id && prevSpec !== null) {
      setPivotRotationAngle(pivotGroup, prevSpec.axis, prevSpec.angleRadians);
      pivotGroup.updateMatrixWorld(true);
      detachPivotChildrenToRoot(rootGroup, pivotGroup, true);
      rootGroup.updateMatrixWorld(true);
    } else {
      rehydrateAllCubies(
        rootGroup,
        pivotGroup,
        cubieNodes,
        projectCubieTransforms(next.cubeState),
      );
    }
    syncState.attachedAnimId = null;
    syncState.attachedMoveSpec = null;

    if (next.activeAnimation !== null) {
      attachAndApplyAnimation(
        rootGroup,
        pivotGroup,
        cubieNodes,
        syncState,
        next.activeAnimation,
      );
      invalidate();
    }
    return;
  }

  // Multiple moves completed in a single frame (or 0 with idle next): rehydrate from Core state.
  rehydrateAllCubies(
    rootGroup,
    pivotGroup,
    cubieNodes,
    projectCubieTransforms(next.cubeState),
  );
  syncState.attachedAnimId = null;
  syncState.attachedMoveSpec = null;

  if (next.activeAnimation !== null) {
    attachAndApplyAnimation(
      rootGroup,
      pivotGroup,
      cubieNodes,
      syncState,
      next.activeAnimation,
    );
    invalidate();
  }
}

function isViewOffsetCamera(
  camera: Camera | FrustumViewOffsetCamera,
): camera is FrustumViewOffsetCamera {
  return (
    'setViewOffset' in camera &&
    typeof camera.setViewOffset === 'function' &&
    'clearViewOffset' in camera &&
    typeof camera.clearViewOffset === 'function' &&
    'updateProjectionMatrix' in camera &&
    typeof camera.updateProjectionMatrix === 'function'
  );
}

export function clearCameraViewOffset(
  camera: Camera | FrustumViewOffsetCamera | null,
): void {
  if (camera === null || !isViewOffsetCamera(camera)) {
    return;
  }
  camera.clearViewOffset();
  camera.updateProjectionMatrix();
}

export function applyResponsiveCameraFraming(
  camera: Camera | FrustumViewOffsetCamera | null,
  controls: FramedOrbitControls | null,
  width: number,
  height: number,
  framing: ResponsiveCameraFraming,
  preserveManualZoom: boolean,
): number {
  const safeWidth = Math.max(1, width);
  const safeHeight = Math.max(1, height);

  if (controls !== null) {
    controls.maxDistance = framing.maxDistance;
  }

  if (camera === null || !isViewOffsetCamera(camera)) {
    return framing.distance;
  }

  if (framing.viewOffsetX !== 0 || framing.viewOffsetY !== 0) {
    camera.setViewOffset(
      safeWidth,
      safeHeight,
      framing.viewOffsetX,
      framing.viewOffsetY,
      safeWidth,
      safeHeight,
    );
  } else {
    camera.clearViewOffset();
  }
  camera.updateProjectionMatrix();

  const targetX = controls !== null ? controls.target.x : DEFAULT_CAMERA_TARGET[0];
  const targetY = controls !== null ? controls.target.y : DEFAULT_CAMERA_TARGET[1];
  const targetZ = controls !== null ? controls.target.z : DEFAULT_CAMERA_TARGET[2];

  const dx = camera.position.x - targetX;
  const dy = camera.position.y - targetY;
  const dz = camera.position.z - targetZ;
  const currentDistance = Math.hypot(dx, dy, dz);

  if (!preserveManualZoom) {
    if (currentDistance > MIN_CAMERA_DIRECTION_LENGTH) {
      const scale = framing.distance / currentDistance;
      camera.position.set(
        targetX + dx * scale,
        targetY + dy * scale,
        targetZ + dz * scale,
      );
    } else {
      camera.position.set(framing.position[0], framing.position[1], framing.position[2]);
    }
    controls?.update();
  }

  return Math.hypot(
    camera.position.x - targetX,
    camera.position.y - targetY,
    camera.position.z - targetZ,
  );
}

export function resetOrbitCamera(
  camera: ResettableCamera | null,
  controls: ResettableOrbitControls | null,
  position: Vec3Tuple,
  target: Vec3Tuple,
  invalidate?: (() => void) | null,
): void {
  if (controls !== null) {
    const previousDamping = controls.enableDamping;
    try {
      controls.enableDamping = false;
      controls.update();
      if (camera !== null) {
        camera.position.set(position[0], position[1], position[2]);
        camera.up.set(0, 1, 0);
      }
      controls.target.set(target[0], target[1], target[2]);
      controls.update();
    } finally {
      controls.enableDamping = previousDamping;
    }
    if (camera !== null) {
      camera.lookAt(target[0], target[1], target[2]);
    }
    controls.update();
  } else if (camera !== null) {
    camera.position.set(position[0], position[1], position[2]);
    camera.up.set(0, 1, 0);
    camera.lookAt(target[0], target[1], target[2]);
  }

  invalidate?.();
}

export function getEnvironmentBakeKey(
  theme: StudioTheme,
  contextRestoreCount = 0,
): string {
  return `${theme}-${String(contextRestoreCount)}`;
}

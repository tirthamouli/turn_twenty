import type { Group } from 'three';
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

const DEFAULT_MAX_FRAME_DELTA_MS = 100;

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

export interface ResettableCamera {
  readonly position: Vector3Settable;
  readonly up: Vector3Settable;
  lookAt(x: number, y: number, z: number): void;
}

export interface ResettableOrbitControls {
  enableDamping: boolean;
  readonly target: Vector3Settable;
  update(): unknown;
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

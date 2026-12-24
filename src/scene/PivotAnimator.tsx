import { memo, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import type { Group } from 'three';
import { cubieIdFromHomePosition, projectCubieTransforms } from '../core';
import type { PlaybackController } from '../playback';
import { CubieMesh } from './CubieMesh';
import { ALL_CUBIE_HOME_POSITIONS } from './materials';
import type { CubieResourceBundle } from './materials';
import {
  createPivotSyncState,
  detachPivotChildrenToRoot,
  rehydrateAllCubies,
  stepPivotSyncFrame,
  type PivotSyncState,
} from './sceneSync';

export const MAX_FRAME_DELTA_MS = 100;

export interface PivotAnimatorProps {
  readonly controller: PlaybackController;
  readonly resources?: CubieResourceBundle;
  readonly castShadow?: boolean;
  readonly receiveShadow?: boolean;
}

const CUBIE_IDS: readonly string[] = ALL_CUBIE_HOME_POSITIONS.map((homePos) =>
  cubieIdFromHomePosition(homePos),
);

function PivotAnimatorInner({
  controller,
  resources,
  castShadow = true,
  receiveShadow = true,
}: PivotAnimatorProps) {
  const invalidate = useThree((state) => state.invalidate);
  const rootGroupRef = useRef<Group | null>(null);
  const pivotGroupRef = useRef<Group | null>(null);
  const cubieNodesRef = useRef<(Group | null)[]>(
    ALL_CUBIE_HOME_POSITIONS.map(() => null),
  );
  const syncStateRef = useRef<PivotSyncState>(createPivotSyncState(-1));

  const cubieRefCallbacks = useMemo(
    () =>
      ALL_CUBIE_HOME_POSITIONS.map((_, index) => (node: Group | null) => {
        cubieNodesRef.current[index] = node;
      }),
    [],
  );

  useLayoutEffect(() => {
    const rootGroup = rootGroupRef.current;
    const pivotGroup = pivotGroupRef.current;
    const syncState = syncStateRef.current;

    if (rootGroup !== null && pivotGroup !== null) {
      const snapshot = controller.getSnapshot();
      rehydrateAllCubies(
        rootGroup,
        pivotGroup,
        cubieNodesRef.current,
        projectCubieTransforms(snapshot.cubeState),
      );
      syncState.appliedRehydrateVersion = snapshot.rehydrateVersion;
      syncState.attachedAnimId = null;
      syncState.attachedMoveSpec = null;
    }

    const unsubscribe = controller.subscribe(() => {
      invalidate();
    });

    return () => {
      unsubscribe();
      if (rootGroup !== null && pivotGroup !== null) {
        detachPivotChildrenToRoot(rootGroup, pivotGroup, false);
      }
      syncState.appliedRehydrateVersion = -1;
      syncState.attachedAnimId = null;
      syncState.attachedMoveSpec = null;
    };
  }, [controller, invalidate]);

  useFrame((_, delta) => {
    const rootGroup = rootGroupRef.current;
    const pivotGroup = pivotGroupRef.current;
    if (rootGroup === null || pivotGroup === null) {
      return;
    }

    stepPivotSyncFrame({
      controller,
      rootGroup,
      pivotGroup,
      cubieNodes: cubieNodesRef.current,
      syncState: syncStateRef.current,
      deltaSeconds: delta,
      invalidate,
      maxFrameDeltaMs: MAX_FRAME_DELTA_MS,
    });
  });

  return (
    <group ref={rootGroupRef} name="turn20-cube-root">
      <group ref={pivotGroupRef} name="turn20-cube-pivot" />
      {ALL_CUBIE_HOME_POSITIONS.map((homePosition, index) => {
        const cubieId = CUBIE_IDS[index];
        const refCallback = cubieRefCallbacks[index];
        if (cubieId === undefined || refCallback === undefined) {
          return null;
        }
        return (
          <CubieMesh
            key={cubieId}
            ref={refCallback}
            id={cubieId}
            homePosition={homePosition}
            {...(resources !== undefined ? { resources } : {})}
            castShadow={castShadow}
            receiveShadow={receiveShadow}
          />
        );
      })}
    </group>
  );
}

export const PivotAnimator = memo(PivotAnimatorInner);
PivotAnimator.displayName = 'PivotAnimator';

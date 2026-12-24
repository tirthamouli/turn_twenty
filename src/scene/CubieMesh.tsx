import { memo, useMemo, useSyncExternalStore } from 'react';
import type { Ref } from 'react';
import type { Group } from 'three';
import { cubieIdFromHomePosition } from '../core';
import type { QuatTuple, Vec3Tuple } from '../core';
import {
  getCubieResourcesSnapshot,
  getCubieStickers,
  subscribeCubieResources,
} from './materials';
import type { CubieResourceBundle } from './materials';

export interface CubieMeshProps {
  readonly ref?: Ref<Group>;
  readonly id?: string;
  readonly homePosition: Vec3Tuple;
  readonly position?: Vec3Tuple;
  readonly quaternion?: QuatTuple;
  readonly resources?: CubieResourceBundle;
  readonly castShadow?: boolean;
  readonly receiveShadow?: boolean;
}

function noopUnsubscribe(): void {
  return undefined;
}

function noopSubscribe(): () => void {
  return noopUnsubscribe;
}

function getNullSnapshot(): CubieResourceBundle | null {
  return null;
}

function CubieMeshInner({
  ref,
  id,
  homePosition,
  position,
  quaternion,
  resources,
  castShadow = true,
  receiveShadow = true,
}: CubieMeshProps) {
  const [hx, hy, hz] = homePosition;
  const hasExternalResources = resources !== undefined;

  const pooledResources = useSyncExternalStore(
    hasExternalResources ? noopSubscribe : subscribeCubieResources,
    hasExternalResources ? getNullSnapshot : getCubieResourcesSnapshot,
    getNullSnapshot,
  );

  const activeResources = resources ?? pooledResources;
  const cubieId = id ?? cubieIdFromHomePosition([hx, hy, hz]);
  const stickers = useMemo(() => getCubieStickers([hx, hy, hz]), [hx, hy, hz]);

  return (
    <group
      ref={ref}
      name={cubieId}
      {...(position !== undefined ? { position } : {})}
      {...(quaternion !== undefined ? { quaternion } : {})}
    >
      {activeResources !== null ? (
        <>
          <mesh
            name={`${cubieId}-body`}
            geometry={activeResources.bodyGeometry}
            material={activeResources.bodyMaterial}
            castShadow={castShadow}
            receiveShadow={receiveShadow}
            dispose={null}
          />
          {stickers.map((sticker) => (
            <mesh
              key={sticker.face}
              name={`${cubieId}-sticker-${sticker.face}`}
              geometry={activeResources.stickerGeometry}
              material={activeResources.stickerMaterials[sticker.face]}
              position={sticker.position}
              rotation={sticker.rotation}
              castShadow={false}
              receiveShadow={receiveShadow}
              dispose={null}
            />
          ))}
        </>
      ) : null}
    </group>
  );
}

export const CubieMesh = memo(CubieMeshInner);
CubieMesh.displayName = 'CubieMesh';

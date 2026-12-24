import { memo } from 'react';
import { Environment, Lightformer } from '@react-three/drei';
import {
  getStudioThemePreset,
  STUDIO_SHADOW_MODE,
  type StudioShadowMode,
  type StudioTheme,
} from './materials';

import { getEnvironmentBakeKey } from './sceneSync';

export const STUDIO_ENVIRONMENT_SHADOW_MODE: StudioShadowMode = STUDIO_SHADOW_MODE;

export interface StudioEnvironmentProps {
  readonly theme: StudioTheme;
  readonly contextRestoreCount?: number;
  readonly includeCanvasBackground?: boolean;
  readonly showGroundShadow?: boolean;
}

const SHADOW_MAP_SIZE: [number, number] = [1024, 1024];
const GROUND_PLANE_POSITION: [number, number, number] = [0, -2.65, 0];
const GROUND_PLANE_ROTATION: [number, number, number] = [-Math.PI / 2, 0, 0];
const GROUND_PLANE_ARGS: [number, number] = [18, 18];

function StudioEnvironmentInner({
  theme,
  contextRestoreCount = 0,
  includeCanvasBackground = false,
  showGroundShadow = true,
}: StudioEnvironmentProps) {
  const preset = getStudioThemePreset(theme);
  const isDark = theme === 'dark';

  return (
    <>
      {includeCanvasBackground ? (
        <color attach="background" args={[preset.backdropOuter]} />
      ) : null}

      <ambientLight color={preset.ambientColor} intensity={preset.ambientIntensity} />
      <hemisphereLight
        args={[
          preset.hemisphereSkyColor,
          preset.hemisphereGroundColor,
          preset.hemisphereIntensity,
        ]}
      />

      <directionalLight
        position={preset.keyLight.position}
        intensity={preset.keyLight.intensity}
        color={preset.keyLight.color}
        castShadow
        shadow-mapSize={SHADOW_MAP_SIZE}
        shadow-bias={-0.0005}
        shadow-normalBias={0.02}
        shadow-radius={4}
        shadow-camera-left={-3.5}
        shadow-camera-right={3.5}
        shadow-camera-top={3.5}
        shadow-camera-bottom={-3.5}
        shadow-camera-near={1}
        shadow-camera-far={18}
      />

      <directionalLight
        position={preset.rimLight.position}
        intensity={preset.rimLight.intensity}
        color={preset.rimLight.color}
      />

      <directionalLight
        position={preset.fillLight.position}
        intensity={preset.fillLight.intensity}
        color={preset.fillLight.color}
      />

      <Environment
        key={getEnvironmentBakeKey(theme, contextRestoreCount)}
        resolution={256}
        frames={1}
        environmentIntensity={preset.environmentIntensity}
      >
        <Lightformer
          form="rect"
          intensity={isDark ? 2.2 : 1.8}
          color={isDark ? '#F8FAFC' : '#FFFFFF'}
          scale={[10, 6, 1]}
          position={[0, 6, 2]}
          rotation={[Math.PI / 2, 0, 0]}
        />
        <Lightformer
          form="rect"
          intensity={isDark ? 2.6 : 1.6}
          color={isDark ? '#93C5FD' : '#BFDBFE'}
          scale={[8, 3, 1]}
          position={[-6, 4.5, -4]}
          target={[0, 0, 0]}
        />
        <Lightformer
          form="ring"
          intensity={isDark ? 1.1 : 1.2}
          color={isDark ? '#CBD5E1' : '#E2E8F0'}
          scale={8}
          position={[6, -1.5, 4]}
          target={[0, 0, 0]}
        />
      </Environment>

      {showGroundShadow ? (
        <mesh
          position={GROUND_PLANE_POSITION}
          rotation={GROUND_PLANE_ROTATION}
          receiveShadow
        >
          <planeGeometry args={GROUND_PLANE_ARGS} />
          <shadowMaterial
            transparent
            opacity={preset.groundShadowOpacity}
            color={preset.groundShadowColor}
            depthWrite={false}
          />
        </mesh>
      ) : null}
    </>
  );
}

export const StudioEnvironment = memo(StudioEnvironmentInner);
StudioEnvironment.displayName = 'StudioEnvironment';

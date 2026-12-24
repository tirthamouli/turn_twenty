import {
  memo,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type ComponentRef,
  type Ref,
} from 'react';
import { Canvas, type RootState } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import type { Camera } from 'three';
import type { Vec3Tuple } from '../core';
import type { PlaybackController } from '../playback';
import {
  getStudioBackdropCss,
  STUDIO_SHADOW_MODE,
  type StudioTheme,
} from './materials';
import { PivotAnimator } from './PivotAnimator';
import { resetOrbitCamera } from './sceneSync';
import { StudioEnvironment } from './StudioEnvironment';

export const DEFAULT_CAMERA_POSITION: Vec3Tuple = [4.6, 3.8, 5.2];
export const DEFAULT_CAMERA_TARGET: Vec3Tuple = [0, 0, 0];
export const DEFAULT_CAMERA_FOV = 36;
export const CAMERA_MIN_DISTANCE = 5;
export const CAMERA_MAX_DISTANCE = 14;
export const ORBIT_DAMPING_FACTOR = 0.08;
export const DEFAULT_VIEWPORT_ARIA_LABEL = "Interactive 3D Rubik's Cube viewport";

export interface CubeViewportHandle {
  resetCamera(): void;
}

export interface CubeViewportProps {
  readonly ref?: Ref<CubeViewportHandle>;
  readonly controller: PlaybackController;
  readonly theme: StudioTheme;
  readonly ariaLabel?: string;
  readonly className?: string;
  readonly onWebGLContextLost?: () => void;
  readonly onWebGLContextRestored?: () => void;
}

const CANVAS_DPR: [number, number] = [1, 2];
const CANVAS_CAMERA_POSITION: [number, number, number] = [
  DEFAULT_CAMERA_POSITION[0],
  DEFAULT_CAMERA_POSITION[1],
  DEFAULT_CAMERA_POSITION[2],
];
const CANVAS_CAMERA_TARGET: [number, number, number] = [
  DEFAULT_CAMERA_TARGET[0],
  DEFAULT_CAMERA_TARGET[1],
  DEFAULT_CAMERA_TARGET[2],
];
const CANVAS_CAMERA_OPTIONS = {
  position: CANVAS_CAMERA_POSITION,
  fov: DEFAULT_CAMERA_FOV,
  near: 0.1,
  far: 100,
} as const;
const CANVAS_GL_OPTIONS = {
  antialias: true,
  alpha: true,
  powerPreference: 'high-performance',
} as const;

function CubeViewportInner({
  ref,
  controller,
  theme,
  ariaLabel = DEFAULT_VIEWPORT_ARIA_LABEL,
  className,
  onWebGLContextLost,
  onWebGLContextRestored,
}: CubeViewportProps) {
  const [contextLost, setContextLost] = useState(false);
  const [contextRestoreCount, setContextRestoreCount] = useState(0);

  const controlsRef = useRef<ComponentRef<typeof OrbitControls> | null>(null);
  const canvasElRef = useRef<HTMLCanvasElement | null>(null);
  const cameraRef = useRef<Camera | null>(null);
  const invalidateRef = useRef<(() => void) | null>(null);
  const cleanupListenersRef = useRef<(() => void) | null>(null);

  const ariaLabelRef = useRef<string>(ariaLabel);
  const onContextLostRef = useRef<(() => void) | undefined>(onWebGLContextLost);
  const onContextRestoredRef = useRef<(() => void) | undefined>(onWebGLContextRestored);

  useEffect(() => {
    ariaLabelRef.current = ariaLabel;
    canvasElRef.current?.setAttribute('aria-label', ariaLabel);
  }, [ariaLabel]);

  useEffect(() => {
    onContextLostRef.current = onWebGLContextLost;
  }, [onWebGLContextLost]);

  useEffect(() => {
    onContextRestoredRef.current = onWebGLContextRestored;
  }, [onWebGLContextRestored]);

  useEffect(() => {
    return () => {
      cleanupListenersRef.current?.();
      cleanupListenersRef.current = null;
      canvasElRef.current = null;
      cameraRef.current = null;
      invalidateRef.current = null;
    };
  }, []);

  const handleCreated = useCallback((state: RootState) => {
    cleanupListenersRef.current?.();

    const canvas = state.gl.domElement;
    canvasElRef.current = canvas;
    cameraRef.current = state.camera;
    invalidateRef.current = state.invalidate;

    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', ariaLabelRef.current);

    const handleContextLost = (event: Event): void => {
      event.preventDefault();
      setContextLost(true);
      onContextLostRef.current?.();
    };

    const handleContextRestored = (): void => {
      setContextLost(false);
      setContextRestoreCount((count) => count + 1);
      invalidateRef.current?.();
      onContextRestoredRef.current?.();
    };

    canvas.addEventListener('webglcontextlost', handleContextLost);
    canvas.addEventListener('webglcontextrestored', handleContextRestored);

    cleanupListenersRef.current = () => {
      canvas.removeEventListener('webglcontextlost', handleContextLost);
      canvas.removeEventListener('webglcontextrestored', handleContextRestored);
    };
  }, []);

  useImperativeHandle(
    ref,
    () => ({
      resetCamera(): void {
        resetOrbitCamera(
          cameraRef.current,
          controlsRef.current,
          DEFAULT_CAMERA_POSITION,
          DEFAULT_CAMERA_TARGET,
          invalidateRef.current,
        );
      },
    }),
    [],
  );

  const wrapperClassName =
    className !== undefined && className.length > 0
      ? `relative h-full w-full overflow-hidden ${className}`
      : 'relative h-full w-full overflow-hidden';

  return (
    <div
      className={wrapperClassName}
      style={{ background: getStudioBackdropCss(theme) }}
    >
      <Canvas
        shadows={STUDIO_SHADOW_MODE}
        dpr={CANVAS_DPR}
        camera={CANVAS_CAMERA_OPTIONS}
        gl={CANVAS_GL_OPTIONS}
        onCreated={handleCreated}
      >
        <StudioEnvironment
          theme={theme}
          contextRestoreCount={contextRestoreCount}
          includeCanvasBackground={false}
        />
        <PivotAnimator controller={controller} />
        <OrbitControls
          ref={controlsRef}
          makeDefault
          enableDamping
          dampingFactor={ORBIT_DAMPING_FACTOR}
          enablePan={false}
          minDistance={CAMERA_MIN_DISTANCE}
          maxDistance={CAMERA_MAX_DISTANCE}
          target={CANVAS_CAMERA_TARGET}
        />
      </Canvas>

      {contextLost ? (
        <div
          role="status"
          aria-live="polite"
          className="absolute inset-0 flex items-center justify-center p-6 text-center"
        >
          <div
            className={
              theme === 'dark'
                ? 'max-w-sm rounded-2xl border border-white/15 bg-slate-900/90 px-5 py-4 text-sm text-slate-100 shadow-lg'
                : 'max-w-sm rounded-2xl border border-slate-900/15 bg-white/90 px-5 py-4 text-sm text-slate-900 shadow-lg'
            }
          >
            3D graphics context lost. Attempting to restore the cube viewport…
          </div>
        </div>
      ) : null}
    </div>
  );
}

export const CubeViewport = memo(CubeViewportInner);
CubeViewport.displayName = 'CubeViewport';

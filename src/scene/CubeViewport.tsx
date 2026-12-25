import {
  memo,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentRef,
  type Ref,
  type RefObject,
} from 'react';
import { Canvas, useThree, type RootState } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import type { Camera } from 'three';
import type { PlaybackController } from '../playback';
import {
  getStudioBackdropCss,
  STUDIO_SHADOW_MODE,
  type StudioTheme,
} from './materials';
import { PivotAnimator } from './PivotAnimator';
import {
  applyResponsiveCameraFraming,
  clearCameraViewOffset,
  createResponsiveZoomState,
  recordControlsDistanceChange,
  resetOrbitCamera,
  resetResponsiveZoomState,
  syncZoomTrackerAspectClass,
  type FramedOrbitControls,
  type ResponsiveZoomState,
} from './sceneSync';
import { StudioEnvironment } from './StudioEnvironment';
import {
  CAMERA_MAX_DISTANCE,
  CAMERA_MIN_DISTANCE,
  computeResponsiveCameraFraming,
  DEFAULT_CAMERA_FOV,
  DEFAULT_CAMERA_POSITION,
  DEFAULT_CAMERA_TARGET,
  DEFAULT_VIEWPORT_ARIA_LABEL,
  ORBIT_DAMPING_FACTOR,
  ZERO_STAGE_INSETS,
  type ResponsiveCameraFraming,
  type ViewportStageInsets,
} from './viewportConfig';

export interface CubeViewportHandle {
  resetCamera(): void;
}

export interface CubeViewportProps {
  readonly ref?: Ref<CubeViewportHandle>;
  readonly controller: PlaybackController;
  readonly theme: StudioTheme;
  readonly ariaLabel?: string;
  readonly className?: string;
  readonly stageInsets?: ViewportStageInsets | undefined;
  readonly onWebGLContextLost?: () => void;
  readonly onWebGLContextRestored?: () => void;
}

type OrbitControlsInstance = ComponentRef<typeof OrbitControls>;

interface ControlsEventSource extends FramedOrbitControls {
  addEventListener(type: 'change', listener: () => void): void;
  removeEventListener(type: 'change', listener: () => void): void;
}

function isControlsEventSource(value: unknown): value is ControlsEventSource {
  return (
    typeof value === 'object' &&
    value !== null &&
    'enableDamping' in value &&
    'maxDistance' in value &&
    'target' in value &&
    'update' in value &&
    typeof value.update === 'function' &&
    'addEventListener' in value &&
    typeof value.addEventListener === 'function' &&
    'removeEventListener' in value &&
    typeof value.removeEventListener === 'function'
  );
}

const INITIAL_FRAMING: ResponsiveCameraFraming = {
  distance: Math.hypot(
    DEFAULT_CAMERA_POSITION[0],
    DEFAULT_CAMERA_POSITION[1],
    DEFAULT_CAMERA_POSITION[2],
  ),
  maxDistance: CAMERA_MAX_DISTANCE,
  position: DEFAULT_CAMERA_POSITION,
  viewOffsetX: 0,
  viewOffsetY: 0,
  aspectClass: 'landscape',
};

interface ResponsiveCameraRigProps {
  readonly stageInsets?: ViewportStageInsets | undefined;
  readonly controlsRef: RefObject<OrbitControlsInstance | null>;
  readonly latestFramingRef: RefObject<ResponsiveCameraFraming>;
  readonly zoomStateRef: RefObject<ResponsiveZoomState>;
}

function ResponsiveCameraRig({
  stageInsets,
  controlsRef,
  latestFramingRef,
  zoomStateRef,
}: ResponsiveCameraRigProps) {
  const { camera, size, invalidate } = useThree();
  const storeControls = useThree((state) => state.controls);
  const { top, bottom, left, right } = stageInsets ?? ZERO_STAGE_INSETS;

  const framing = useMemo(
    () =>
      computeResponsiveCameraFraming(size.width, size.height, {
        top,
        bottom,
        left,
        right,
      }),
    [size.width, size.height, top, bottom, left, right],
  );

  useEffect(() => {
    const activeControls = isControlsEventSource(storeControls)
      ? storeControls
      : controlsRef.current;
    if (activeControls === null) {
      return undefined;
    }

    const handleControlsChange = (): void => {
      const dx = camera.position.x - activeControls.target.x;
      const dy = camera.position.y - activeControls.target.y;
      const dz = camera.position.z - activeControls.target.z;
      recordControlsDistanceChange(zoomStateRef.current, Math.hypot(dx, dy, dz));
    };

    activeControls.addEventListener('change', handleControlsChange);
    return () => {
      activeControls.removeEventListener('change', handleControlsChange);
    };
  }, [camera, storeControls, controlsRef, zoomStateRef]);

  useLayoutEffect(() => {
    const activeControls = isControlsEventSource(storeControls)
      ? storeControls
      : controlsRef.current;
    const zoomState = zoomStateRef.current;

    syncZoomTrackerAspectClass(zoomState, framing.aspectClass);
    latestFramingRef.current = framing;

    zoomState.isApplyingFraming = true;
    try {
      zoomState.lastAppliedDistance = applyResponsiveCameraFraming(
        camera,
        activeControls,
        size.width,
        size.height,
        framing,
        zoomState.userHasZoomed,
      );
    } finally {
      zoomState.isApplyingFraming = false;
    }

    invalidate();
  }, [
    framing,
    size.width,
    size.height,
    camera,
    storeControls,
    invalidate,
    controlsRef,
    latestFramingRef,
    zoomStateRef,
  ]);

  useEffect(() => {
    return () => {
      clearCameraViewOffset(camera);
      invalidate();
    };
  }, [camera, invalidate]);

  return (
    <OrbitControls
      ref={controlsRef}
      makeDefault
      enableDamping
      dampingFactor={ORBIT_DAMPING_FACTOR}
      enablePan={false}
      minDistance={CAMERA_MIN_DISTANCE}
      maxDistance={framing.maxDistance}
      target={CANVAS_CAMERA_TARGET}
    />
  );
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
  stageInsets,
  onWebGLContextLost,
  onWebGLContextRestored,
}: CubeViewportProps) {
  const [contextLost, setContextLost] = useState(false);
  const [contextRestoreCount, setContextRestoreCount] = useState(0);

  const controlsRef = useRef<OrbitControlsInstance | null>(null);
  const canvasElRef = useRef<HTMLCanvasElement | null>(null);
  const cameraRef = useRef<Camera | null>(null);
  const invalidateRef = useRef<(() => void) | null>(null);
  const cleanupListenersRef = useRef<(() => void) | null>(null);
  const latestFramingRef = useRef<ResponsiveCameraFraming>(INITIAL_FRAMING);
  const zoomStateRef = useRef<ResponsiveZoomState>(
    createResponsiveZoomState(INITIAL_FRAMING.distance),
  );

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
        const framing = latestFramingRef.current;
        const zoomState = zoomStateRef.current;
        resetResponsiveZoomState(zoomState, framing.distance);
        zoomState.isApplyingFraming = true;
        try {
          const activeControls = controlsRef.current;
          if (activeControls !== null) {
            activeControls.maxDistance = framing.maxDistance;
          }
          resetOrbitCamera(
            cameraRef.current,
            activeControls,
            framing.position,
            DEFAULT_CAMERA_TARGET,
            invalidateRef.current,
          );
          zoomState.lastAppliedDistance = framing.distance;
        } finally {
          zoomState.isApplyingFraming = false;
        }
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
        <ResponsiveCameraRig
          stageInsets={stageInsets}
          controlsRef={controlsRef}
          latestFramingRef={latestFramingRef}
          zoomStateRef={zoomStateRef}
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

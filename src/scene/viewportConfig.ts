import type { Vec3Tuple } from '../core';

export const DEFAULT_CAMERA_POSITION: Vec3Tuple = [4.6, 3.8, 5.2];
export const DEFAULT_CAMERA_TARGET: Vec3Tuple = [0, 0, 0];
export const DEFAULT_CAMERA_FOV = 36;
export const CAMERA_MIN_DISTANCE = 5;
export const CAMERA_MAX_DISTANCE = 14;
export const ORBIT_DAMPING_FACTOR = 0.08;
export const DEFAULT_VIEWPORT_ARIA_LABEL = "Interactive 3D Rubik's Cube viewport";

export const CUBE_HALF_EXTENT = 1.482;
export const CUBE_BOUNDING_RADIUS = 2.6;
export const RESPONSIVE_FILL_WIDTH = 0.92;
export const RESPONSIVE_FILL_HEIGHT = 0.94;

export interface ViewportStageInsets {
  readonly top: number;
  readonly bottom: number;
  readonly left: number;
  readonly right: number;
}

export const ZERO_STAGE_INSETS: ViewportStageInsets = {
  top: 0,
  bottom: 0,
  left: 0,
  right: 0,
};

export type ViewportAspectClass = 'portrait' | 'landscape' | 'short-landscape';

export interface ResponsiveCameraFraming {
  readonly distance: number;
  readonly maxDistance: number;
  readonly position: readonly [number, number, number];
  readonly viewOffsetX: number;
  readonly viewOffsetY: number;
  readonly aspectClass: ViewportAspectClass;
}

const BASE_CAMERA_DISTANCE = Math.hypot(
  DEFAULT_CAMERA_POSITION[0],
  DEFAULT_CAMERA_POSITION[1],
  DEFAULT_CAMERA_POSITION[2],
);
const DEFAULT_CAMERA_DIR_X = DEFAULT_CAMERA_POSITION[0] / BASE_CAMERA_DISTANCE;
const DEFAULT_CAMERA_DIR_Y = DEFAULT_CAMERA_POSITION[1] / BASE_CAMERA_DISTANCE;
const DEFAULT_CAMERA_DIR_Z = DEFAULT_CAMERA_POSITION[2] / BASE_CAMERA_DISTANCE;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function classifyViewportAspect(width: number, height: number): ViewportAspectClass {
  if (height <= 500 && width > height) {
    return 'short-landscape';
  }
  if (width < height) {
    return 'portrait';
  }
  return 'landscape';
}

export function computeResponsiveCameraFraming(
  width: number,
  height: number,
  insets?: ViewportStageInsets,
): ResponsiveCameraFraming {
  const safeW = Math.max(1, width);
  const safeH = Math.max(1, height);
  const resolvedInsets = insets ?? ZERO_STAGE_INSETS;
  const aspect = safeW / safeH;
  const fovV = (DEFAULT_CAMERA_FOV * Math.PI) / 180;
  const fovH = 2 * Math.atan(Math.tan(fovV / 2) * aspect);
  const usableWFrac = clamp(
    Math.max(160, safeW - resolvedInsets.left - resolvedInsets.right) / safeW,
    0.45,
    1,
  );
  const usableHFrac = clamp(
    Math.max(160, safeH - resolvedInsets.top - resolvedInsets.bottom) / safeH,
    0.45,
    1,
  );
  const dH =
    CUBE_BOUNDING_RADIUS / (Math.sin(fovH / 2) * usableWFrac * RESPONSIVE_FILL_WIDTH);
  const dV =
    CUBE_BOUNDING_RADIUS / (Math.sin(fovV / 2) * usableHFrac * RESPONSIVE_FILL_HEIGHT);
  const distance = Math.max(BASE_CAMERA_DISTANCE, dH, dV);
  const maxDistance = Math.max(CAMERA_MAX_DISTANCE, Math.ceil(distance * 1.5));
  const viewOffsetX = (resolvedInsets.right - resolvedInsets.left) / 2;
  const viewOffsetY = (resolvedInsets.bottom - resolvedInsets.top) / 2;

  return {
    distance,
    maxDistance,
    position: [
      DEFAULT_CAMERA_DIR_X * distance,
      DEFAULT_CAMERA_DIR_Y * distance,
      DEFAULT_CAMERA_DIR_Z * distance,
    ],
    viewOffsetX,
    viewOffsetY,
    aspectClass: classifyViewportAspect(safeW, safeH),
  };
}

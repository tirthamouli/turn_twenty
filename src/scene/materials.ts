import { BufferGeometry, MeshStandardMaterial, Shape, ShapeGeometry } from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import {
  CUBIE_BODY_COLOR,
  cubieIdFromHomePosition,
  FACE_NORMALS,
  FACES,
  WCA_STICKER_COLORS,
} from '../core';
import type { Face, Vec3Tuple } from '../core';

export type StudioTheme = 'dark' | 'light';
export type StudioShadowMode = 'percentage';
export type CubieKind = 'core' | 'center' | 'edge' | 'corner';

export interface MaterialTreatment {
  readonly color: string;
  readonly roughness: number;
  readonly metalness: number;
  readonly envMapIntensity: number;
}

export interface StickerDescriptor {
  readonly face: Face;
  readonly color: string;
  readonly normal: Vec3Tuple;
  readonly position: Vec3Tuple;
  readonly rotation: Vec3Tuple;
}

export interface CubieGeometrySpec {
  readonly id: string;
  readonly homePosition: Vec3Tuple;
  readonly kind: CubieKind;
  readonly stickers: readonly StickerDescriptor[];
}

export interface CubieResourceBundle {
  readonly bodyGeometry: BufferGeometry;
  readonly stickerGeometry: BufferGeometry;
  readonly bodyMaterial: MeshStandardMaterial;
  readonly stickerMaterials: Readonly<Record<Face, MeshStandardMaterial>>;
}

export interface CubieResourcePool {
  acquire(): CubieResourceBundle;
  release(): void;
  getSnapshot(): CubieResourceBundle | null;
  subscribe(listener: () => void): () => void;
  getRefCount(): number;
  getDisposalCount(): number;
}

export interface StudioLightSpec {
  readonly position: Vec3Tuple;
  readonly intensity: number;
  readonly color: string;
}

export interface StudioThemePreset {
  readonly theme: StudioTheme;
  readonly shadowMode: StudioShadowMode;
  readonly backdropCenter: string;
  readonly backdropMid: string;
  readonly backdropOuter: string;
  readonly ambientColor: string;
  readonly ambientIntensity: number;
  readonly hemisphereSkyColor: string;
  readonly hemisphereGroundColor: string;
  readonly hemisphereIntensity: number;
  readonly keyLight: StudioLightSpec;
  readonly rimLight: StudioLightSpec;
  readonly fillLight: StudioLightSpec;
  readonly environmentIntensity: number;
  readonly groundShadowColor: string;
  readonly groundShadowOpacity: number;
}

export const STUDIO_SHADOW_MODE: StudioShadowMode = 'percentage';

export const CUBIE_SPACING = 1;
export const CUBIE_SIZE = 0.96;
export const CUBIE_BEVEL_RADIUS = 0.08;
export const CUBIE_BEVEL_SEGMENTS = 4;

export const STICKER_SIZE = 0.78;
export const STICKER_CORNER_RADIUS = 0.1;
export const STICKER_CURVE_SEGMENTS = 6;
export const STICKER_SURFACE_EPSILON = 0.002;
export const STICKER_OFFSET = CUBIE_SIZE / 2 + STICKER_SURFACE_EPSILON;

export const STUDIO_WCA_PALETTE: Readonly<Record<Face, string>> = WCA_STICKER_COLORS;
export const STUDIO_BODY_HEX: string = CUBIE_BODY_COLOR;

export const BODY_MATERIAL_TREATMENT: MaterialTreatment = {
  color: STUDIO_BODY_HEX,
  roughness: 0.42,
  metalness: 0.08,
  envMapIntensity: 0.9,
};

export const STICKER_MATERIAL_TREATMENTS: Readonly<Record<Face, MaterialTreatment>> = {
  U: {
    color: STUDIO_WCA_PALETTE.U,
    roughness: 0.28,
    metalness: 0.02,
    envMapIntensity: 0.85,
  },
  R: {
    color: STUDIO_WCA_PALETTE.R,
    roughness: 0.26,
    metalness: 0.02,
    envMapIntensity: 0.85,
  },
  F: {
    color: STUDIO_WCA_PALETTE.F,
    roughness: 0.26,
    metalness: 0.02,
    envMapIntensity: 0.85,
  },
  D: {
    color: STUDIO_WCA_PALETTE.D,
    roughness: 0.26,
    metalness: 0.02,
    envMapIntensity: 0.85,
  },
  L: {
    color: STUDIO_WCA_PALETTE.L,
    roughness: 0.26,
    metalness: 0.02,
    envMapIntensity: 0.85,
  },
  B: {
    color: STUDIO_WCA_PALETTE.B,
    roughness: 0.26,
    metalness: 0.02,
    envMapIntensity: 0.85,
  },
};

export const STUDIO_THEME_PRESETS: Readonly<Record<StudioTheme, StudioThemePreset>> = {
  dark: {
    theme: 'dark',
    shadowMode: STUDIO_SHADOW_MODE,
    backdropCenter: '#232939',
    backdropMid: '#181C26',
    backdropOuter: '#111318',
    ambientColor: '#CBD5E1',
    ambientIntensity: 0.35,
    hemisphereSkyColor: '#E2E8F0',
    hemisphereGroundColor: '#1E2430',
    hemisphereIntensity: 0.55,
    keyLight: {
      position: [5.5, 7, 6.5],
      intensity: 2.1,
      color: '#FFF7ED',
    },
    rimLight: {
      position: [-6, 5.5, -5.5],
      intensity: 1.35,
      color: '#93C5FD',
    },
    fillLight: {
      position: [4.5, -3.5, 4],
      intensity: 0.65,
      color: '#CBD5E1',
    },
    environmentIntensity: 0.85,
    groundShadowColor: '#05070B',
    groundShadowOpacity: 0.42,
  },
  light: {
    theme: 'light',
    shadowMode: STUDIO_SHADOW_MODE,
    backdropCenter: '#F3F6FB',
    backdropMid: '#E6EBF4',
    backdropOuter: '#D7DFEC',
    ambientColor: '#F8FAFC',
    ambientIntensity: 0.45,
    hemisphereSkyColor: '#FFFFFF',
    hemisphereGroundColor: '#CBD5E1',
    hemisphereIntensity: 0.7,
    keyLight: {
      position: [5.5, 7.5, 6.5],
      intensity: 1.9,
      color: '#FFFDF7',
    },
    rimLight: {
      position: [-6, 5.5, -5.5],
      intensity: 1,
      color: '#BFDBFE',
    },
    fillLight: {
      position: [4.5, -3.5, 4],
      intensity: 0.6,
      color: '#E2E8F0',
    },
    environmentIntensity: 0.75,
    groundShadowColor: '#334155',
    groundShadowOpacity: 0.22,
  },
};

function normalizeZero(value: number): number {
  return value === 0 ? 0 : value;
}

function normalizeVec3(vec: Vec3Tuple): Vec3Tuple {
  return [normalizeZero(vec[0]), normalizeZero(vec[1]), normalizeZero(vec[2])];
}

function assertValidHomePosition(homePosition: Vec3Tuple): Vec3Tuple {
  const [rawX, rawY, rawZ] = homePosition;
  const coords: readonly number[] = [rawX, rawY, rawZ];
  for (const coord of coords) {
    if (!Number.isInteger(coord) || coord < -1 || coord > 1) {
      throw new RangeError(
        `Cubie home coordinate must be an integer in {-1, 0, 1}, received ${String(coord)}`,
      );
    }
  }
  return [normalizeZero(rawX), normalizeZero(rawY), normalizeZero(rawZ)];
}

/**
 * Exact Euler XYZ rotations mapping a +Z XY-plane sticker normal (0, 0, 1)
 * onto FACE_NORMALS[face] in WCA right-handed coordinates.
 */
const STICKER_FACE_ROTATIONS: Readonly<Record<Face, Vec3Tuple>> = {
  U: [-Math.PI / 2, 0, 0],
  D: [Math.PI / 2, 0, 0],
  R: [0, Math.PI / 2, 0],
  L: [0, -Math.PI / 2, 0],
  F: [0, 0, 0],
  B: [0, Math.PI, 0],
};

function isFaceExposedAtHome(face: Face, hx: number, hy: number, hz: number): boolean {
  switch (face) {
    case 'U':
      return hy === 1;
    case 'D':
      return hy === -1;
    case 'R':
      return hx === 1;
    case 'L':
      return hx === -1;
    case 'F':
      return hz === 1;
    case 'B':
      return hz === -1;
  }
}

function buildAllCubieHomePositions(): readonly Vec3Tuple[] {
  const positions: Vec3Tuple[] = [];
  for (let x = -1; x <= 1; x += 1) {
    for (let y = -1; y <= 1; y += 1) {
      for (let z = -1; z <= 1; z += 1) {
        positions.push([normalizeZero(x), normalizeZero(y), normalizeZero(z)]);
      }
    }
  }
  return positions;
}

export const ALL_CUBIE_HOME_POSITIONS: readonly Vec3Tuple[] = buildAllCubieHomePositions();

export function getStudioThemePreset(theme: StudioTheme): StudioThemePreset {
  return STUDIO_THEME_PRESETS[theme];
}

export function getStudioBackdropCss(theme: StudioTheme): string {
  const preset = getStudioThemePreset(theme);
  return `radial-gradient(circle at 50% 44%, ${preset.backdropCenter} 0%, ${preset.backdropMid} 52%, ${preset.backdropOuter} 100%)`;
}

export function getCubieKind(homePosition: Vec3Tuple): CubieKind {
  const [hx, hy, hz] = assertValidHomePosition(homePosition);
  const norm = Math.abs(hx) + Math.abs(hy) + Math.abs(hz);
  switch (norm) {
    case 0:
      return 'core';
    case 1:
      return 'center';
    case 2:
      return 'edge';
    case 3:
      return 'corner';
    default:
      throw new RangeError(`Unexpected Manhattan norm ${String(norm)} for cubie home position`);
  }
}

export function getCubieStickers(homePosition: Vec3Tuple): readonly StickerDescriptor[] {
  const [hx, hy, hz] = assertValidHomePosition(homePosition);
  const stickers: StickerDescriptor[] = [];

  for (const face of FACES) {
    if (!isFaceExposedAtHome(face, hx, hy, hz)) {
      continue;
    }
    const normal = normalizeVec3(FACE_NORMALS[face]);
    const position: Vec3Tuple = [
      normalizeZero(normal[0] * STICKER_OFFSET),
      normalizeZero(normal[1] * STICKER_OFFSET),
      normalizeZero(normal[2] * STICKER_OFFSET),
    ];
    const rotation = normalizeVec3(STICKER_FACE_ROTATIONS[face]);
    stickers.push({
      face,
      color: STUDIO_WCA_PALETTE[face],
      normal,
      position,
      rotation,
    });
  }

  return stickers;
}

export function getAllCubieGeometrySpecs(): readonly CubieGeometrySpec[] {
  return ALL_CUBIE_HOME_POSITIONS.map((homePosition) => ({
    id: cubieIdFromHomePosition(homePosition),
    homePosition,
    kind: getCubieKind(homePosition),
    stickers: getCubieStickers(homePosition),
  }));
}

export function createCubieBodyGeometry(): BufferGeometry {
  return new RoundedBoxGeometry(
    CUBIE_SIZE,
    CUBIE_SIZE,
    CUBIE_SIZE,
    CUBIE_BEVEL_SEGMENTS,
    CUBIE_BEVEL_RADIUS,
  );
}

export function createStickerGeometry(): BufferGeometry {
  const half = STICKER_SIZE / 2;
  const r = STICKER_CORNER_RADIUS;
  const shape = new Shape();

  shape.moveTo(-half + r, -half);
  shape.lineTo(half - r, -half);
  shape.quadraticCurveTo(half, -half, half, -half + r);
  shape.lineTo(half, half - r);
  shape.quadraticCurveTo(half, half, half - r, half);
  shape.lineTo(-half + r, half);
  shape.quadraticCurveTo(-half, half, -half, half - r);
  shape.lineTo(-half, -half + r);
  shape.quadraticCurveTo(-half, -half, -half + r, -half);

  return new ShapeGeometry(shape, STICKER_CURVE_SEGMENTS);
}

export function createCubieBodyMaterial(): MeshStandardMaterial {
  return new MeshStandardMaterial({
    color: BODY_MATERIAL_TREATMENT.color,
    roughness: BODY_MATERIAL_TREATMENT.roughness,
    metalness: BODY_MATERIAL_TREATMENT.metalness,
    envMapIntensity: BODY_MATERIAL_TREATMENT.envMapIntensity,
  });
}

export function createStickerMaterial(face: Face): MeshStandardMaterial {
  const treatment = STICKER_MATERIAL_TREATMENTS[face];
  return new MeshStandardMaterial({
    color: treatment.color,
    roughness: treatment.roughness,
    metalness: treatment.metalness,
    envMapIntensity: treatment.envMapIntensity,
  });
}

export function createCubieResourceBundle(): CubieResourceBundle {
  return {
    bodyGeometry: createCubieBodyGeometry(),
    stickerGeometry: createStickerGeometry(),
    bodyMaterial: createCubieBodyMaterial(),
    stickerMaterials: {
      U: createStickerMaterial('U'),
      R: createStickerMaterial('R'),
      F: createStickerMaterial('F'),
      D: createStickerMaterial('D'),
      L: createStickerMaterial('L'),
      B: createStickerMaterial('B'),
    },
  };
}

export function disposeCubieResourceBundle(bundle: CubieResourceBundle): void {
  bundle.bodyGeometry.dispose();
  bundle.stickerGeometry.dispose();
  bundle.bodyMaterial.dispose();
  for (const face of FACES) {
    bundle.stickerMaterials[face].dispose();
  }
}

export function createCubieResourcePool(): CubieResourcePool {
  let bundle: CubieResourceBundle | null = null;
  let refCount = 0;
  let disposalCount = 0;
  const listeners = new Set<() => void>();

  function notifyListeners(): void {
    const snapshot = [...listeners];
    for (const listener of snapshot) {
      listener();
    }
  }

  function acquire(): CubieResourceBundle {
    refCount += 1;
    if (bundle === null) {
      bundle = createCubieResourceBundle();
      notifyListeners();
    }
    return bundle;
  }

  function release(): void {
    if (refCount <= 0) {
      return;
    }
    refCount -= 1;
    if (refCount === 0 && bundle !== null) {
      const toDispose = bundle;
      bundle = null;
      disposeCubieResourceBundle(toDispose);
      disposalCount += 1;
      notifyListeners();
    }
  }

  function getSnapshot(): CubieResourceBundle | null {
    return bundle;
  }

  function subscribe(listener: () => void): () => void {
    acquire();
    listeners.add(listener);
    let active = true;
    return () => {
      if (!active) {
        return;
      }
      active = false;
      listeners.delete(listener);
      release();
    };
  }

  function getRefCount(): number {
    return refCount;
  }

  function getDisposalCount(): number {
    return disposalCount;
  }

  return {
    acquire,
    release,
    getSnapshot,
    subscribe,
    getRefCount,
    getDisposalCount,
  };
}

const defaultCubieResourcePool: CubieResourcePool = createCubieResourcePool();

export function getDefaultCubieResourcePool(): CubieResourcePool {
  return defaultCubieResourcePool;
}

export function acquireCubieResources(): CubieResourceBundle {
  return defaultCubieResourcePool.acquire();
}

export function releaseCubieResources(): void {
  defaultCubieResourcePool.release();
}

export function subscribeCubieResources(listener: () => void): () => void {
  return defaultCubieResourcePool.subscribe(listener);
}

export function getCubieResourcesSnapshot(): CubieResourceBundle | null {
  return defaultCubieResourcePool.getSnapshot();
}

import { afterEach, describe, expect, expectTypeOf, it, vi } from 'vitest';
import { BufferGeometry, Color, Euler, MeshStandardMaterial, Vector3 } from 'three';
import {
  createSolvedCube,
  CUBIE_BODY_COLOR,
  cubieIdFromHomePosition,
  FACE_NORMALS,
  FACES,
  projectCubieTransforms,
  WCA_STICKER_COLORS,
} from '../src/core';
import type { Face, Vec3Tuple } from '../src/core';
import {
  acquireCubieResources,
  ALL_CUBIE_HOME_POSITIONS,
  BODY_MATERIAL_TREATMENT,
  createCubieBodyGeometry,
  createCubieBodyMaterial,
  createCubieResourceBundle,
  createCubieResourcePool,
  createStickerGeometry,
  createStickerMaterial,
  CUBIE_BEVEL_RADIUS,
  CUBIE_BEVEL_SEGMENTS,
  CUBIE_SIZE,
  CUBIE_SPACING,
  disposeCubieResourceBundle,
  getAllCubieGeometrySpecs,
  getCubieKind,
  getCubieResourcesSnapshot,
  getCubieStickers,
  getDefaultCubieResourcePool,
  getStudioBackdropCss,
  getStudioThemePreset,
  releaseCubieResources,
  STICKER_CORNER_RADIUS,
  STICKER_CURVE_SEGMENTS,
  STICKER_MATERIAL_TREATMENTS,
  STICKER_OFFSET,
  STICKER_SIZE,
  STICKER_SURFACE_EPSILON,
  STUDIO_BODY_HEX,
  STUDIO_SHADOW_MODE,
  STUDIO_THEME_PRESETS,
  STUDIO_WCA_PALETTE,
  subscribeCubieResources,
} from '../src/scene/materials';
import type {
  CubieGeometrySpec,
  CubieKind,
  CubieResourceBundle,
  CubieResourcePool,
  MaterialTreatment,
  StickerDescriptor,
  StudioLightSpec,
  StudioShadowMode,
  StudioTheme,
  StudioThemePreset,
} from '../src/scene/materials';
import { CubieMesh } from '../src/scene/CubieMesh';
import type { CubieMeshProps } from '../src/scene/CubieMesh';
import {
  STUDIO_ENVIRONMENT_SHADOW_MODE,
  StudioEnvironment,
} from '../src/scene/StudioEnvironment';
import type { StudioEnvironmentProps } from '../src/scene/StudioEnvironment';

const EXPECTED_WCA_PALETTE: Readonly<Record<Face, string>> = {
  U: '#F6F7F9',
  D: '#FFD500',
  R: '#C41E3A',
  L: '#FF5800',
  F: '#009E60',
  B: '#0051BA',
};

const HEX_COLOR_PATTERN = /^#[0-9A-F]{6}$/i;
const NORMAL_EPSILON = 1e-12;
const GEOMETRY_EXTENT_EPSILON = 1e-3;
const REACT_MEMO_SYMBOL = Symbol.for('react.memo');

function normalizeZero(value: number): number {
  return value === 0 ? 0 : value;
}

function toHexUpper(color: Color): string {
  return `#${color.getHexString().toUpperCase()}`;
}

function expectNoNegativeZeroTuple(tuple: readonly number[], label: string): void {
  for (let i = 0; i < tuple.length; i += 1) {
    const component = tuple[i];
    expect(component, `${label}[${String(i)}] should be defined`).toBeDefined();
    expect(Object.is(component, -0), `${label}[${String(i)}] must not be -0`).toBe(false);
  }
}

function spyOnBundleDisposals(bundle: CubieResourceBundle) {
  return {
    bodyGeometry: vi.spyOn(bundle.bodyGeometry, 'dispose'),
    stickerGeometry: vi.spyOn(bundle.stickerGeometry, 'dispose'),
    bodyMaterial: vi.spyOn(bundle.bodyMaterial, 'dispose'),
    stickers: {
      U: vi.spyOn(bundle.stickerMaterials.U, 'dispose'),
      R: vi.spyOn(bundle.stickerMaterials.R, 'dispose'),
      F: vi.spyOn(bundle.stickerMaterials.F, 'dispose'),
      D: vi.spyOn(bundle.stickerMaterials.D, 'dispose'),
      L: vi.spyOn(bundle.stickerMaterials.L, 'dispose'),
      B: vi.spyOn(bundle.stickerMaterials.B, 'dispose'),
    },
  };
}

function expectBundleDisposeCalls(
  spies: ReturnType<typeof spyOnBundleDisposals>,
  expectedCount: number,
): void {
  expect(spies.bodyGeometry).toHaveBeenCalledTimes(expectedCount);
  expect(spies.stickerGeometry).toHaveBeenCalledTimes(expectedCount);
  expect(spies.bodyMaterial).toHaveBeenCalledTimes(expectedCount);
  for (const face of FACES) {
    expect(spies.stickers[face]).toHaveBeenCalledTimes(expectedCount);
  }
}

function expectAllBundleResourcesDistinct(
  first: CubieResourceBundle,
  second: CubieResourceBundle,
): void {
  expect(second).not.toBe(first);
  expect(second.bodyGeometry).not.toBe(first.bodyGeometry);
  expect(second.stickerGeometry).not.toBe(first.stickerGeometry);
  expect(second.bodyMaterial).not.toBe(first.bodyMaterial);
  for (const face of FACES) {
    expect(second.stickerMaterials[face]).not.toBe(first.stickerMaterials[face]);
  }
}

function expectAllBundleResourcesIdentical(
  expected: CubieResourceBundle,
  actual: CubieResourceBundle,
): void {
  expect(actual.bodyGeometry).toBe(expected.bodyGeometry);
  expect(actual.stickerGeometry).toBe(expected.stickerGeometry);
  expect(actual.bodyMaterial).toBe(expected.bodyMaterial);
  for (const face of FACES) {
    expect(actual.stickerMaterials[face]).toBe(expected.stickerMaterials[face]);
  }
}

function expectIsDefined<T>(value: T | null | undefined, label: string): T {
  if (value === null || value === undefined) {
    throw new Error(`Expected ${label} to be defined`);
  }
  return value;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('T1: WCA Studio Palette & Satin Polymer Material Treatments', () => {
  it('matches exact WCA studio hex strings and src/core color constants', () => {
    expect(STUDIO_WCA_PALETTE).toEqual(EXPECTED_WCA_PALETTE);
    expect(STUDIO_WCA_PALETTE).toEqual(WCA_STICKER_COLORS);
    for (const face of FACES) {
      expect(STUDIO_WCA_PALETTE[face]).toBe(EXPECTED_WCA_PALETTE[face]);
      expect(STUDIO_WCA_PALETTE[face]).toBe(WCA_STICKER_COLORS[face]);
    }

    expect(STUDIO_BODY_HEX).toBe('#181A1F');
    expect(STUDIO_BODY_HEX).toBe(CUBIE_BODY_COLOR);
  });

  it('defines satin polymer roughness, metalness, and envMapIntensity treatments', () => {
    expectTypeOf(BODY_MATERIAL_TREATMENT).toExtend<MaterialTreatment>();
    expect(BODY_MATERIAL_TREATMENT).toEqual({
      color: '#181A1F',
      roughness: 0.42,
      metalness: 0.08,
      envMapIntensity: 0.9,
    });

    for (const face of FACES) {
      const treatment = STICKER_MATERIAL_TREATMENTS[face];
      expectTypeOf(treatment).toExtend<MaterialTreatment>();
      expect(treatment.color).toBe(STUDIO_WCA_PALETTE[face]);
      expect(treatment.metalness).toBe(0.02);
      expect(treatment.envMapIntensity).toBe(0.85);
      expect(treatment.roughness).toBe(face === 'U' ? 0.28 : 0.26);
    }
  });

  it('creates MeshStandardMaterial instances matching treatments and disposes cleanly', () => {
    const bodyMaterial = createCubieBodyMaterial();
    const bodyDisposeSpy = vi.spyOn(bodyMaterial, 'dispose');
    expect(bodyMaterial).toBeInstanceOf(MeshStandardMaterial);
    expect(toHexUpper(bodyMaterial.color)).toBe(BODY_MATERIAL_TREATMENT.color);
    expect(bodyMaterial.roughness).toBe(BODY_MATERIAL_TREATMENT.roughness);
    expect(bodyMaterial.metalness).toBe(BODY_MATERIAL_TREATMENT.metalness);
    expect(bodyMaterial.envMapIntensity).toBe(BODY_MATERIAL_TREATMENT.envMapIntensity);
    bodyMaterial.dispose();
    expect(bodyDisposeSpy).toHaveBeenCalledTimes(1);

    for (const face of FACES) {
      const treatment = STICKER_MATERIAL_TREATMENTS[face];
      const material = createStickerMaterial(face);
      const disposeSpy = vi.spyOn(material, 'dispose');
      expect(material).toBeInstanceOf(MeshStandardMaterial);
      expect(toHexUpper(material.color)).toBe(treatment.color);
      expect(material.roughness).toBe(treatment.roughness);
      expect(material.metalness).toBe(treatment.metalness);
      expect(material.envMapIntensity).toBe(treatment.envMapIntensity);
      material.dispose();
      expect(disposeSpy).toHaveBeenCalledTimes(1);
    }
  });
});

describe('T2: 27-Cubie Outward Sticker Descriptors & WCA Geometry Math', () => {
  it('lists 27 unique integer home positions matching src/core slot order and cubie IDs', () => {
    expect(CUBIE_SPACING).toBe(1);
    expect(ALL_CUBIE_HOME_POSITIONS).toHaveLength(27);

    const solvedTransforms = projectCubieTransforms(createSolvedCube());
    expect(solvedTransforms).toHaveLength(27);

    const seenKeys = new Set<string>();
    for (let i = 0; i < 27; i += 1) {
      const pos = expectIsDefined(
        ALL_CUBIE_HOME_POSITIONS[i],
        `ALL_CUBIE_HOME_POSITIONS[${String(i)}]`,
      );
      const transform = expectIsDefined(solvedTransforms[i], `solvedTransforms[${String(i)}]`);
      expectNoNegativeZeroTuple(pos, `ALL_CUBIE_HOME_POSITIONS[${String(i)}]`);

      for (const coord of pos) {
        expect(Number.isInteger(coord)).toBe(true);
        expect(coord).toBeGreaterThanOrEqual(-1);
        expect(coord).toBeLessThanOrEqual(1);
      }

      const [hx, hy, hz] = pos;
      expect(i).toBe((hx + 1) * 9 + (hy + 1) * 3 + (hz + 1));
      expect(pos).toEqual(transform.homePosition);
      expect(cubieIdFromHomePosition(pos)).toBe(transform.id);

      const key = `${String(hx)},${String(hy)},${String(hz)}`;
      expect(seenKeys.has(key)).toBe(false);
      seenKeys.add(key);
    }

    expect(seenKeys.size).toBe(27);
    expect(ALL_CUBIE_HOME_POSITIONS[13]).toEqual([0, 0, 0]);
  });

  it('classifies exactly 8 corners, 12 edges, 6 centers, and 1 core totaling 54 outward stickers', () => {
    const specs = getAllCubieGeometrySpecs();
    const solvedTransforms = projectCubieTransforms(createSolvedCube());
    expect(specs).toHaveLength(27);

    const kindCounts: Record<CubieKind, number> = {
      core: 0,
      center: 0,
      edge: 0,
      corner: 0,
    };
    const faceStickerCounts: Record<Face, number> = {
      U: 0,
      R: 0,
      F: 0,
      D: 0,
      L: 0,
      B: 0,
    };
    let totalStickers = 0;

    for (let i = 0; i < specs.length; i += 1) {
      const spec = expectIsDefined(specs[i], `specs[${String(i)}]`);
      const transform = expectIsDefined(solvedTransforms[i], `solvedTransforms[${String(i)}]`);
      expectTypeOf(spec).toExtend<CubieGeometrySpec>();

      expect(spec.id).toBe(transform.id);
      expect(spec.homePosition).toEqual(transform.homePosition);
      expectNoNegativeZeroTuple(spec.homePosition, `${spec.id}.homePosition`);
      expect(spec.kind).toBe(getCubieKind(spec.homePosition));
      expect(spec.stickers).toEqual(getCubieStickers(spec.homePosition));

      kindCounts[spec.kind] += 1;
      totalStickers += spec.stickers.length;

      const expectedStickerCount =
        spec.kind === 'core'
          ? 0
          : spec.kind === 'center'
            ? 1
            : spec.kind === 'edge'
              ? 2
              : 3;
      expect(spec.stickers).toHaveLength(expectedStickerCount);

      if (spec.kind === 'core') {
        expect(spec.homePosition).toEqual([0, 0, 0]);
      }

      for (const sticker of spec.stickers) {
        faceStickerCounts[sticker.face] += 1;
      }
    }

    expect(kindCounts).toEqual({
      corner: 8,
      edge: 12,
      center: 6,
      core: 1,
    });
    expect(totalStickers).toBe(54);
    expect(faceStickerCounts).toEqual({
      U: 9,
      R: 9,
      F: 9,
      D: 9,
      L: 9,
      B: 9,
    });
  });

  it('produces exact outward normals, Euler rotations, offsets, FACES ordering, and zero -0 values', () => {
    const plusZ = new Vector3(0, 0, 1);
    const euler = new Euler();
    const rotated = new Vector3();

    const specs = getAllCubieGeometrySpecs();
    for (const spec of specs) {
      let lastFaceIndex = -1;
      for (const sticker of spec.stickers) {
        expectTypeOf(sticker).toExtend<StickerDescriptor>();
        const faceIndex = FACES.indexOf(sticker.face);
        expect(faceIndex).toBeGreaterThan(lastFaceIndex);
        lastFaceIndex = faceIndex;

        const expectedNormal = FACE_NORMALS[sticker.face];
        expect(sticker.color).toBe(STUDIO_WCA_PALETTE[sticker.face]);
        expect(sticker.normal).toEqual(expectedNormal);

        const expectedPosition: Vec3Tuple = [
          normalizeZero(expectedNormal[0] * STICKER_OFFSET),
          normalizeZero(expectedNormal[1] * STICKER_OFFSET),
          normalizeZero(expectedNormal[2] * STICKER_OFFSET),
        ];
        expect(sticker.position).toEqual(expectedPosition);

        expectNoNegativeZeroTuple(sticker.normal, `${spec.id}.${sticker.face}.normal`);
        expectNoNegativeZeroTuple(sticker.position, `${spec.id}.${sticker.face}.position`);
        expectNoNegativeZeroTuple(sticker.rotation, `${spec.id}.${sticker.face}.rotation`);

        euler.set(sticker.rotation[0], sticker.rotation[1], sticker.rotation[2], 'XYZ');
        rotated.copy(plusZ).applyEuler(euler);

        expect(Math.abs(rotated.x - expectedNormal[0])).toBeLessThan(NORMAL_EPSILON);
        expect(Math.abs(rotated.y - expectedNormal[1])).toBeLessThan(NORMAL_EPSILON);
        expect(Math.abs(rotated.z - expectedNormal[2])).toBeLessThan(NORMAL_EPSILON);
      }
    }
  });

  it('enforces geometric clearance invariants preventing Z-fighting and bevel overhang', () => {
    expect(CUBIE_SIZE).toBe(0.96);
    expect(CUBIE_BEVEL_RADIUS).toBe(0.08);
    expect(CUBIE_BEVEL_SEGMENTS).toBe(4);
    expect(STICKER_SIZE).toBe(0.78);
    expect(STICKER_CORNER_RADIUS).toBe(0.1);
    expect(STICKER_CURVE_SEGMENTS).toBe(6);
    expect(STICKER_SURFACE_EPSILON).toBe(0.002);
    expect(STICKER_OFFSET).toBeCloseTo(CUBIE_SIZE / 2 + STICKER_SURFACE_EPSILON, 12);

    expect(STICKER_OFFSET).toBeGreaterThan(CUBIE_SIZE / 2);
    const flatPlateauExtent = CUBIE_SIZE - 2 * CUBIE_BEVEL_RADIUS;
    expect(STICKER_SIZE).toBeLessThanOrEqual(flatPlateauExtent);
    expect(STICKER_CORNER_RADIUS * 2).toBeLessThan(STICKER_SIZE);
  });

  it('throws RangeError for out-of-range or non-integer home coordinates', () => {
    const invalidPositions: readonly Vec3Tuple[] = [
      [2, 0, 0],
      [0, -2, 0],
      [0, 0, 2],
      [0.5, 0, 0],
      [0, -0.25, 0],
      [Number.NaN, 0, 0],
      [0, Number.POSITIVE_INFINITY, 0],
      [0, 0, Number.NEGATIVE_INFINITY],
    ];

    for (const badPos of invalidPositions) {
      expect(() => getCubieKind(badPos)).toThrow(RangeError);
      expect(() => getCubieStickers(badPos)).toThrow(RangeError);
    }
  });

  it('creates valid centered cubie body and sticker BufferGeometry instances that dispose cleanly', () => {
    const bodyGeometry = createCubieBodyGeometry();
    const bodyDisposeSpy = vi.spyOn(bodyGeometry, 'dispose');
    expect(bodyGeometry).toBeInstanceOf(BufferGeometry);
    const bodyPosAttr = bodyGeometry.getAttribute('position');
    expect(bodyPosAttr.count).toBeGreaterThan(0);

    bodyGeometry.computeBoundingBox();
    const bodyBox = expectIsDefined(bodyGeometry.boundingBox, 'bodyGeometry.boundingBox');
    const halfBody = CUBIE_SIZE / 2;
    expect(Math.abs(bodyBox.min.x + halfBody)).toBeLessThan(GEOMETRY_EXTENT_EPSILON);
    expect(Math.abs(bodyBox.max.x - halfBody)).toBeLessThan(GEOMETRY_EXTENT_EPSILON);
    expect(Math.abs(bodyBox.min.y + halfBody)).toBeLessThan(GEOMETRY_EXTENT_EPSILON);
    expect(Math.abs(bodyBox.max.y - halfBody)).toBeLessThan(GEOMETRY_EXTENT_EPSILON);
    expect(Math.abs(bodyBox.min.z + halfBody)).toBeLessThan(GEOMETRY_EXTENT_EPSILON);
    expect(Math.abs(bodyBox.max.z - halfBody)).toBeLessThan(GEOMETRY_EXTENT_EPSILON);
    bodyGeometry.dispose();
    expect(bodyDisposeSpy).toHaveBeenCalledTimes(1);

    const stickerGeometry = createStickerGeometry();
    const stickerDisposeSpy = vi.spyOn(stickerGeometry, 'dispose');
    expect(stickerGeometry).toBeInstanceOf(BufferGeometry);
    const stickerPosAttr = stickerGeometry.getAttribute('position');
    expect(stickerPosAttr.count).toBeGreaterThan(0);

    stickerGeometry.computeBoundingBox();
    const stickerBox = expectIsDefined(stickerGeometry.boundingBox, 'stickerGeometry.boundingBox');
    const halfSticker = STICKER_SIZE / 2;
    expect(Math.abs(stickerBox.min.x + halfSticker)).toBeLessThan(GEOMETRY_EXTENT_EPSILON);
    expect(Math.abs(stickerBox.max.x - halfSticker)).toBeLessThan(GEOMETRY_EXTENT_EPSILON);
    expect(Math.abs(stickerBox.min.y + halfSticker)).toBeLessThan(GEOMETRY_EXTENT_EPSILON);
    expect(Math.abs(stickerBox.max.y - halfSticker)).toBeLessThan(GEOMETRY_EXTENT_EPSILON);
    expect(Math.abs(stickerBox.min.z)).toBeLessThan(GEOMETRY_EXTENT_EPSILON);
    expect(Math.abs(stickerBox.max.z)).toBeLessThan(GEOMETRY_EXTENT_EPSILON);
    stickerGeometry.dispose();
    expect(stickerDisposeSpy).toHaveBeenCalledTimes(1);
  });
});

describe('T3: Studio Theme Presets & Radial Cyclorama Backdrop (Dark / Light)', () => {
  it('uses percentage shadow mode across constant and both presets', () => {
    expectTypeOf(STUDIO_SHADOW_MODE).toExtend<StudioShadowMode>();
    expect(STUDIO_SHADOW_MODE).toBe('percentage');
    expect(STUDIO_THEME_PRESETS.dark.shadowMode).toBe('percentage');
    expect(STUDIO_THEME_PRESETS.light.shadowMode).toBe('percentage');
    expect(getStudioThemePreset('dark')).toBe(STUDIO_THEME_PRESETS.dark);
    expect(getStudioThemePreset('light')).toBe(STUDIO_THEME_PRESETS.light);
  });

  it('defines calibrated dark and cool-mineral light cyclorama presets', () => {
    const light = STUDIO_THEME_PRESETS.light;
    expectTypeOf(light).toExtend<StudioThemePreset>();
    expect(light.theme).toBe('light');
    expect(light.backdropCenter).toBe('#F3F6FB');
    expect(light.backdropMid).toBe('#E6EBF4');
    expect(light.backdropOuter).toBe('#D7DFEC');
    expect(light.backdropCenter.toUpperCase()).not.toBe('#FFFFFF');
    expect(light.groundShadowOpacity).toBe(0.22);

    const dark = STUDIO_THEME_PRESETS.dark;
    expectTypeOf(dark).toExtend<StudioThemePreset>();
    expect(dark.theme).toBe('dark');
    expect(dark.backdropCenter).toBe('#232939');
    expect(dark.backdropMid).toBe('#181C26');
    expect(dark.backdropOuter).toBe('#111318');
    expect(dark.rimLight.position).toEqual([-6, 5.5, -5.5]);
    expect(dark.groundShadowOpacity).toBe(0.42);
  });

  it('formats radial-gradient CSS backdrop strings containing all three hex stops', () => {
    const themes: readonly StudioTheme[] = ['dark', 'light'];
    for (const theme of themes) {
      const preset = getStudioThemePreset(theme);
      const css = getStudioBackdropCss(theme);
      expect(css).toMatch(/^radial-gradient\(/);
      const centerIdx = css.indexOf(preset.backdropCenter);
      const midIdx = css.indexOf(preset.backdropMid);
      const outerIdx = css.indexOf(preset.backdropOuter);
      expect(centerIdx).toBeGreaterThan(-1);
      expect(midIdx).toBeGreaterThan(centerIdx);
      expect(outerIdx).toBeGreaterThan(midIdx);
    }
  });

  it('defines positive lighting intensities, valid colors, and bounded shadow opacity', () => {
    const themes: readonly StudioTheme[] = ['dark', 'light'];
    for (const theme of themes) {
      const preset = getStudioThemePreset(theme);
      expect(Number.isFinite(preset.ambientIntensity)).toBe(true);
      expect(preset.ambientIntensity).toBeGreaterThan(0);
      expect(Number.isFinite(preset.hemisphereIntensity)).toBe(true);
      expect(preset.hemisphereIntensity).toBeGreaterThan(0);
      expect(Number.isFinite(preset.environmentIntensity)).toBe(true);
      expect(preset.environmentIntensity).toBeGreaterThan(0);
      expect(preset.groundShadowOpacity).toBeGreaterThan(0);
      expect(preset.groundShadowOpacity).toBeLessThan(1);

      expect(preset.ambientColor).toMatch(HEX_COLOR_PATTERN);
      expect(preset.hemisphereSkyColor).toMatch(HEX_COLOR_PATTERN);
      expect(preset.hemisphereGroundColor).toMatch(HEX_COLOR_PATTERN);
      expect(preset.groundShadowColor).toMatch(HEX_COLOR_PATTERN);

      const lights: readonly StudioLightSpec[] = [
        preset.keyLight,
        preset.rimLight,
        preset.fillLight,
      ];
      for (const light of lights) {
        expect(Number.isFinite(light.intensity)).toBe(true);
        expect(light.intensity).toBeGreaterThan(0);
        expect(light.color).toMatch(HEX_COLOR_PATTERN);
        expectNoNegativeZeroTuple(light.position, `${theme}.light.position`);
      }
    }
  });
});

describe('T4: Shared Geometry/Material Pool Lifecycle & React 19 StrictMode Safety', () => {
  it('allocates and disposes all 9 GPU resources via direct bundle helpers', () => {
    const bundle = createCubieResourceBundle();
    const spies = spyOnBundleDisposals(bundle);

    expect(bundle.bodyGeometry).toBeInstanceOf(BufferGeometry);
    expect(bundle.stickerGeometry).toBeInstanceOf(BufferGeometry);
    expect(bundle.bodyMaterial).toBeInstanceOf(MeshStandardMaterial);

    const uniqueMaterials = new Set<MeshStandardMaterial>([bundle.bodyMaterial]);
    for (const face of FACES) {
      const mat = bundle.stickerMaterials[face];
      expect(mat).toBeInstanceOf(MeshStandardMaterial);
      uniqueMaterials.add(mat);
    }
    expect(uniqueMaterials.size).toBe(7);

    disposeCubieResourceBundle(bundle);
    expectBundleDisposeCalls(spies, 1);
  });

  it('starts empty, shares one bundle across 27 leases, disposes once on 27th release, and ignores extra releases', () => {
    const pool = createCubieResourcePool();
    expectTypeOf(pool).toExtend<CubieResourcePool>();

    expect(pool.getSnapshot()).toBeNull();
    expect(pool.getRefCount()).toBe(0);
    expect(pool.getDisposalCount()).toBe(0);

    const acquired: CubieResourceBundle[] = [];
    for (let i = 0; i < 27; i += 1) {
      acquired.push(pool.acquire());
    }

    const shared = expectIsDefined(acquired[0], 'acquired[0]');
    const spies = spyOnBundleDisposals(shared);
    expect(pool.getRefCount()).toBe(27);
    expect(pool.getDisposalCount()).toBe(0);
    expect(pool.getSnapshot()).toBe(shared);

    for (let i = 1; i < acquired.length; i += 1) {
      const lease = expectIsDefined(acquired[i], `acquired[${String(i)}]`);
      expectAllBundleResourcesIdentical(shared, lease);
    }

    // Releasing 26 of 27 keeps bundle live with zero disposals
    for (let i = 0; i < 26; i += 1) {
      pool.release();
    }
    expect(pool.getRefCount()).toBe(1);
    expect(pool.getDisposalCount()).toBe(0);
    expect(pool.getSnapshot()).toBe(shared);
    expectBundleDisposeCalls(spies, 0);

    // 27th release disposes all 9 resources exactly once
    pool.release();
    expect(pool.getRefCount()).toBe(0);
    expect(pool.getDisposalCount()).toBe(1);
    expect(pool.getSnapshot()).toBeNull();
    expectBundleDisposeCalls(spies, 1);

    // Extra release when refCount === 0 is a safe no-op
    pool.release();
    pool.release();
    expect(pool.getRefCount()).toBe(0);
    expect(pool.getDisposalCount()).toBe(1);
    expect(pool.getSnapshot()).toBeNull();
    expectBundleDisposeCalls(spies, 1);
  });

  it('allocates fresh distinct resources on StrictMode double-mount re-acquisition', () => {
    const pool = createCubieResourcePool();

    const firstBundle = pool.acquire();
    const firstSpies = spyOnBundleDisposals(firstBundle);
    expect(pool.getRefCount()).toBe(1);

    pool.release();
    expect(pool.getRefCount()).toBe(0);
    expect(pool.getDisposalCount()).toBe(1);
    expect(pool.getSnapshot()).toBeNull();
    expectBundleDisposeCalls(firstSpies, 1);

    const secondBundle = pool.acquire();
    const secondSpies = spyOnBundleDisposals(secondBundle);
    expect(pool.getRefCount()).toBe(1);
    expect(pool.getDisposalCount()).toBe(1);
    expect(pool.getSnapshot()).toBe(secondBundle);
    expectAllBundleResourcesDistinct(firstBundle, secondBundle);
    expectBundleDisposeCalls(secondSpies, 0);

    pool.release();
    expect(pool.getDisposalCount()).toBe(2);
    expect(pool.getSnapshot()).toBeNull();
    expectBundleDisposeCalls(secondSpies, 1);
  });

  it('manages subscribe/unsubscribe idempotently and allocates a fresh bundle on re-subscribe', () => {
    const pool = createCubieResourcePool();
    const listenerA = vi.fn<() => void>();
    const listenerB = vi.fn<() => void>();

    const unsubscribeA = pool.subscribe(listenerA);
    const firstBundle = expectIsDefined(pool.getSnapshot(), 'first subscribed bundle');
    const firstSpies = spyOnBundleDisposals(firstBundle);
    expect(pool.getRefCount()).toBe(1);
    expect(listenerA).not.toHaveBeenCalled();

    const unsubscribeB = pool.subscribe(listenerB);
    expect(pool.getRefCount()).toBe(2);
    expect(pool.getSnapshot()).toBe(firstBundle);
    expect(listenerA).not.toHaveBeenCalled();
    expect(listenerB).not.toHaveBeenCalled();

    // Double unsubscribe on A must only release once, leaving B's lease intact
    unsubscribeA();
    unsubscribeA();
    expect(pool.getRefCount()).toBe(1);
    expect(pool.getDisposalCount()).toBe(0);
    expect(pool.getSnapshot()).toBe(firstBundle);
    expectBundleDisposeCalls(firstSpies, 0);

    // Final unsubscribe disposes the bundle
    unsubscribeB();
    unsubscribeB();
    expect(pool.getRefCount()).toBe(0);
    expect(pool.getDisposalCount()).toBe(1);
    expect(pool.getSnapshot()).toBeNull();
    expectBundleDisposeCalls(firstSpies, 1);

    // Re-subscribing after full disposal allocates a fresh distinct live bundle
    const resubscribedListener = vi.fn<() => void>();
    const unsubscribeResub = pool.subscribe(resubscribedListener);
    const secondBundle = expectIsDefined(pool.getSnapshot(), 'second subscribed bundle');
    expect(pool.getRefCount()).toBe(1);
    expectAllBundleResourcesDistinct(firstBundle, secondBundle);
    expect(resubscribedListener).not.toHaveBeenCalled();

    // Unsubscribing disposes the re-subscribed bundle cleanly
    unsubscribeResub();
    expect(pool.getRefCount()).toBe(0);
    expect(pool.getSnapshot()).toBeNull();
    expect(pool.getDisposalCount()).toBe(2);
  });

  it('exposes singleton default pool helpers that leave no residual leases after release', () => {
    const defaultPoolA = getDefaultCubieResourcePool();
    const defaultPoolB = getDefaultCubieResourcePool();
    expect(defaultPoolA).toBe(defaultPoolB);

    const baselineRefCount = defaultPoolA.getRefCount();
    const baselineSnapshot = getCubieResourcesSnapshot();
    const listener = vi.fn<() => void>();
    let unsubscribe: (() => void) | undefined;

    try {
      const acquired = acquireCubieResources();
      expect(getCubieResourcesSnapshot()).toBe(acquired);
      expect(defaultPoolA.getRefCount()).toBe(baselineRefCount + 1);

      unsubscribe = subscribeCubieResources(listener);
      expect(defaultPoolA.getRefCount()).toBe(baselineRefCount + 2);

      unsubscribe();
      unsubscribe = undefined;
      expect(defaultPoolA.getRefCount()).toBe(baselineRefCount + 1);
    } finally {
      if (unsubscribe !== undefined) {
        unsubscribe();
      }
      releaseCubieResources();
    }

    expect(defaultPoolA.getRefCount()).toBe(baselineRefCount);
    expect(getCubieResourcesSnapshot()).toBe(baselineSnapshot);
  });
});

describe('T5: Node-Safe Scene Component Module Contract (No WebGL/jsdom Mount)', () => {
  it('loads scene component modules cleanly in Node without DOM or WebGL globals', () => {
    expect(typeof document).toBe('undefined');
    expect(typeof window).toBe('undefined');
    expect(typeof WebGLRenderingContext).toBe('undefined');
    expect(STUDIO_ENVIRONMENT_SHADOW_MODE).toBe('percentage');
    expect(STUDIO_ENVIRONMENT_SHADOW_MODE).toBe(STUDIO_SHADOW_MODE);
  });

  it('exports React.memo CubieMesh and StudioEnvironment components with expected displayNames', () => {
    expect(typeof CubieMesh).toBe('object');
    expect(CubieMesh).not.toBeNull();
    expect(Reflect.get(CubieMesh, '$$typeof')).toBe(REACT_MEMO_SYMBOL);
    expect(CubieMesh.displayName).toBe('CubieMesh');

    expect(typeof StudioEnvironment).toBe('object');
    expect(StudioEnvironment).not.toBeNull();
    expect(Reflect.get(StudioEnvironment, '$$typeof')).toBe(REACT_MEMO_SYMBOL);
    expect(StudioEnvironment.displayName).toBe('StudioEnvironment');

    expectTypeOf<CubieMeshProps>().toExtend<{
      readonly homePosition: Vec3Tuple;
    }>();
    expectTypeOf<StudioEnvironmentProps>().toExtend<{
      readonly theme: StudioTheme;
    }>();
  });
});

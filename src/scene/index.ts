export type {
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
} from './materials';

export {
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
} from './materials';

export type { CubieMeshProps } from './CubieMesh';
export { CubieMesh } from './CubieMesh';

export type { StudioEnvironmentProps } from './StudioEnvironment';
export {
  STUDIO_ENVIRONMENT_SHADOW_MODE,
  StudioEnvironment,
} from './StudioEnvironment';

export type {
  CubieTransformDriftReport,
  MoveRotationSpec,
  PositionLike,
  QuaternionLike,
  SnappedCubiePose,
} from './pivotMath';

export {
  applyPivotRotationToPose,
  finalizeCubieObjectSnap,
  finalizeCubieSnap,
  getMoveRotationSpec,
  measureCubieTransformDrift,
  OCTAHEDRAL_QUATERNIONS,
  quaternionDotError,
  selectSliceCubieIndicesInto,
  selectSliceCubies,
  setPivotRotationAngle,
  simulatePivotMove,
  SLICE_LAYER_EPSILON,
  snapGridCoordinate,
  snapPositionToGrid,
  snapQuaternionToOctahedral,
} from './pivotMath';

export type {
  FramedOrbitControls,
  FrustumViewOffsetCamera,
  PivotSyncState,
  ResettableCamera,
  ResettableOrbitControls,
  ResponsiveZoomState,
  StepPivotSyncFrameParams,
  Vector3ReadableSettable,
  Vector3Settable,
} from './sceneSync';
export {
  applyResponsiveCameraFraming,
  attachSliceToPivot,
  clearCameraViewOffset,
  createPivotSyncState,
  createResponsiveZoomState,
  detachPivotChildrenToRoot,
  getEnvironmentBakeKey,
  MANUAL_ZOOM_EPSILON,
  recordControlsDistanceChange,
  rehydrateAllCubies,
  resetOrbitCamera,
  resetResponsiveZoomState,
  stepPivotSyncFrame,
  syncZoomTrackerAspectClass,
} from './sceneSync';

export type { PivotAnimatorProps } from './PivotAnimator';
export { MAX_FRAME_DELTA_MS, PivotAnimator } from './PivotAnimator';

export type {
  ResponsiveCameraFraming,
  ViewportAspectClass,
  ViewportStageInsets,
} from './viewportConfig';
export {
  CAMERA_MAX_DISTANCE,
  CAMERA_MIN_DISTANCE,
  classifyViewportAspect,
  computeResponsiveCameraFraming,
  CUBE_BOUNDING_RADIUS,
  CUBE_HALF_EXTENT,
  DEFAULT_CAMERA_FOV,
  DEFAULT_CAMERA_POSITION,
  DEFAULT_CAMERA_TARGET,
  DEFAULT_VIEWPORT_ARIA_LABEL,
  ORBIT_DAMPING_FACTOR,
  RESPONSIVE_FILL_HEIGHT,
  RESPONSIVE_FILL_WIDTH,
  ZERO_STAGE_INSETS,
} from './viewportConfig';

export type { CubeViewportHandle, CubeViewportProps } from './CubeViewport';
export { CubeViewport } from './CubeViewport';

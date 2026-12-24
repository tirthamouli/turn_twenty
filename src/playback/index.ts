export type {
  ActiveAnimation,
  ApplyScrambleOptions,
  LoadSolutionOptions,
  MoveSource,
  PlaybackControllerOptions,
  PlaybackListener,
  PlaybackSnapshot,
  PlaybackState,
  PlaybackStatus,
  QueuedMove,
  RescaledAnimationTiming,
  SpeedPreset,
} from './types';

export {
  BASE_QUARTER_TURN_MS,
  DEFAULT_SPEED_MULTIPLIER,
  DOUBLE_TURN_MULTIPLIER,
  evaluateEasing,
  getMoveDurationMs,
  getQuarterTurnDurationMs,
  isDoubleTurn,
  isInstantSpeed,
  isLinearEasing,
  LINEAR_EASING_THRESHOLD,
  MAX_FINITE_SPEED_MULTIPLIER,
  MIN_SPEED_MULTIPLIER,
  normalizeSpeedMultiplier,
  rescaleActiveAnimationDuration,
  SPEED_PRESETS,
} from './speed';

export { createPlaybackController, PlaybackController } from './controller';

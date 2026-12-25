export {
  attachKeyboardShortcuts,
  DEV_KEY_TO_FACE,
  FACE_TO_DEV_KEY,
  FACE_TO_PLAIN_KEY,
  isEditableTarget,
  isSpaceInteractiveTarget,
  PLAIN_KEY_TO_FACE,
  resolveKeyboardAction,
} from './keyboard';
export type {
  KeyboardAction,
  KeyboardActionHandler,
  KeyboardContext,
  KeyboardEventLike,
  KeyboardTargetLike,
} from './keyboard';

export {
  OPTIMAL_SOFT_TIMEOUT_MS,
  STORAGE_KEY_DEV_MODE,
  STORAGE_KEY_THEME,
  STORAGE_KEY_TOUR_DONE,
  THEME_SURFACE_COLORS,
  useStudioState,
} from './useStudioState';
export type {
  CustomInputResult,
  PlaybackFocusState,
  StudioBanner,
  StudioState,
  ThemeMode,
  TourStep,
  UseStudioStateOptions,
} from './useStudioState';

export { StudioHeader } from './StudioHeader';
export type { StudioHeaderProps } from './StudioHeader';

export { StatusBanner } from './StatusBanner';
export type { StatusBannerProps } from './StatusBanner';

export { ScrambleSplitButton } from './ScrambleSplitButton';
export type { ScrambleSplitButtonProps } from './ScrambleSplitButton';

export { CustomNotationDialog } from './CustomNotationDialog';
export type { CustomNotationDialogProps } from './CustomNotationDialog';

export { M3ExpressiveLoader, M3ExpressiveProgress } from './M3ExpressiveProgress';
export type {
  M3ExpressiveLoaderProps,
  M3ExpressiveProgressProps,
} from './M3ExpressiveProgress';

export { StageActionBar, StageTelemetryPill } from './StageActionBar';
export type {
  StageActionBarProps,
  StageTelemetryPillProps,
} from './StageActionBar';

export {
  MOVE_STRIP_DRAG_THRESHOLD_PX,
  MOVE_STRIP_NUDGE_PX,
  MovePillStrip,
} from './MovePillStrip';
export type { MovePillStripProps } from './MovePillStrip';

export { SPEED_SLIDER_STEP, SpeedController } from './SpeedController';
export type { SpeedControllerProps } from './SpeedController';

export { SimulationToolbar } from './SimulationToolbar';
export type { SimulationToolbarProps } from './SimulationToolbar';

export { FocusPlaybackPill } from './FocusPlaybackPill';
export type { FocusPlaybackPillProps } from './FocusPlaybackPill';

export { ManualTurningPad } from './ManualTurningPad';
export type { ManualTurningPadProps } from './ManualTurningPad';

export { ComparisonCard } from './ComparisonCard';
export type { ComparisonCardProps } from './ComparisonCard';

export { DevDiagnosticsCard } from './DevDiagnosticsCard';
export type { DevDiagnosticsCardProps } from './DevDiagnosticsCard';

export { ControlDock } from './ControlDock';
export type { ControlDockProps } from './ControlDock';

export { OnboardingTour, TOUR_STEP_COUNT } from './OnboardingTour';
export type { OnboardingTourProps } from './OnboardingTour';

export { useDialogFocusTrap } from './useDialogFocusTrap';
export type { UseDialogFocusTrapOptions } from './useDialogFocusTrap';

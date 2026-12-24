import { useId } from 'react';
import type { ChangeEvent, ReactElement } from 'react';
import {
  MAX_FINITE_SPEED_MULTIPLIER,
  MIN_SPEED_MULTIPLIER,
  SPEED_PRESETS,
} from '../playback';

export const SPEED_SLIDER_STEP = 0.25;

function clampFiniteSpeed(speed: number): number {
  if (!Number.isFinite(speed)) {
    return MAX_FINITE_SPEED_MULTIPLIER;
  }
  return Math.max(MIN_SPEED_MULTIPLIER, Math.min(MAX_FINITE_SPEED_MULTIPLIER, speed));
}

function formatSpeedLabel(speed: number): string {
  if (!Number.isFinite(speed)) {
    return 'Instant';
  }
  return `${String(Number(clampFiniteSpeed(speed).toFixed(2)))}x`;
}

function isPresetSelected(speedMultiplier: number, presetMultiplier: number): boolean {
  if (!Number.isFinite(speedMultiplier) && !Number.isFinite(presetMultiplier)) {
    return true;
  }
  if (!Number.isFinite(speedMultiplier) || !Number.isFinite(presetMultiplier)) {
    return false;
  }
  return Math.abs(clampFiniteSpeed(speedMultiplier) - presetMultiplier) < 1e-6;
}

export interface SpeedControllerProps {
  readonly speedMultiplier: number;
  readonly disabled?: boolean | undefined;
  readonly onSpeedChange: (multiplier: number) => void;
}

export function SpeedController({
  speedMultiplier,
  disabled = false,
  onSpeedChange,
}: SpeedControllerProps): ReactElement {
  const sliderId = useId();
  const isInstant = !Number.isFinite(speedMultiplier);
  const sliderValue = isInstant
    ? MAX_FINITE_SPEED_MULTIPLIER
    : clampFiniteSpeed(speedMultiplier);
  const displayLabel = formatSpeedLabel(speedMultiplier);

  const handleSliderChange = (event: ChangeEvent<HTMLInputElement>): void => {
    const parsed = Number.parseFloat(event.target.value);
    if (Number.isFinite(parsed)) {
      onSpeedChange(clampFiniteSpeed(parsed));
    }
  };

  return (
    <div
      data-testid="speed-controller"
      className="flex flex-wrap items-center gap-2"
    >
      <div className="flex items-center gap-2">
        <label htmlFor={sliderId} className="sr-only">
          Playback speed
        </label>
        <input
          id={sliderId}
          type="range"
          min={MIN_SPEED_MULTIPLIER}
          max={MAX_FINITE_SPEED_MULTIPLIER}
          step={SPEED_SLIDER_STEP}
          value={sliderValue}
          aria-valuetext={displayLabel}
          disabled={disabled}
          onChange={handleSliderChange}
          className="speed-range w-24 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50 sm:w-28"
        />
        <span
          data-testid="speed-readout"
          className="min-w-[3.5rem] text-center font-mono text-xs font-semibold tabular-nums text-on-surface"
        >
          {displayLabel}
        </span>
      </div>

      <div
        role="group"
        aria-label="Speed presets"
        className="flex flex-wrap items-center gap-1.5"
      >
        {SPEED_PRESETS.map((preset) => {
          const isSelected = isPresetSelected(speedMultiplier, preset.multiplier);
          return (
            <button
              key={preset.label}
              type="button"
              aria-pressed={isSelected}
              disabled={disabled}
              onClick={() => {
                onSpeedChange(preset.multiplier);
              }}
              className={`hit-target-48 inline-flex min-h-7 items-center justify-center border-[1.5px] px-2.5 font-mono text-xs font-semibold tabular-nums transition-[border-radius,background-color,border-color,color] duration-150 ease-[var(--ease-spatial-fast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer ${
                isSelected
                  ? 'rounded-full border-primary bg-primary-container text-on-primary-container'
                  : 'rounded-[10px] border-outline bg-surface-container-high text-on-surface hover:bg-surface-container-highest'
              }`}
            >
              {preset.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

import type { ReactElement } from 'react';
import { ChevronUp, Pause } from 'lucide-react';
import type { Move } from '../core';
import {
  MAX_FINITE_SPEED_MULTIPLIER,
  MIN_SPEED_MULTIPLIER,
  SPEED_PRESETS,
} from '../playback';

export interface FocusPlaybackPillProps {
  readonly moves: readonly Move[];
  readonly cursorIndex: number;
  readonly speedMultiplier: number;
  readonly onPause: () => void;
  readonly onSpeedChange: (multiplier: number) => void;
  readonly onExpandControls: () => void;
}

function formatFocusSpeedLabel(speed: number): string {
  if (!Number.isFinite(speed)) {
    return 'Instant';
  }
  const clamped = Math.max(
    MIN_SPEED_MULTIPLIER,
    Math.min(MAX_FINITE_SPEED_MULTIPLIER, speed),
  );
  return `${String(Number(clamped.toFixed(2)))}x`;
}

function getNextSpeedMultiplier(currentSpeed: number): number {
  const currentIndex = SPEED_PRESETS.findIndex((preset) => {
    if (!Number.isFinite(currentSpeed) && !Number.isFinite(preset.multiplier)) {
      return true;
    }
    if (!Number.isFinite(currentSpeed) || !Number.isFinite(preset.multiplier)) {
      return false;
    }
    return Math.abs(currentSpeed - preset.multiplier) < 1e-6;
  });

  if (currentIndex >= 0) {
    const nextPreset = SPEED_PRESETS[(currentIndex + 1) % SPEED_PRESETS.length];
    return nextPreset?.multiplier ?? SPEED_PRESETS[0]?.multiplier ?? 1;
  }

  const nextHigher = SPEED_PRESETS.find(
    (preset) => !Number.isFinite(preset.multiplier) || preset.multiplier > currentSpeed,
  );
  return nextHigher?.multiplier ?? SPEED_PRESETS[0]?.multiplier ?? 1;
}

export function FocusPlaybackPill({
  moves,
  cursorIndex,
  speedMultiplier,
  onPause,
  onSpeedChange,
  onExpandControls,
}: FocusPlaybackPillProps): ReactElement {
  const clampedCursor = Math.max(0, Math.min(cursorIndex, moves.length));
  const displayMove =
    (clampedCursor > 0 ? moves[clampedCursor - 1] : moves[0]) ?? '—';
  const speedLabel = formatFocusSpeedLabel(speedMultiplier);

  return (
    <div className="fixed inset-x-0 bottom-[max(14px,env(safe-area-inset-bottom))] z-20 flex justify-center px-3 pointer-events-none">
      <div
        data-testid="focus-playback-pill"
        className="pointer-events-auto inline-flex min-h-[56px] max-w-[calc(100vw-24px)] items-center gap-2 rounded-full border-[1.5px] border-outline bg-surface-container/95 px-2 py-1 text-on-surface shadow-lg backdrop-blur-md"
      >
        <button
          type="button"
          data-testid="focus-pause-button"
          aria-label="Pause playback"
          title="Pause playback"
          onClick={onPause}
          className="inline-flex min-h-12 min-w-12 shrink-0 items-center justify-center rounded-[var(--radius-squircle)] border-[1.5px] border-primary bg-primary text-on-primary transition-opacity duration-150 ease-[var(--ease-effects)] hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary cursor-pointer"
        >
          <Pause className="h-5 w-5 fill-current" aria-hidden="true" />
        </button>

        <span
          data-testid="focus-move-readout"
          className="whitespace-nowrap px-1.5 font-mono text-xs font-semibold tabular-nums text-on-surface"
        >
          {`${displayMove} · ${String(clampedCursor)}/${String(moves.length)}`}
        </span>

        <button
          type="button"
          data-testid="focus-speed-button"
          aria-label={`Cycle playback speed (currently ${speedLabel})`}
          title={`Speed: ${speedLabel} (tap to cycle)`}
          onClick={() => {
            onSpeedChange(getNextSpeedMultiplier(speedMultiplier));
          }}
          className="inline-flex min-h-12 min-w-12 shrink-0 items-center justify-center rounded-full border-[1.5px] border-outline bg-surface-container-high px-3 font-mono text-xs font-semibold tabular-nums text-on-surface transition-colors duration-150 ease-[var(--ease-effects)] hover:bg-surface-container-highest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary cursor-pointer"
        >
          {speedLabel}
        </button>

        <button
          type="button"
          data-testid="focus-expand-controls"
          aria-label="Show playback controls"
          title="Show playback controls"
          onClick={onExpandControls}
          className="inline-flex min-h-12 shrink-0 items-center gap-1 whitespace-nowrap rounded-full border-[1.5px] border-outline bg-surface-container-high px-3 text-xs font-semibold text-on-surface transition-colors duration-150 ease-[var(--ease-effects)] hover:bg-surface-container-highest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary cursor-pointer"
        >
          <ChevronUp className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Controls</span>
        </button>
      </div>
    </div>
  );
}

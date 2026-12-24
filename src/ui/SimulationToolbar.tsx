import type { ReactElement } from 'react';
import { Pause, Play, RotateCcw, SkipBack, SkipForward } from 'lucide-react';
import type { Move } from '../core';
import type { PlaybackStatus } from '../playback';
import { MovePillStrip } from './MovePillStrip';
import { SpeedController } from './SpeedController';

export interface SimulationToolbarProps {
  readonly moves: readonly Move[];
  readonly cursorIndex: number;
  readonly status: PlaybackStatus;
  readonly speedMultiplier: number;
  readonly isSolving: boolean;
  readonly dockOpen?: boolean | undefined;
  readonly reducedMotion?: boolean | undefined;
  readonly onResetToScramble: () => void;
  readonly onStepBackward: () => void;
  readonly onTogglePlayback: () => void;
  readonly onStepForward: () => void;
  readonly onSpeedChange: (multiplier: number) => void;
  readonly onScrubTo: (index: number) => void;
}

export function SimulationToolbar({
  moves,
  cursorIndex,
  status,
  speedMultiplier,
  isSolving,
  dockOpen = false,
  reducedMotion,
  onResetToScramble,
  onStepBackward,
  onTogglePlayback,
  onStepForward,
  onSpeedChange,
  onScrubTo,
}: SimulationToolbarProps): ReactElement | null {
  if (moves.length === 0) {
    return null;
  }

  const isPlaying = status === 'playing';
  const clampedCursor = Math.max(0, Math.min(cursorIndex, moves.length));
  const atStart = clampedCursor <= 0;
  const atEnd = clampedCursor >= moves.length;

  return (
    <div
      className={`flex w-full justify-center pointer-events-none ${
        dockOpen ? 'xl:pr-[var(--stage-right-inset)]' : ''
      }`}
    >
      <section
        aria-label="Playback and move controls"
        data-testid="simulation-toolbar"
        data-locked={isSolving ? 'true' : 'false'}
        data-playback-status={status}
        aria-busy={isSolving}
        className="pointer-events-auto flex w-full max-w-[780px] flex-col gap-2.5 rounded-[var(--radius-toolbar)] border-[1.5px] border-outline bg-surface-container/95 px-4 py-3 text-on-surface shadow-lg backdrop-blur-md"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div
            role="group"
            aria-label="Playback transport"
            className="flex items-center gap-1.5"
          >
            <button
              type="button"
              aria-label="Reset to scramble"
              title="Reset to scramble"
              disabled={isSolving || atStart}
              onClick={onResetToScramble}
              className="inline-flex min-h-12 min-w-12 items-center justify-center rounded-full border-[1.5px] border-outline bg-surface-container-high text-on-surface transition-colors duration-150 ease-[var(--ease-effects)] hover:bg-surface-container-highest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
            >
              <RotateCcw className="h-5 w-5" aria-hidden="true" />
            </button>

            <button
              type="button"
              aria-label="Step back"
              title="Step back"
              disabled={isSolving || atStart}
              onClick={onStepBackward}
              className="inline-flex min-h-12 min-w-12 items-center justify-center rounded-full border-[1.5px] border-outline bg-surface-container-high text-on-surface transition-colors duration-150 ease-[var(--ease-effects)] hover:bg-surface-container-highest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
            >
              <SkipBack className="h-5 w-5" aria-hidden="true" />
            </button>

            <button
              type="button"
              data-testid="play-pause-button"
              data-morph-shape={isPlaying ? 'squircle' : 'circle'}
              aria-label={isPlaying ? 'Pause playback' : 'Play solution'}
              title={isPlaying ? 'Pause playback' : 'Play solution'}
              aria-pressed={isPlaying}
              disabled={isSolving}
              onClick={onTogglePlayback}
              className={`inline-flex min-h-12 min-w-12 items-center justify-center border-[1.5px] border-primary bg-primary text-on-primary transition-[border-radius,opacity] duration-200 ease-[var(--ease-spatial-fast)] hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer ${
                isPlaying ? 'rounded-[var(--radius-squircle)]' : 'rounded-full'
              }`}
            >
              {isPlaying ? (
                <Pause className="h-5 w-5 fill-current" aria-hidden="true" />
              ) : (
                <Play className="h-5 w-5 translate-x-[1px] fill-current" aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              aria-label="Step forward"
              title="Step forward"
              disabled={isSolving || atEnd}
              onClick={onStepForward}
              className="inline-flex min-h-12 min-w-12 items-center justify-center rounded-full border-[1.5px] border-outline bg-surface-container-high text-on-surface transition-colors duration-150 ease-[var(--ease-effects)] hover:bg-surface-container-highest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
            >
              <SkipForward className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>

          <SpeedController
            speedMultiplier={speedMultiplier}
            disabled={isSolving}
            onSpeedChange={onSpeedChange}
          />
        </div>

        <MovePillStrip
          moves={moves}
          cursorIndex={clampedCursor}
          disabled={isSolving}
          reducedMotion={reducedMotion}
          onScrubTo={onScrubTo}
        />
      </section>
    </div>
  );
}

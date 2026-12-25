import { useEffect, useId, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import { ChevronDown, Pause, Play, RotateCcw, SkipBack, SkipForward } from 'lucide-react';
import type { Move } from '../core';
import {
  MAX_FINITE_SPEED_MULTIPLIER,
  MIN_SPEED_MULTIPLIER,
} from '../playback';
import type { PlaybackStatus } from '../playback';
import { MovePillStrip } from './MovePillStrip';
import { SpeedController } from './SpeedController';

function formatTriggerSpeedLabel(speed: number): string {
  if (!Number.isFinite(speed)) {
    return 'Instant';
  }
  const clamped = Math.max(
    MIN_SPEED_MULTIPLIER,
    Math.min(MAX_FINITE_SPEED_MULTIPLIER, speed),
  );
  return `${String(Number(clamped.toFixed(2)))}x`;
}

export interface SimulationToolbarProps {
  readonly moves: readonly Move[];
  readonly cursorIndex: number;
  readonly status: PlaybackStatus;
  readonly speedMultiplier: number;
  readonly isSolving: boolean;
  readonly dockOpen?: boolean | undefined;
  readonly reducedMotion?: boolean | undefined;
  readonly speedPopoverOpen?: boolean | undefined;
  readonly onSpeedPopoverOpenChange?: ((open: boolean) => void) | undefined;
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
  speedPopoverOpen: speedPopoverOpenProp,
  onSpeedPopoverOpenChange,
  onResetToScramble,
  onStepBackward,
  onTogglePlayback,
  onStepForward,
  onSpeedChange,
  onScrubTo,
}: SimulationToolbarProps): ReactElement | null {
  const [uncontrolledSpeedOpen, setUncontrolledSpeedOpen] = useState<boolean>(false);
  const mobileSpeedRootRef = useRef<HTMLDivElement | null>(null);
  const mobileSpeedTriggerRef = useRef<HTMLButtonElement | null>(null);
  const speedPopoverId = useId();

  const isSpeedControlled = speedPopoverOpenProp !== undefined;
  const isMobileSpeedOpen =
    !isSolving && (isSpeedControlled ? speedPopoverOpenProp : uncontrolledSpeedOpen);

  const setSpeedPopoverOpen = (next: boolean): void => {
    if (!isSpeedControlled) {
      setUncontrolledSpeedOpen(next);
    }
    onSpeedPopoverOpenChange?.(next);
  };

  useEffect(() => {
    if (!isMobileSpeedOpen) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') {
        return;
      }
      event.preventDefault();
      if (!isSpeedControlled) {
        setUncontrolledSpeedOpen(false);
      }
      onSpeedPopoverOpenChange?.(false);
      mobileSpeedTriggerRef.current?.focus();
    };

    const handleMouseDown = (event: MouseEvent): void => {
      const root = mobileSpeedRootRef.current;
      if (root === null || !(event.target instanceof Node)) {
        return;
      }
      if (!root.contains(event.target)) {
        if (!isSpeedControlled) {
          setUncontrolledSpeedOpen(false);
        }
        onSpeedPopoverOpenChange?.(false);
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handleMouseDown);
    return (): void => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handleMouseDown);
    };
  }, [isMobileSpeedOpen, isSpeedControlled, onSpeedPopoverOpenChange]);

  if (moves.length === 0) {
    return null;
  }

  const isPlaying = status === 'playing';
  const clampedCursor = Math.max(0, Math.min(cursorIndex, moves.length));
  const atStart = clampedCursor <= 0;
  const atEnd = clampedCursor >= moves.length;
  const speedTriggerLabel = formatTriggerSpeedLabel(speedMultiplier);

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
        className="pointer-events-auto flex w-full max-w-[780px] flex-col gap-2 rounded-[var(--radius-toolbar)] border-[1.5px] border-outline bg-surface-container/95 px-2.5 py-2 text-on-surface shadow-lg backdrop-blur-md md:gap-2.5 md:px-4 md:py-3 [@media(max-height:500px)]:gap-1.5 [@media(max-height:500px)]:px-2.5 [@media(max-height:500px)]:py-2"
      >
        <div className="flex flex-nowrap items-center justify-between gap-1.5 md:flex-wrap md:gap-2 [@media(max-height:500px)]:flex-nowrap [@media(max-height:500px)]:gap-1.5">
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

          {!isMobileSpeedOpen ? (
            <div className="speed-inline-desktop">
              <SpeedController
                speedMultiplier={speedMultiplier}
                disabled={isSolving}
                onSpeedChange={onSpeedChange}
              />
            </div>
          ) : null}

          <div ref={mobileSpeedRootRef} className="relative shrink-0">
            <button
              ref={mobileSpeedTriggerRef}
              type="button"
              data-testid="mobile-speed-trigger"
              aria-label={`Playback speed: ${speedTriggerLabel}`}
              title={`Playback speed: ${speedTriggerLabel}`}
              aria-haspopup="dialog"
              aria-expanded={isMobileSpeedOpen}
              aria-controls={speedPopoverId}
              disabled={isSolving}
              onClick={() => {
                setSpeedPopoverOpen(!isMobileSpeedOpen);
              }}
              className="speed-trigger-mobile min-h-12 min-w-12 items-center justify-center gap-1 rounded-full border-[1.5px] border-outline bg-surface-container-high px-3 font-mono text-xs font-semibold tabular-nums text-on-surface transition-colors duration-150 ease-[var(--ease-effects)] hover:bg-surface-container-highest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
            >
              <span>{speedTriggerLabel}</span>
              <ChevronDown
                className={`h-3.5 w-3.5 shrink-0 transition-transform duration-200 ease-[var(--ease-spatial-default)] ${
                  isMobileSpeedOpen ? 'rotate-180' : ''
                }`}
                aria-hidden="true"
              />
            </button>

            {isMobileSpeedOpen ? (
              <div
                id={speedPopoverId}
                role="dialog"
                aria-label="Playback speed controls"
                data-testid="mobile-speed-popover"
                className="absolute right-0 bottom-full z-40 mb-2 w-[min(320px,calc(100vw-32px))] rounded-[var(--radius-card)] border-[1.5px] border-outline bg-surface-container-low p-3 shadow-xl backdrop-blur-md"
              >
                <SpeedController
                  speedMultiplier={speedMultiplier}
                  disabled={isSolving}
                  onSpeedChange={onSpeedChange}
                />
              </div>
            ) : null}
          </div>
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

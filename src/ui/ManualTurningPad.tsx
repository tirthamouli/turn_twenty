import { useId, useState } from 'react';
import type { ReactElement } from 'react';
import {
  PLAIN_ENGLISH_FACE_NAMES,
  plainEnglishMoveLabel,
  WCA_STICKER_COLORS,
} from '../core';
import type { Face, Modifier, Move } from '../core';
import { FACE_TO_DEV_KEY, FACE_TO_PLAIN_KEY } from './keyboard';

export interface ManualTurningPadProps {
  readonly devMode: boolean;
  readonly disabled?: boolean | undefined;
  readonly onTurn: (move: Move) => void;
}

const FACE_ORDER: readonly Face[] = ['U', 'D', 'L', 'R', 'F', 'B'];

const TOGGLE_BUTTON_BASE =
  'inline-flex min-h-12 items-center justify-center gap-1.5 rounded-[var(--radius-connected)] border-[1.5px] border-outline px-3 text-xs font-semibold transition-colors duration-150 ease-[var(--ease-effects)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer';

export function ManualTurningPad({
  devMode,
  disabled = false,
  onTurn,
}: ManualTurningPadProps): ReactElement {
  const headingId = useId();
  const [modifier, setModifier] = useState<Modifier>('');

  // Derive mode-filtered modifier during render (avoids setState in useEffect).
  const effectiveModifier: Modifier = devMode
    ? modifier
    : modifier === "'"
      ? "'"
      : '';

  const isPrime = effectiveModifier === "'";
  const isDouble = effectiveModifier === '2';

  const handleTogglePrime = (): void => {
    setModifier((prev) => (prev === "'" ? '' : "'"));
  };

  const handleToggleDouble = (): void => {
    setModifier((prev) => (prev === '2' ? '' : '2'));
  };

  return (
    <section
      aria-labelledby={headingId}
      data-testid="manual-turning-pad"
      className="flex flex-col gap-3 rounded-[var(--radius-card)] border-[1.5px] border-outline-variant bg-surface-container-low p-3.5"
    >
      <div className="flex items-center justify-between gap-2">
        <h3
          id={headingId}
          className="text-xs font-bold uppercase tracking-wider text-on-surface-variant"
        >
          Manual Turning
        </h3>
        <span className="rounded-full border border-outline-variant bg-surface-container px-2 py-0.5 font-mono text-[11px] font-medium text-on-surface-variant">
          {devMode ? 'U/D/L/R/F/B' : 'WASD + QE'}
        </span>
      </div>

      {devMode ? (
        <div
          role="group"
          aria-label="Turn modifiers"
          className="grid grid-cols-2 gap-2"
        >
          <button
            type="button"
            data-testid="modifier-prime"
            aria-label="Counter-clockwise prime modifier"
            aria-pressed={isPrime}
            disabled={disabled}
            onClick={handleTogglePrime}
            className={`${TOGGLE_BUTTON_BASE} ${
              isPrime
                ? 'bg-primary-container text-on-primary-container'
                : 'bg-surface-container text-on-surface hover:bg-surface-container-high'
            }`}
          >
            <span translate="no" className="font-mono text-sm font-bold">
              {"'"}
            </span>
            <span>CCW</span>
          </button>

          <button
            type="button"
            data-testid="modifier-double"
            aria-label="Double 180 degree modifier"
            aria-pressed={isDouble}
            disabled={disabled}
            onClick={handleToggleDouble}
            className={`${TOGGLE_BUTTON_BASE} ${
              isDouble
                ? 'bg-primary-container text-on-primary-container'
                : 'bg-surface-container text-on-surface hover:bg-surface-container-high'
            }`}
          >
            <span translate="no" className="font-mono text-sm font-bold">
              2
            </span>
            <span>180°</span>
          </button>
        </div>
      ) : (
        <button
          type="button"
          data-testid="modifier-reverse"
          aria-pressed={isPrime}
          disabled={disabled}
          onClick={handleTogglePrime}
          className={`${TOGGLE_BUTTON_BASE} w-full ${
            isPrime
              ? 'bg-primary-container text-on-primary-container'
              : 'bg-surface-container text-on-surface hover:bg-surface-container-high'
          }`}
        >
          <span>↺ Reverse</span>
        </button>
      )}

      <div className="grid grid-cols-2 gap-2">
        {FACE_ORDER.map((face) => {
          const move: Move = `${face}${effectiveModifier}`;
          const friendlyLabel = plainEnglishMoveLabel(move);
          const keycap = devMode ? FACE_TO_DEV_KEY[face] : FACE_TO_PLAIN_KEY[face];

          return (
            <button
              key={face}
              type="button"
              data-testid={`turn-face-${face}`}
              data-move={move}
              aria-label={friendlyLabel}
              title={friendlyLabel}
              disabled={disabled}
              onClick={() => {
                onTurn(move);
              }}
              className="inline-flex min-h-12 items-center justify-between gap-2 rounded-[var(--radius-connected)] border-[1.5px] border-outline bg-surface-container px-3 text-sm font-semibold text-on-surface shadow-xs transition-colors duration-150 ease-[var(--ease-effects)] hover:bg-surface-container-high active:bg-surface-container-highest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
            >
              <span className="flex min-w-0 items-center gap-2">
                <span
                  aria-hidden="true"
                  className="h-3 w-3 shrink-0 rounded-full border border-outline shadow-inner"
                  style={{ backgroundColor: WCA_STICKER_COLORS[face] }}
                />
                {devMode ? (
                  <span translate="no" className="font-mono text-sm font-bold">
                    {move}
                  </span>
                ) : (
                  <span className="truncate text-xs font-semibold">
                    {PLAIN_ENGLISH_FACE_NAMES[face]}
                  </span>
                )}
              </span>

              <kbd className="inline-flex h-6 min-w-6 shrink-0 items-center justify-center rounded-md border border-outline-variant bg-surface-container-lowest px-1.5 font-mono text-[11px] font-semibold text-on-surface-variant">
                {keycap}
              </kbd>
            </button>
          );
        })}
      </div>
    </section>
  );
}

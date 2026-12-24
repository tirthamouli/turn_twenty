import { useId } from 'react';
import type { ReactElement } from 'react';
import { Check, Play, Target, Zap } from 'lucide-react';
import type { SolveResult, SolverMode } from '../core';

export interface ComparisonCardProps {
  readonly comparisonCache: Readonly<Partial<Record<SolverMode, SolveResult>>>;
  readonly activeSolverMode: SolverMode | null;
  readonly devMode: boolean;
  readonly disabled?: boolean | undefined;
  readonly onSelectSolver: (mode: SolverMode) => void;
}

const SOLVER_SLOTS: readonly SolverMode[] = ['fast', 'optimal'];

function formatSolveTime(solveTimeMs: number, devMode: boolean): string {
  if (!devMode && solveTimeMs < 100) {
    return 'instant';
  }
  if (solveTimeMs < 1000) {
    return `${String(Math.round(solveTimeMs))} ms`;
  }
  return `${(solveTimeMs / 1000).toFixed(1)} s`;
}

function formatMetrics(result: SolveResult, devMode: boolean): string {
  const unit = devMode
    ? result.moveCount === 1
      ? 'move'
      : 'moves'
    : result.moveCount === 1
      ? 'turn'
      : 'turns';
  const timeText = formatSolveTime(result.solveTimeMs, devMode);
  return `${String(result.moveCount)} ${unit} · ${timeText}`;
}

function getSlotTitle(mode: SolverMode, devMode: boolean): string {
  if (mode === 'fast') {
    return devMode ? 'Fast' : 'Quick';
  }
  return devMode ? 'Optimal' : 'Shortest';
}

function getActionLabel(isActive: boolean, devMode: boolean): string {
  if (devMode) {
    return isActive ? 'Loaded' : 'Load Path';
  }
  return isActive ? 'Watching' : 'Watch';
}

export function ComparisonCard({
  comparisonCache,
  activeSolverMode,
  devMode,
  disabled = false,
  onSelectSolver,
}: ComparisonCardProps): ReactElement {
  const headingId = useId();
  const fastResult = comparisonCache.fast;
  const optimalResult = comparisonCache.optimal;
  const moveDelta =
    fastResult !== undefined &&
    optimalResult !== undefined &&
    optimalResult.moveCount < fastResult.moveCount
      ? fastResult.moveCount - optimalResult.moveCount
      : null;

  return (
    <section
      aria-labelledby={headingId}
      data-testid="comparison-card"
      className="flex flex-col gap-3 rounded-[var(--radius-card)] border-[1.5px] border-outline-variant bg-surface-container-low p-3.5"
    >
      <div className="flex items-center justify-between gap-2">
        <h3
          id={headingId}
          className="text-xs font-bold uppercase tracking-wider text-on-surface-variant"
        >
          {devMode ? 'Solver Comparison' : 'Compare Paths'}
        </h3>

        {moveDelta !== null ? (
          <span
            data-testid="comparison-delta-badge"
            className="inline-flex items-center rounded-full border border-outline bg-success-container px-2.5 py-0.5 text-[11px] font-bold tabular-nums text-on-success-container"
          >
            {devMode ? `-${String(moveDelta)} HTM` : `-${String(moveDelta)} turns`}
          </span>
        ) : null}
      </div>

      <div className="grid grid-cols-2 gap-2.5">
        {SOLVER_SLOTS.map((mode) => {
          const result = comparisonCache[mode];
          const isActive = result !== undefined && activeSolverMode === mode;
          const isOptimalSlot = mode === 'optimal';
          const showOptimalProof =
            devMode && isOptimalSlot && result?.isProvablyOptimal === true;

          return (
            <div
              key={mode}
              data-testid={`comparison-slot-${mode}`}
              data-active={isActive ? 'true' : 'false'}
              className={`flex flex-col justify-between gap-2.5 rounded-[var(--radius-connected)] border-[1.5px] p-2.5 transition-colors duration-150 ease-[var(--ease-effects)] ${
                isActive
                  ? isOptimalSlot
                    ? 'border-tertiary bg-tertiary-container/60 text-on-surface'
                    : 'border-primary bg-primary-container/60 text-on-surface'
                  : 'border-outline-variant bg-surface-container text-on-surface'
              }`}
            >
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-1">
                  <span className="inline-flex min-w-0 items-center gap-1 text-xs font-bold text-on-surface">
                    {isOptimalSlot ? (
                      <Target
                        className="h-3.5 w-3.5 shrink-0 text-tertiary"
                        aria-hidden="true"
                      />
                    ) : (
                      <Zap
                        className="h-3.5 w-3.5 shrink-0 text-primary"
                        aria-hidden="true"
                      />
                    )}
                    <span className="truncate">{getSlotTitle(mode, devMode)}</span>
                  </span>

                  {showOptimalProof ? (
                    <span className="shrink-0 rounded-full border border-outline bg-tertiary-container px-1.5 py-0.5 font-mono text-[10px] font-bold text-on-tertiary-container">
                      ≤20
                    </span>
                  ) : null}
                </div>

                {result !== undefined ? (
                  <p className="text-xs font-semibold tabular-nums leading-snug text-on-surface">
                    {formatMetrics(result, devMode)}
                  </p>
                ) : (
                  <div className="flex flex-col gap-0.5">
                    <span className="text-lg font-bold leading-tight tabular-nums text-on-surface-variant">
                      —
                    </span>
                    <span className="text-[11px] font-medium text-on-surface-variant">
                      Not solved yet
                    </span>
                  </div>
                )}
              </div>

              {result !== undefined ? (
                <button
                  type="button"
                  data-testid={`comparison-select-${mode}`}
                  aria-pressed={isActive}
                  disabled={disabled}
                  onClick={() => {
                    onSelectSolver(mode);
                  }}
                  className={`inline-flex min-h-12 w-full items-center justify-center gap-1.5 rounded-full border-[1.5px] border-outline px-2.5 text-xs font-semibold transition-colors duration-150 ease-[var(--ease-effects)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer ${
                    isActive
                      ? isOptimalSlot
                        ? 'bg-tertiary text-on-tertiary border-tertiary'
                        : 'bg-primary text-on-primary border-primary'
                      : 'bg-surface-container-high text-on-surface hover:bg-surface-container-highest'
                  }`}
                >
                  {isActive ? (
                    <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  ) : (
                    <Play className="h-3 w-3 shrink-0 fill-current" aria-hidden="true" />
                  )}
                  <span>{getActionLabel(isActive, devMode)}</span>
                </button>
              ) : null}
            </div>
          );
        })}
      </div>
    </section>
  );
}

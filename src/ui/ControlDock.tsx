import { useEffect } from 'react';
import type { ReactElement } from 'react';
import {
  ChevronDown,
  ChevronRight,
  RotateCcw,
  SlidersHorizontal,
} from 'lucide-react';
import type {
  ClassicPresetId,
  FaceletString,
  Move,
  SolveResult,
  SolverMode,
} from '../core';
import type { OptimalCapabilities, WasmTier } from '../solvers/types';
import { ComparisonCard } from './ComparisonCard';
import { DevDiagnosticsCard } from './DevDiagnosticsCard';
import { ManualTurningPad } from './ManualTurningPad';

export interface ControlDockProps {
  readonly open: boolean;
  readonly devMode: boolean;
  readonly isSolved: boolean;
  readonly isSolving: boolean;
  readonly facelets: FaceletString;
  readonly comparisonCache: Readonly<Partial<Record<SolverMode, SolveResult>>>;
  readonly activeSolverMode: SolverMode | null;
  readonly wasmTier: WasmTier;
  readonly optimalCapabilities: OptimalCapabilities;
  readonly optimalTableCached: boolean;
  readonly onClose: () => void;
  readonly onResetToSolved: () => void;
  readonly onTurn: (move: Move) => void;
  readonly onSelectSolver: (mode: SolverMode) => void;
  readonly onSelectWasmTier: (tier: WasmTier) => void;
  readonly onLoadDemoPreset?: ((presetId: ClassicPresetId) => void) | undefined;
  readonly onTriggerParityError?: (() => void) | undefined;
}

export function ControlDock({
  open,
  devMode,
  isSolved,
  isSolving,
  facelets,
  comparisonCache,
  activeSolverMode,
  wasmTier,
  optimalCapabilities,
  optimalTableCached,
  onClose,
  onResetToSolved,
  onTurn,
  onSelectSolver,
  onSelectWasmTier,
  onLoadDemoPreset,
  onTriggerParityError,
}: ControlDockProps): ReactElement | null {
  useEffect(() => {
    if (!open) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.defaultPrevented) {
        return;
      }
      const isOverlay =
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(max-width: 1279px)').matches;
      if (!isOverlay) {
        return;
      }
      if (
        typeof document !== 'undefined' &&
        document.querySelector('[role="dialog"][aria-modal="true"], [role="menu"]') !==
          null
      ) {
        return;
      }
      event.preventDefault();
      onClose();
    };

    document.addEventListener('keydown', handleKeyDown);
    return (): void => {
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, onClose]);

  if (!open) {
    return null;
  }

  return (
    <>
      <div
        data-testid="control-dock-backdrop"
        aria-hidden="true"
        onClick={onClose}
        className="fixed inset-0 z-30 bg-surface/60 backdrop-blur-[2px] xl:hidden"
      />

      <aside
        data-testid="control-dock"
        data-open="true"
        aria-label="Control Studio"
        className="fixed inset-x-0 bottom-0 z-40 flex max-h-[76dvh] w-full flex-col overflow-hidden rounded-t-[var(--radius-dock)] border-[1.5px] border-outline bg-surface-container/95 text-on-surface shadow-2xl backdrop-blur-md pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] md:inset-x-auto md:inset-y-4 md:right-4 md:bottom-4 md:max-h-none md:w-[344px] md:rounded-[var(--radius-dock)] md:pb-0 md:pl-0 md:pr-0 xl:top-[max(16px,env(safe-area-inset-top))] xl:bottom-[max(16px,env(safe-area-inset-bottom))] xl:right-4 xl:w-[344px] xl:rounded-[var(--radius-dock)]"
      >
        <div
          aria-hidden="true"
          className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-outline-variant md:hidden"
        />

        <div className="flex shrink-0 items-center justify-between gap-2 px-4 py-2.5">
          <div className="flex min-w-0 items-center gap-2">
            <SlidersHorizontal
              className="h-4 w-4 shrink-0 text-primary"
              aria-hidden="true"
            />
            <h2 className="truncate text-sm font-bold tracking-tight text-on-surface">
              Control Studio
            </h2>
          </div>

          <button
            type="button"
            data-testid="collapse-dock-button"
            aria-label="Collapse Control Studio"
            aria-expanded={true}
            title="Collapse Control Studio"
            onClick={onClose}
            className="inline-flex min-h-12 min-w-12 shrink-0 items-center justify-center rounded-full border-[1.5px] border-outline bg-surface-container-high text-on-surface transition-colors duration-150 ease-[var(--ease-effects)] hover:bg-surface-container-highest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary cursor-pointer"
          >
            <ChevronDown className="h-5 w-5 md:hidden" aria-hidden="true" />
            <ChevronRight className="hidden h-5 w-5 md:block" aria-hidden="true" />
          </button>
        </div>

        <div
          data-testid="control-dock-body"
          className="flex flex-1 flex-col gap-3.5 overflow-y-auto overscroll-contain px-4 pb-4 pt-1"
        >
          <button
            type="button"
            data-testid="reset-to-solved-button"
            disabled={isSolving}
            onClick={onResetToSolved}
            className={`inline-flex min-h-12 w-full shrink-0 items-center justify-center gap-2 rounded-full border-[1.5px] border-outline px-4 text-sm font-semibold transition-colors duration-150 ease-[var(--ease-effects)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer ${
              isSolved
                ? 'bg-surface-container-high text-on-surface-variant'
                : 'bg-secondary-container text-on-secondary-container hover:bg-surface-container-highest'
            }`}
          >
            <RotateCcw className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Reset to Solved</span>
          </button>

          <ManualTurningPad
            devMode={devMode}
            disabled={isSolving}
            onTurn={onTurn}
          />

          <ComparisonCard
            comparisonCache={comparisonCache}
            activeSolverMode={activeSolverMode}
            devMode={devMode}
            disabled={isSolving}
            onSelectSolver={onSelectSolver}
          />

          <DevDiagnosticsCard
            devMode={devMode}
            facelets={facelets}
            wasmTier={wasmTier}
            optimalCapabilities={optimalCapabilities}
            optimalTableCached={optimalTableCached}
            disabled={isSolving}
            onSelectWasmTier={onSelectWasmTier}
            onLoadDemoPreset={onLoadDemoPreset}
            onTriggerParityError={onTriggerParityError}
          />
        </div>
      </aside>
    </>
  );
}

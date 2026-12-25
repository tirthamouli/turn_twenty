import { useEffect, useId, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import { AlertTriangle, Database, RefreshCw, Square, Target, Zap } from 'lucide-react';
import type { ClassicPresetId, SolveProgress, SolverMode } from '../core';
import type { OptimalCapabilities } from '../solvers/types';
import { M3ExpressiveLoader, M3ExpressiveProgress } from './M3ExpressiveProgress';
import { ScrambleSplitButton } from './ScrambleSplitButton';

export interface StageTelemetryPillProps {
  readonly activeSolveMode: SolverMode;
  readonly solveProgress: SolveProgress | null;
  readonly solveStartedAtMs?: number | null | undefined;
  readonly devMode: boolean;
  readonly optimalSlowWarning: boolean;
  readonly optimalTableCached: boolean;
  readonly onSwitchToQuick?: (() => void) | undefined;
}

export interface StageActionBarProps {
  readonly isSolved: boolean;
  readonly isSolving: boolean;
  readonly hasSolution: boolean;
  readonly solverMode: SolverMode;
  readonly activeSolveMode: SolverMode | null;
  readonly activeSolutionMode?: SolverMode | null | undefined;
  readonly optimalCapabilities: OptimalCapabilities;
  readonly solveProgress: SolveProgress | null;
  readonly solveStartedAtMs?: number | null | undefined;
  readonly optimalSlowWarning: boolean;
  readonly optimalTableCached: boolean;
  readonly devMode: boolean;
  readonly dockOpen?: boolean | undefined;
  readonly scrambleMenuOpen?: boolean | undefined;
  readonly onScrambleMenuOpenChange?: ((open: boolean) => void) | undefined;
  readonly onScrambleRandom: () => void;
  readonly onScrambleEasy: () => void;
  readonly onSelectPreset: (presetId: ClassicPresetId) => void;
  readonly onOpenCustomNotation: () => void;
  readonly onSelectSolverMode: (mode: SolverMode) => void;
  readonly onSolve: (modeOverride?: SolverMode) => void;
  readonly onCancelSolve: () => void;
  readonly onSwitchToQuick?: (() => void) | undefined;
}

type StageState = 'solving' | 'solved' | 'scrambled' | 'solution-loaded';

function formatElapsed(elapsedMs: number): string {
  if (elapsedMs < 1000) {
    return `${String(Math.round(elapsedMs))} ms`;
  }
  return `${(elapsedMs / 1000).toFixed(1)} s`;
}

function formatNodes(nodes: number | undefined): string {
  if (nodes === undefined) {
    return '—';
  }
  if (nodes >= 1_000_000) {
    return `${(nodes / 1_000_000).toFixed(2)}M`;
  }
  if (nodes >= 1_000) {
    return `${(nodes / 1_000).toFixed(1)}k`;
  }
  return String(nodes);
}

function getTelemetryHeading(
  activeSolveMode: SolverMode,
  solveProgress: SolveProgress | null,
  devMode: boolean,
  elapsedMs: number,
): string {
  const initMessage =
    activeSolveMode === 'optimal' && solveProgress?.phase === 'initializing'
      ? solveProgress.message
      : undefined;

  if (!devMode) {
    if (activeSolveMode === 'optimal') {
      const base = `Finding shortest solution… ${(elapsedMs / 1000).toFixed(1)} s`;
      return initMessage !== undefined ? `${base} · ${initMessage}` : base;
    }
    return 'Solving…';
  }

  if (activeSolveMode === 'optimal') {
    if (solveProgress?.phase === 'initializing') {
      const base = 'Optimal · WASM · Initializing H48 tables…';
      return initMessage !== undefined ? `${base} (${initMessage})` : base;
    }
    return 'Optimal · H48 IDA*';
  }

  if (solveProgress?.phase === 'initializing') {
    return 'Fast · Kociemba · Initializing tables…';
  }
  if (solveProgress?.subPhase === 'phase1') {
    return 'Fast · Kociemba · Phase 1';
  }
  if (solveProgress?.subPhase === 'phase2') {
    return 'Fast · Kociemba · Phase 2';
  }
  return 'Fast · Kociemba · Phase 1 → Phase 2';
}

function getTelemetryProgressLabel(
  activeSolveMode: SolverMode,
  solveProgress: SolveProgress | null,
  devMode: boolean,
): string {
  if (!devMode) {
    return activeSolveMode === 'optimal'
      ? 'Finding shortest solution'
      : 'Finding quick solution';
  }
  if (activeSolveMode === 'optimal') {
    return solveProgress?.phase === 'initializing'
      ? 'Optimal · WASM · Initializing H48 tables'
      : 'Optimal · H48 IDA*';
  }
  if (solveProgress?.phase === 'initializing') {
    return 'Fast · Kociemba · Initializing tables';
  }
  return 'Fast · Kociemba';
}

const INIT_PERCENT_RE = /(\d+(?:\.\d+)?)%/;

function extractInitProgressFraction(progress: SolveProgress | null): number | undefined {
  if (progress?.phase !== 'initializing' || progress.message === undefined) {
    return undefined;
  }
  const match = INIT_PERCENT_RE.exec(progress.message);
  if (match === null || match[1] === undefined) {
    return undefined;
  }
  const parsed = Number.parseFloat(match[1]);
  if (!Number.isFinite(parsed)) {
    return undefined;
  }
  return Math.min(1, Math.max(0, parsed / 100));
}

function getOptimalUnsupportedText(capabilities: OptimalCapabilities): string {
  return capabilities.reason === 'CROSS_ORIGIN_ISOLATION_REQUIRED'
    ? 'Requires cross-origin isolation (COOP/COEP headers) for SharedArrayBuffer.'
    : 'Optimal WASM solver is unavailable in this browser environment.';
}

export function StageTelemetryPill({
  activeSolveMode,
  solveProgress,
  solveStartedAtMs = null,
  devMode,
  optimalSlowWarning,
  optimalTableCached,
  onSwitchToQuick,
}: StageTelemetryPillProps): ReactElement {
  const phaseHeadingId = useId();
  const latestWorkerElapsedRef = useRef<number>(0);
  const [tickState, setTickState] = useState<{
    readonly startedAtMs: number | null;
    readonly mode: SolverMode;
    readonly elapsedMs: number;
  }>({ startedAtMs: null, mode: activeSolveMode, elapsedMs: 0 });

  useEffect(() => {
    latestWorkerElapsedRef.current = solveProgress?.elapsedMs ?? 0;
  }, [solveProgress?.elapsedMs]);

  useEffect(() => {
    if (solveStartedAtMs == null) {
      return;
    }
    const intervalId = window.setInterval(() => {
      setTickState({
        startedAtMs: solveStartedAtMs,
        mode: activeSolveMode,
        elapsedMs: Math.max(
          latestWorkerElapsedRef.current,
          performance.now() - solveStartedAtMs,
        ),
      });
    }, 100);
    return (): void => {
      window.clearInterval(intervalId);
    };
  }, [solveStartedAtMs, activeSolveMode]);

  const activeTickElapsedMs =
    solveStartedAtMs != null &&
    tickState.startedAtMs === solveStartedAtMs &&
    tickState.mode === activeSolveMode
      ? tickState.elapsedMs
      : 0;
  const rawElapsedMs =
    solveStartedAtMs != null
      ? Math.max(solveProgress?.elapsedMs ?? 0, activeTickElapsedMs)
      : (solveProgress?.elapsedMs ?? 0);

  const [elapsedHighWater, setElapsedHighWater] = useState<{
    readonly startedAtMs: number | null;
    readonly mode: SolverMode;
    readonly maxElapsedMs: number;
  }>({
    startedAtMs: solveStartedAtMs,
    mode: activeSolveMode,
    maxElapsedMs: solveStartedAtMs != null ? rawElapsedMs : 0,
  });

  if (
    elapsedHighWater.startedAtMs !== solveStartedAtMs ||
    elapsedHighWater.mode !== activeSolveMode
  ) {
    setElapsedHighWater({
      startedAtMs: solveStartedAtMs,
      mode: activeSolveMode,
      maxElapsedMs: solveStartedAtMs != null ? rawElapsedMs : 0,
    });
  } else if (
    solveStartedAtMs != null &&
    rawElapsedMs > elapsedHighWater.maxElapsedMs
  ) {
    setElapsedHighWater({
      startedAtMs: solveStartedAtMs,
      mode: activeSolveMode,
      maxElapsedMs: rawElapsedMs,
    });
  }

  const elapsedMs =
    solveStartedAtMs != null &&
    elapsedHighWater.startedAtMs === solveStartedAtMs &&
    elapsedHighWater.mode === activeSolveMode
      ? Math.max(rawElapsedMs, elapsedHighWater.maxElapsedMs)
      : rawElapsedMs;

  const isSearching = solveProgress?.phase === 'searching';
  const incomingSearchingMessage =
    isSearching &&
    solveProgress.message !== undefined &&
    solveProgress.message.trim().length > 0
      ? solveProgress.message
      : undefined;

  const [stickyDepthState, setStickyDepthState] = useState<{
    readonly startedAtMs: number | null;
    readonly mode: SolverMode;
    readonly message: string | undefined;
  }>({
    startedAtMs: solveStartedAtMs,
    mode: activeSolveMode,
    message: incomingSearchingMessage,
  });

  if (
    stickyDepthState.startedAtMs !== solveStartedAtMs ||
    stickyDepthState.mode !== activeSolveMode
  ) {
    setStickyDepthState({
      startedAtMs: solveStartedAtMs,
      mode: activeSolveMode,
      message: incomingSearchingMessage,
    });
  } else if (!isSearching && stickyDepthState.message !== undefined) {
    setStickyDepthState({
      startedAtMs: solveStartedAtMs,
      mode: activeSolveMode,
      message: undefined,
    });
  } else if (
    incomingSearchingMessage !== undefined &&
    stickyDepthState.message !== incomingSearchingMessage
  ) {
    setStickyDepthState({
      startedAtMs: solveStartedAtMs,
      mode: activeSolveMode,
      message: incomingSearchingMessage,
    });
  }

  const effectiveDepthMessage = isSearching
    ? (incomingSearchingMessage ??
      (stickyDepthState.startedAtMs === solveStartedAtMs &&
      stickyDepthState.mode === activeSolveMode
        ? stickyDepthState.message
        : undefined))
    : undefined;

  const heading = getTelemetryHeading(activeSolveMode, solveProgress, devMode, elapsedMs);
  const progressLabel = getTelemetryProgressLabel(activeSolveMode, solveProgress, devMode);
  const depthText =
    solveProgress?.currentDepth !== undefined
      ? `${String(solveProgress.currentDepth)} / 20`
      : '—';
  const isExploringDeeper =
    isSearching &&
    effectiveDepthMessage !== undefined &&
    /exploring depth/i.test(effectiveDepthMessage);
  const nodesText =
    solveProgress?.nodesExplored !== undefined
      ? `${formatNodes(solveProgress.nodesExplored)}${isExploringDeeper ? '+' : ''}`
      : '—';
  const elapsedText = formatElapsed(elapsedMs);
  const showIdbCached = devMode && activeSolveMode === 'optimal' && optimalTableCached;
  const showSlowWarning = optimalSlowWarning && activeSolveMode === 'optimal';
  const showDepthStatus =
    devMode && isSearching && effectiveDepthMessage !== undefined;
  const progressTone: 'primary' | 'tertiary' =
    activeSolveMode === 'optimal' ? 'tertiary' : 'primary';
  const initProgressFraction = extractInitProgressFraction(solveProgress);

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="stage-telemetry-pill"
      className="pointer-events-auto flex w-full max-w-[460px] flex-col gap-2.5 rounded-[var(--radius-card)] border-[1.5px] border-outline bg-surface-container isolate [contain:layout_paint] p-3.5 text-on-surface shadow-lg"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-2">
          <M3ExpressiveLoader tone={progressTone} />
          <span
            id={phaseHeadingId}
            className="text-sm font-semibold tabular-nums text-on-surface"
          >
            {heading}
          </span>
        </span>

        {showIdbCached ? (
          <span
            data-testid="telemetry-idb-cached"
            className="inline-flex items-center gap-1 rounded-full border-[1.5px] border-outline bg-tertiary-container px-2.5 py-0.5 text-[11px] font-semibold text-on-tertiary-container"
          >
            <Database className="h-3 w-3 shrink-0" aria-hidden="true" />
            IndexedDB Cached
          </span>
        ) : null}
      </div>

      {showDepthStatus ? (
        <p
          data-testid="telemetry-depth-status"
          className="truncate text-xs font-medium text-on-surface-variant"
        >
          {effectiveDepthMessage}
        </p>
      ) : null}

      <M3ExpressiveProgress
        value={initProgressFraction}
        tone={progressTone}
        label={progressLabel}
        data-testid="telemetry-progress"
      />

      {devMode ? (
        <div className="grid grid-cols-3 gap-2 rounded-[var(--radius-connected)] bg-surface-container-low px-3 py-2 text-xs">
          <div className="flex flex-col gap-0.5">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-on-surface-variant">
              Depth
            </span>
            <span className="font-mono font-semibold tabular-nums text-on-surface">
              {depthText}
            </span>
          </div>

          <div className="flex flex-col gap-0.5">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-on-surface-variant">
              Nodes
            </span>
            <span
              title="Cumulative nodes explored through last completed depth"
              className="font-mono font-semibold tabular-nums text-on-surface"
            >
              {nodesText}
            </span>
          </div>

          <div className="flex flex-col gap-0.5">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-on-surface-variant">
              Elapsed
            </span>
            <span className="font-mono font-semibold tabular-nums text-on-surface">
              {elapsedText}
            </span>
          </div>
        </div>
      ) : null}

      {showSlowWarning ? (
        <div
          data-testid="telemetry-slow-warning"
          className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-connected)] border-[1.5px] border-outline bg-warning-container px-3 py-2 text-xs text-on-warning-container"
        >
          <div className="flex min-w-0 flex-1 items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <p className="leading-snug">
              {devMode
                ? 'Deep H48 search in progress. Switch to Quick (Kociemba) or cancel anytime.'
                : 'Taking longer than usual. You can keep waiting, switch to Quick solve, or cancel.'}
            </p>
          </div>

          {onSwitchToQuick !== undefined ? (
            <button
              type="button"
              onClick={onSwitchToQuick}
              className="inline-flex min-h-12 shrink-0 items-center rounded-full border-[1.5px] border-outline bg-surface-container px-3.5 text-xs font-semibold text-on-surface transition-colors duration-150 ease-[var(--ease-effects)] hover:bg-surface-container-high focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary cursor-pointer"
            >
              Switch to Quick
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

export function StageActionBar({
  isSolved,
  isSolving,
  hasSolution,
  solverMode,
  activeSolveMode,
  activeSolutionMode = null,
  optimalCapabilities,
  solveProgress,
  solveStartedAtMs = null,
  optimalSlowWarning,
  optimalTableCached,
  devMode,
  dockOpen = false,
  scrambleMenuOpen,
  onScrambleMenuOpenChange,
  onScrambleRandom,
  onScrambleEasy,
  onSelectPreset,
  onOpenCustomNotation,
  onSelectSolverMode,
  onSolve,
  onCancelSolve,
  onSwitchToQuick,
}: StageActionBarProps): ReactElement {
  const optimalDescId = useId();

  const stageState: StageState = isSolving
    ? 'solving'
    : hasSolution
      ? 'solution-loaded'
      : isSolved
        ? 'solved'
        : 'scrambled';

  const dockedAbovePlayback = hasSolution && !isSolving;
  const optimalSupported = optimalCapabilities.supported;
  const optimalUnsupportedText = getOptimalUnsupportedText(optimalCapabilities);

  const fastLabel = devMode ? 'Fast · Kociemba' : 'Quick';
  const optimalLabel = devMode ? 'Optimal · WASM ≤20' : 'Shortest';

  const targetReSolveMode: SolverMode =
    solverMode !== activeSolutionMode && activeSolutionMode != null
      ? solverMode
      : (activeSolutionMode ?? solverMode) === 'fast'
        ? 'optimal'
        : 'fast';

  const reSolveLabel =
    targetReSolveMode === 'optimal'
      ? devMode
        ? 'Re-Solve · Optimal'
        : 'Re-Solve · Shortest'
      : devMode
        ? 'Re-Solve · Fast'
        : 'Re-Solve · Quick';

  const reSolveDisabled = targetReSolveMode === 'optimal' && !optimalSupported;

  return (
    <div
      data-testid="stage-action-bar"
      data-stage-state={stageState}
      data-docked-above-playback={dockedAbovePlayback ? 'true' : 'false'}
      className={`flex w-full flex-col items-center gap-3 pointer-events-none ${
        dockOpen ? 'xl:pr-[var(--stage-right-inset)]' : ''
      }`}
    >
      {stageState === 'solving' ? (
        <StageTelemetryPill
          activeSolveMode={activeSolveMode ?? solverMode}
          solveProgress={solveProgress}
          solveStartedAtMs={solveStartedAtMs}
          devMode={devMode}
          optimalSlowWarning={optimalSlowWarning}
          optimalTableCached={optimalTableCached}
          onSwitchToQuick={onSwitchToQuick}
        />
      ) : null}

      <div
        className={`pointer-events-auto flex items-center justify-center rounded-[var(--radius-dock)] border-[1.5px] border-outline bg-surface-container/95 shadow-lg backdrop-blur-md ${
          stageState === 'solution-loaded'
            ? 'flex-wrap gap-2 p-2 max-md:max-w-[calc(100vw-24px)] max-md:flex-nowrap max-md:gap-1.5 max-md:px-2 max-md:py-1.5 [@media(max-height:500px)]:max-w-[calc(100vw-24px)] [@media(max-height:500px)]:flex-nowrap [@media(max-height:500px)]:gap-1.5 [@media(max-height:500px)]:px-2 [@media(max-height:500px)]:py-1.5'
            : 'flex-wrap gap-2 p-2'
        }`}
      >
        <ScrambleSplitButton
          variant={stageState === 'solved' ? 'primary' : 'secondary'}
          disabled={stageState === 'solving'}
          compact={stageState === 'solution-loaded'}
          {...(scrambleMenuOpen !== undefined ? { open: scrambleMenuOpen } : {})}
          {...(onScrambleMenuOpenChange !== undefined
            ? { onOpenChange: onScrambleMenuOpenChange }
            : {})}
          onScrambleRandom={onScrambleRandom}
          onScrambleEasy={onScrambleEasy}
          onSelectPreset={onSelectPreset}
          onOpenCustomNotation={onOpenCustomNotation}
        />

        {stageState !== 'solved' ? (
          <>
            {!optimalSupported ? (
              <span id={optimalDescId} className="sr-only">
                {optimalUnsupportedText}
              </span>
            ) : null}

            <div
              role="group"
              aria-label="Solver mode"
              className={`inline-flex items-center gap-1 rounded-full border-[1.5px] border-outline bg-surface-container-low p-1 ${
                stageState === 'solution-loaded'
                  ? 'max-md:hidden [@media(max-height:500px)]:hidden'
                  : ''
              }`}
            >
              <button
                type="button"
                aria-pressed={solverMode === 'fast'}
                disabled={stageState === 'solving'}
                onClick={() => {
                  onSelectSolverMode('fast');
                }}
                className={`inline-flex min-h-12 items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold transition-colors duration-150 ease-[var(--ease-effects)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer ${
                  solverMode === 'fast'
                    ? 'bg-primary-container text-on-primary-container'
                    : 'text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface'
                }`}
              >
                <Zap className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{fastLabel}</span>
              </button>

              <button
                type="button"
                aria-pressed={solverMode === 'optimal'}
                disabled={stageState === 'solving' || !optimalSupported}
                title={!optimalSupported ? optimalUnsupportedText : undefined}
                aria-describedby={!optimalSupported ? optimalDescId : undefined}
                onClick={() => {
                  onSelectSolverMode('optimal');
                }}
                className={`inline-flex min-h-12 items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold transition-colors duration-150 ease-[var(--ease-effects)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer ${
                  solverMode === 'optimal'
                    ? 'bg-tertiary-container text-on-tertiary-container'
                    : 'text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface'
                }`}
              >
                <Target className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{optimalLabel}</span>
              </button>
            </div>
          </>
        ) : null}

        {stageState === 'scrambled' ? (
          <button
            type="button"
            onClick={() => {
              onSolve();
            }}
            className="inline-flex min-h-12 items-center justify-center rounded-full border-[1.5px] border-primary bg-primary px-5 text-sm font-semibold text-on-primary transition-opacity duration-150 ease-[var(--ease-effects)] hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary cursor-pointer"
          >
            Solve Cube
          </button>
        ) : null}

        {stageState === 'solving' ? (
          <button
            type="button"
            onClick={onCancelSolve}
            className="inline-flex min-h-12 items-center justify-center gap-2 rounded-full border-[1.5px] border-outline bg-error-container px-5 text-sm font-semibold text-on-error-container transition-opacity duration-150 ease-[var(--ease-effects)] hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary cursor-pointer"
          >
            <Square className="h-3.5 w-3.5 shrink-0 fill-current" aria-hidden="true" />
            <span>Cancel Search</span>
          </button>
        ) : null}

        {stageState === 'solution-loaded' ? (
          <button
            type="button"
            disabled={reSolveDisabled}
            title={reSolveDisabled ? optimalUnsupportedText : undefined}
            aria-describedby={reSolveDisabled ? optimalDescId : undefined}
            onClick={() => {
              onSolve(targetReSolveMode);
            }}
            className="inline-flex min-h-12 items-center justify-center gap-2 whitespace-nowrap rounded-full border-[1.5px] border-outline bg-secondary-container px-5 text-sm font-semibold text-on-secondary-container transition-colors duration-150 ease-[var(--ease-effects)] hover:bg-surface-container-highest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50 max-md:gap-1.5 max-md:px-3 max-md:text-xs [@media(max-height:500px)]:gap-1.5 [@media(max-height:500px)]:px-3 [@media(max-height:500px)]:text-xs cursor-pointer"
          >
            <RefreshCw className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{reSolveLabel}</span>
          </button>
        ) : null}
      </div>
    </div>
  );
}

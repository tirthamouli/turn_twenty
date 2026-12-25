import {
  Component,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
} from 'react';
import type { PointerEvent as ReactPointerEvent, ReactElement, ReactNode } from 'react';
import { createSolvedCube, toFacelets } from './core';
import type { SolverMode } from './core';
import { CubeViewport } from './scene';
import type { CubeViewportHandle, ViewportStageInsets } from './scene';
import {
  ControlDock,
  CustomNotationDialog,
  FocusPlaybackPill,
  OnboardingTour,
  SimulationToolbar,
  StageActionBar,
  StatusBanner,
  StudioHeader,
  useStudioState,
} from './ui';
import type { PlaybackFocusState, UseStudioStateOptions } from './ui';

type FocusRegion = 'header' | 'bottom-stack' | 'focus-pill' | 'other';

interface TapCandidate {
  readonly pointerId: number;
  readonly x: number;
  readonly y: number;
  readonly time: number;
}

function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (onStoreChange: () => void): (() => void) => {
      if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
        return (): void => {};
      }
      const mql = window.matchMedia(query);
      mql.addEventListener('change', onStoreChange);
      return (): void => {
        mql.removeEventListener('change', onStoreChange);
      };
    },
    [query],
  );

  const getSnapshot = useCallback((): boolean => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return false;
    }
    return window.matchMedia(query).matches;
  }, [query]);

  return useSyncExternalStore(subscribe, getSnapshot, () => false);
}

export interface StudioErrorBoundaryProps {
  readonly children: ReactNode;
  readonly onReset?: (() => void) | undefined;
}

interface StudioErrorBoundaryState {
  readonly hasError: boolean;
  readonly message: string;
}

export class StudioErrorBoundary extends Component<
  StudioErrorBoundaryProps,
  StudioErrorBoundaryState
> {
  public override readonly state: StudioErrorBoundaryState = {
    hasError: false,
    message: '',
  };

  public static getDerivedStateFromError(error: unknown): StudioErrorBoundaryState {
    return {
      hasError: true,
      message:
        error instanceof Error && error.message.length > 0
          ? error.message
          : 'An unexpected error interrupted the 3D studio.',
    };
  }

  public override componentDidCatch(): void {
    // Fallback state is captured via getDerivedStateFromError.
  }

  private readonly handleRetry = (): void => {
    this.setState({ hasError: false, message: '' });
    this.props.onReset?.();
  };

  public override render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          data-testid="studio-error-boundary"
          className="flex min-h-dvh w-full items-center justify-center bg-surface p-6 text-on-surface"
        >
          <div className="flex w-full max-w-md flex-col gap-4 rounded-[var(--radius-dock)] border-[1.5px] border-outline bg-surface-container p-6 shadow-xl">
            <div className="flex flex-col gap-1.5">
              <h1 className="text-xl font-bold tracking-tight text-on-surface">
                Something went wrong
              </h1>
              <p className="text-sm leading-relaxed text-on-surface-variant">
                {this.state.message}
              </p>
            </div>

            <button
              type="button"
              data-testid="error-boundary-retry"
              onClick={this.handleRetry}
              className="inline-flex min-h-12 w-fit items-center justify-center rounded-full border-[1.5px] border-primary bg-primary px-6 text-sm font-semibold text-on-primary transition-opacity duration-150 ease-[var(--ease-effects)] hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary motion-reduce:transition-none cursor-pointer"
            >
              Try Again
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

export interface AppProps {
  readonly studioOptions?: UseStudioStateOptions | undefined;
}

interface StudioShellProps {
  readonly studioOptions?: UseStudioStateOptions | undefined;
}

function StudioShell({ studioOptions }: StudioShellProps): ReactElement {
  const studio = useStudioState(studioOptions);
  const viewportRef = useRef<CubeViewportHandle | null>(null);

  const activePointersRef = useRef<Set<number>>(new Set());
  const tapCandidateRef = useRef<TapCandidate | null>(null);
  const lastFocusedRegionRef = useRef<FocusRegion>('other');
  const prevFocusStateRef = useRef<PlaybackFocusState>(studio.focusState);

  const isDesktopDock = useMediaQuery('(min-width: 1280px)');
  const isCompactViewport = useMediaQuery('(max-width: 767px)');
  const isShortLandscape = useMediaQuery('(max-height: 500px)');

  const {
    playback,
    focusState,
    setBanner,
    validateAndInspectFacelets,
    dismissBanner,
    play,
    pause,
    resetToScramble,
    resetToSolved,
    setDockOpen,
    scrambleEasy,
    setCustomDialogOpen,
    setSolverMode,
    startSolve,
    stepForward,
    stepBackward,
    selectComparisonMode,
    toggleFocusMode,
    expandFocusControls,
  } = studio;

  const isFocusedPlaying = focusState === 'playing-focused';
  const hasSolution = playback.solution.length > 0;

  const stageInsets = useMemo<ViewportStageInsets>(() => {
    if (isFocusedPlaying) {
      return isShortLandscape
        ? { top: 0, bottom: 66, left: 0, right: 0 }
        : { top: 48, bottom: 72, left: 0, right: 0 };
    }
    if (isShortLandscape) {
      return {
        top: 56,
        bottom: hasSolution ? 136 : studio.isSolving ? 140 : 68,
        left: 0,
        right: 0,
      };
    }
    if (isCompactViewport) {
      return {
        top: 60,
        bottom: hasSolution ? 208 : studio.isSolving ? 228 : 76,
        left: 0,
        right: 0,
      };
    }
    return {
      top: 64,
      bottom: hasSolution ? 196 : studio.isSolving ? 160 : 80,
      left: 0,
      right: isDesktopDock && studio.dockOpen ? 368 : 0,
    };
  }, [
    hasSolution,
    isCompactViewport,
    isDesktopDock,
    isFocusedPlaying,
    isShortLandscape,
    studio.dockOpen,
    studio.isSolving,
  ]);

  useEffect(() => {
    if (typeof document === 'undefined') {
      return;
    }
    const handleFocusIn = (event: FocusEvent): void => {
      const target = event.target;
      if (!(target instanceof Element)) {
        return;
      }
      if (target.closest('[data-testid="focus-playback-pill"]') !== null) {
        lastFocusedRegionRef.current = 'focus-pill';
      } else if (target.closest('[data-testid="stage-bottom-stack"]') !== null) {
        lastFocusedRegionRef.current = 'bottom-stack';
      } else if (target.closest('header') !== null) {
        lastFocusedRegionRef.current = 'header';
      } else {
        lastFocusedRegionRef.current = 'other';
      }
    };
    document.addEventListener('focusin', handleFocusIn);
    return (): void => {
      document.removeEventListener('focusin', handleFocusIn);
    };
  }, []);

  useEffect(() => {
    const prev = prevFocusStateRef.current;
    prevFocusStateRef.current = focusState;
    if (typeof document === 'undefined') {
      return;
    }
    if (prev !== 'playing-focused' && focusState === 'playing-focused') {
      if (
        lastFocusedRegionRef.current === 'header' ||
        lastFocusedRegionRef.current === 'bottom-stack'
      ) {
        document
          .querySelector<HTMLElement>('[data-testid="focus-pause-button"]')
          ?.focus();
      }
    } else if (prev === 'playing-focused' && focusState !== 'playing-focused') {
      if (lastFocusedRegionRef.current === 'focus-pill') {
        document
          .querySelector<HTMLElement>('[data-testid="play-pause-button"]')
          ?.focus();
      }
    }
  }, [focusState]);

  useEffect(() => {
    if (typeof window === 'undefined') {
      return;
    }
    const handlePointerRelease = (event: PointerEvent): void => {
      activePointersRef.current.delete(event.pointerId);
    };
    const handleWindowBlur = (): void => {
      activePointersRef.current.clear();
      tapCandidateRef.current = null;
    };
    window.addEventListener('pointerup', handlePointerRelease);
    window.addEventListener('pointercancel', handlePointerRelease);
    window.addEventListener('blur', handleWindowBlur);
    return (): void => {
      window.removeEventListener('pointerup', handlePointerRelease);
      window.removeEventListener('pointercancel', handlePointerRelease);
      window.removeEventListener('blur', handleWindowBlur);
    };
  }, []);

  const handleStagePointerDown = useCallback(
    (event: ReactPointerEvent<HTMLElement>): void => {
      activePointersRef.current.add(event.pointerId);
      if (
        activePointersRef.current.size > 1 ||
        !event.isPrimary ||
        event.button !== 0
      ) {
        tapCandidateRef.current = null;
        return;
      }
      tapCandidateRef.current = {
        pointerId: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        time: performance.now(),
      };
    },
    [],
  );

  const handleStagePointerCancel = useCallback(
    (event: ReactPointerEvent<HTMLElement>): void => {
      activePointersRef.current.delete(event.pointerId);
      tapCandidateRef.current = null;
    },
    [],
  );

  const handleStagePointerUp = useCallback(
    (event: ReactPointerEvent<HTMLElement>): void => {
      activePointersRef.current.delete(event.pointerId);
      const candidate = tapCandidateRef.current;
      if (candidate === null || candidate.pointerId !== event.pointerId) {
        return;
      }
      tapCandidateRef.current = null;
      if (activePointersRef.current.size > 0) {
        return;
      }
      const distance = Math.hypot(
        event.clientX - candidate.x,
        event.clientY - candidate.y,
      );
      const elapsed = performance.now() - candidate.time;
      if (distance >= 6 || elapsed >= 300) {
        return;
      }
      if (playback.status !== 'playing') {
        return;
      }
      const overlayOpen =
        studio.dockOpen ||
        studio.tourOpen ||
        studio.customDialogOpen ||
        (!isFocusedPlaying &&
          !studio.isSolving &&
          (studio.scrambleMenuOpen ||
            studio.headerMoreOpen ||
            (hasSolution && studio.mobileSpeedOpen)));
      if (overlayOpen) {
        return;
      }
      toggleFocusMode();
    },
    [
      hasSolution,
      isFocusedPlaying,
      playback.status,
      studio.customDialogOpen,
      studio.dockOpen,
      studio.headerMoreOpen,
      studio.isSolving,
      studio.mobileSpeedOpen,
      studio.scrambleMenuOpen,
      studio.tourOpen,
      toggleFocusMode,
    ],
  );

  const handleResetCamera = useCallback((): void => {
    viewportRef.current?.resetCamera();
  }, []);

  const handlePlaySolve = useCallback((): void => {
    dismissBanner();
    play();
  }, [dismissBanner, play]);

  const handleReplay = useCallback((): void => {
    dismissBanner();
    resetToScramble();
    play();
  }, [dismissBanner, play, resetToScramble]);

  const handleOpenDock = useCallback((): void => {
    setDockOpen(true);
  }, [setDockOpen]);

  const handleCloseDock = useCallback((): void => {
    setDockOpen(false);
  }, [setDockOpen]);

  const handleScrambleEasy = useCallback((): void => {
    scrambleEasy();
  }, [scrambleEasy]);

  const handleOpenCustomNotation = useCallback((): void => {
    setCustomDialogOpen(true);
  }, [setCustomDialogOpen]);

  const handleCloseCustomNotation = useCallback((): void => {
    setCustomDialogOpen(false);
  }, [setCustomDialogOpen]);

  const handleSolve = useCallback(
    (modeOverride?: SolverMode): void => {
      void startSolve(modeOverride);
    },
    [startSolve],
  );

  const handleSwitchToQuick = useCallback((): void => {
    setSolverMode('fast');
    void startSolve('fast');
  }, [setSolverMode, startSolve]);

  const handleStepForward = useCallback((): void => {
    stepForward();
  }, [stepForward]);

  const handleStepBackward = useCallback((): void => {
    stepBackward();
  }, [stepBackward]);

  const handleSelectSolver = useCallback(
    (mode: SolverMode): void => {
      selectComparisonMode(mode);
    },
    [selectComparisonMode],
  );

  const handleTriggerParityError = useCallback((): void => {
    const twistedCube = createSolvedCube();
    twistedCube.co[0] = 1;
    const validation = validateAndInspectFacelets(toFacelets(twistedCube));
    const detail =
      validation.error ??
      "This cube layout can't be solved without taking stickers off.";
    setBanner({
      kind: 'validation-error',
      isSimulated: true,
      message: `Simulated validator check: ${detail} (Your current cube was not changed.)`,
      ...(validation.code !== undefined ? { code: validation.code } : {}),
    });
  }, [setBanner, validateAndInspectFacelets]);

  return (
    <div className="relative h-dvh w-full overflow-hidden bg-surface text-on-surface">
      <StudioHeader
        isSolved={playback.isSolved}
        isSolving={studio.isSolving}
        theme={studio.theme}
        devMode={studio.devMode}
        dockOpen={studio.dockOpen}
        focusMode={isFocusedPlaying}
        moreMenuOpen={studio.headerMoreOpen}
        onMoreMenuOpenChange={studio.setHeaderMoreOpen}
        onResetCamera={handleResetCamera}
        onToggleTheme={studio.toggleTheme}
        onToggleDevMode={studio.toggleDevMode}
        onReplayTour={studio.replayTour}
        onOpenDock={handleOpenDock}
      />

      <div
        role="status"
        aria-live="polite"
        className="sr-only"
        data-testid="focus-mode-announcer"
      >
        {studio.focusAnnouncement}
      </div>

      <StatusBanner
        banner={studio.banner}
        devMode={studio.devMode}
        dockOpen={studio.dockOpen}
        onDismiss={dismissBanner}
        onPlaySolve={handlePlaySolve}
        onReplay={handleReplay}
        onResetCube={resetToSolved}
      />

      <main
        id="cube-stage"
        tabIndex={-1}
        onPointerDown={handleStagePointerDown}
        onPointerUp={handleStagePointerUp}
        onPointerCancel={handleStagePointerCancel}
        className="h-full w-full focus:outline-none"
      >
        <CubeViewport
          ref={viewportRef}
          controller={studio.playbackController}
          theme={studio.theme}
          stageInsets={stageInsets}
        />
      </main>

      {isFocusedPlaying ? (
        <FocusPlaybackPill
          moves={playback.solution}
          cursorIndex={playback.cursorIndex}
          speedMultiplier={playback.speedMultiplier}
          onPause={pause}
          onSpeedChange={studio.setSpeed}
          onExpandControls={expandFocusControls}
        />
      ) : (
        <div
          data-testid="stage-bottom-stack"
          className={`fixed inset-x-0 bottom-[max(12px,env(safe-area-inset-bottom))] md:bottom-[max(16px,env(safe-area-inset-bottom))] [@media(max-height:500px)]:bottom-[max(8px,env(safe-area-inset-bottom))] z-20 flex flex-col items-center gap-3 max-md:gap-2 [@media(max-height:500px)]:gap-1.5 px-3 md:px-4 pointer-events-none transition-[padding] duration-300 ease-[var(--ease-spatial-default)] ${
            studio.dockOpen ? 'xl:pr-[var(--stage-right-inset)]' : ''
          }`}
        >
          <StageActionBar
            isSolved={playback.isSolved}
            isSolving={studio.isSolving}
            hasSolution={hasSolution}
            solverMode={studio.solverMode}
            activeSolveMode={studio.activeSolveMode}
            activeSolutionMode={playback.activeSolverMode}
            optimalCapabilities={studio.capabilities.optimal}
            solveProgress={studio.solveProgress}
            solveStartedAtMs={studio.solveStartedAtMs}
            optimalSlowWarning={studio.optimalSlowWarning}
            optimalTableCached={studio.optimalTableCached}
            devMode={studio.devMode}
            scrambleMenuOpen={studio.scrambleMenuOpen}
            onScrambleMenuOpenChange={studio.setScrambleMenuOpen}
            onScrambleRandom={studio.scrambleRandom}
            onScrambleEasy={handleScrambleEasy}
            onSelectPreset={studio.loadClassicPreset}
            onOpenCustomNotation={handleOpenCustomNotation}
            onSelectSolverMode={setSolverMode}
            onSolve={handleSolve}
            onCancelSolve={studio.cancelSolve}
            onSwitchToQuick={handleSwitchToQuick}
          />

          <SimulationToolbar
            moves={playback.solution}
            cursorIndex={playback.cursorIndex}
            status={playback.status}
            speedMultiplier={playback.speedMultiplier}
            isSolving={studio.isSolving}
            reducedMotion={playback.reducedMotion}
            speedPopoverOpen={studio.mobileSpeedOpen}
            onSpeedPopoverOpenChange={studio.setMobileSpeedOpen}
            onResetToScramble={resetToScramble}
            onStepBackward={handleStepBackward}
            onTogglePlayback={studio.togglePlayback}
            onStepForward={handleStepForward}
            onSpeedChange={studio.setSpeed}
            onScrubTo={studio.scrubTo}
          />
        </div>
      )}

      <ControlDock
        open={studio.dockOpen}
        devMode={studio.devMode}
        isSolved={playback.isSolved}
        isSolving={studio.isSolving}
        facelets={playback.facelets}
        comparisonCache={playback.comparisonCache}
        activeSolverMode={playback.activeSolverMode}
        wasmTier={studio.wasmTier}
        optimalCapabilities={studio.capabilities.optimal}
        optimalTableCached={studio.optimalTableCached}
        onClose={handleCloseDock}
        onResetToSolved={resetToSolved}
        onTurn={studio.applyManualMove}
        onSelectSolver={handleSelectSolver}
        onSelectWasmTier={studio.setWasmTier}
        onLoadDemoPreset={studio.loadClassicPreset}
        onTriggerParityError={handleTriggerParityError}
      />

      <CustomNotationDialog
        open={studio.customDialogOpen}
        devMode={studio.devMode}
        onClose={handleCloseCustomNotation}
        onApply={studio.applyCustomInput}
      />

      <OnboardingTour
        open={studio.tourOpen}
        step={studio.tourStep}
        devMode={studio.devMode}
        onNext={studio.nextTourStep}
        onPrev={studio.prevTourStep}
        onDismiss={studio.dismissTour}
      />
    </div>
  );
}

export function App(props?: AppProps): ReactElement {
  return (
    <StudioErrorBoundary>
      <StudioShell studioOptions={props?.studioOptions} />
    </StudioErrorBoundary>
  );
}

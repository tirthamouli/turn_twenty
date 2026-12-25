import { Component, useCallback, useRef } from 'react';
import type { ReactElement, ReactNode } from 'react';
import { createSolvedCube, toFacelets } from './core';
import type { SolverMode } from './core';
import { CubeViewport } from './scene';
import type { CubeViewportHandle } from './scene';
import {
  ControlDock,
  CustomNotationDialog,
  OnboardingTour,
  SimulationToolbar,
  StageActionBar,
  StatusBanner,
  StudioHeader,
  useStudioState,
} from './ui';
import type { UseStudioStateOptions } from './ui';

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

  const {
    playback,
    setBanner,
    validateAndInspectFacelets,
    dismissBanner,
    play,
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
  } = studio;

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
        onResetCamera={handleResetCamera}
        onToggleTheme={studio.toggleTheme}
        onToggleDevMode={studio.toggleDevMode}
        onReplayTour={studio.replayTour}
        onOpenDock={handleOpenDock}
      />

      <StatusBanner
        banner={studio.banner}
        devMode={studio.devMode}
        dockOpen={studio.dockOpen}
        onDismiss={dismissBanner}
        onPlaySolve={handlePlaySolve}
        onReplay={handleReplay}
        onResetCube={resetToSolved}
      />

      <main id="cube-stage" tabIndex={-1} className="h-full w-full focus:outline-none">
        <CubeViewport
          ref={viewportRef}
          controller={studio.playbackController}
          theme={studio.theme}
        />
      </main>

      <div
        data-testid="stage-bottom-stack"
        className={`fixed inset-x-0 bottom-[max(16px,env(safe-area-inset-bottom))] z-20 flex flex-col items-center gap-3 px-4 pointer-events-none transition-[padding] duration-300 ease-[var(--ease-spatial-default)] ${
          studio.dockOpen ? 'xl:pr-[var(--stage-right-inset)]' : ''
        }`}
      >
        <StageActionBar
          isSolved={playback.isSolved}
          isSolving={studio.isSolving}
          hasSolution={playback.solution.length > 0}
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
          onResetToScramble={resetToScramble}
          onStepBackward={handleStepBackward}
          onTogglePlayback={studio.togglePlayback}
          onStepForward={handleStepForward}
          onSpeedChange={studio.setSpeed}
          onScrubTo={studio.scrubTo}
        />
      </div>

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

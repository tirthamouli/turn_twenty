// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MockInstance } from 'vitest';
import { App } from '../src/App';
import {
  applyMoves,
  createClassicPresetCube,
  createSolvedCube,
  fromFacelets,
  invertMoves,
  isSolved,
  parseMoves,
  SOLVED_FACELETS,
  toFacelets,
} from '../src/core';
import type { FaceletString, Move, Rng, SolveResult } from '../src/core';
import { PlaybackController } from '../src/playback';
import type { CubeViewportProps } from '../src/scene';
import {
  CUBE48OPT_PINNED_TABLES,
  OptimalSolverAdapter,
  SolverOrchestrator,
} from '../src/solvers';
import type { OptimalWorkerLike } from '../src/solvers';
import type {
  OptimalCapabilities,
  OptimalWorkerRequest,
  OptimalWorkerResponse,
  SolveOptions,
  SolverAdapter,
} from '../src/solvers/types';
import * as uiBarrel from '../src/ui';

const mockIdbState = vi.hoisted(() => ({
  hasFn: vi.fn<(tableName: string, byteLength: number) => Promise<boolean>>(() =>
    Promise.resolve(false),
  ),
  overrideCapabilities: null as OptimalCapabilities | null,
}));

vi.mock('../src/solvers', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/solvers')>();
  return {
    ...actual,
    checkOptimalCapabilities: (
      ...args: Parameters<typeof actual.checkOptimalCapabilities>
    ) =>
      mockIdbState.overrideCapabilities ??
      actual.checkOptimalCapabilities(...args),
    createIndexedDbTableCache: () => ({
      has: (tableName: string, byteLength: number) =>
        mockIdbState.hasFn(tableName, byteLength),
      restoreInto: () => Promise.resolve(false),
      persistFrom: () => Promise.resolve(false),
      delete: () => Promise.resolve(),
    }),
  };
});

const mockSceneState = vi.hoisted(() => ({
  viewportShouldThrow: false,
  resetCamera: vi.fn<() => void>(),
}));

vi.mock('../src/scene', async () => {
  const { useImperativeHandle } = await import('react');

  function MockCubeViewport({ ref, theme }: CubeViewportProps): ReactElement {
    if (mockSceneState.viewportShouldThrow) {
      throw new Error('Simulated WebGL viewport failure');
    }

    useImperativeHandle(
      ref,
      () => ({
        resetCamera(): void {
          mockSceneState.resetCamera();
        },
      }),
      [],
    );

    return (
      <div
        data-testid="mock-cube-viewport"
        data-theme={theme}
        aria-label="Mocked 3D cube viewport"
      />
    );
  }

  return {
    CubeViewport: MockCubeViewport,
  };
});

const TOUR_STORAGE_KEY = 'turn20_tour_done';
const DEV_MODE_STORAGE_KEY = 'turn20_dev_mode';

const SUPPORTED_CAPABILITIES: OptimalCapabilities = {
  supported: true,
  crossOriginIsolated: true,
  sharedArrayBufferAvailable: true,
  defaultTier: 'cube48opt1',
  hardwareConcurrency: 8,
  deviceMemoryGb: 8,
};

const TEST_SCRAMBLE_NOTATION = "R U R' U'";
const TEST_SCRAMBLE_MOVES: readonly Move[] = ['R', 'U', "R'", "U'"];
const TEST_SCRAMBLE_FACELETS: FaceletString = toFacelets(
  applyMoves(createSolvedCube(), TEST_SCRAMBLE_MOVES),
);

// Both mock solutions legitimately solve TEST_SCRAMBLE_FACELETS.
const FAST_SOLUTION_MOVES: readonly Move[] = ['U', 'R', "U'", "R'", 'U', "U'"];
const OPTIMAL_SOLUTION_MOVES: readonly Move[] = ['U', 'R', "U'", "R'"];

function createDeterministicRng(): Rng {
  let seed = 0x12345678;
  return (): number => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0x100000000;
  };
}

function getButton(element: HTMLElement): HTMLButtonElement {
  if (!(element instanceof HTMLButtonElement)) {
    throw new Error('Expected element to be an HTMLButtonElement.');
  }
  return element;
}

function assertSolutionSolvesState(
  facelets: FaceletString,
  moves: readonly Move[],
): void {
  const finalState = applyMoves(fromFacelets(facelets), moves);
  if (!isSolved(finalState)) {
    throw new Error(
      `Mock solver produced moves that do not solve ${facelets}: ${moves.join(' ')}`,
    );
  }
}

interface MockSolverRig {
  readonly orchestrator: SolverOrchestrator;
  readonly fastSolveCalls: FaceletString[];
  readonly optimalSolveCalls: FaceletString[];
}

function createMockSolverRig(): MockSolverRig {
  const fastSolveCalls: FaceletString[] = [];
  const optimalSolveCalls: FaceletString[] = [];

  const fastAdapter: SolverAdapter = {
    mode: 'fast',
    init(): Promise<void> {
      return Promise.resolve();
    },
    solve(facelets: FaceletString, options: SolveOptions): Promise<SolveResult> {
      fastSolveCalls.push(facelets);
      if (facelets === TEST_SCRAMBLE_FACELETS) {
        assertSolutionSolvesState(facelets, FAST_SOLUTION_MOVES);
        options.onProgress?.({
          phase: 'searching',
          subPhase: 'phase1',
          currentDepth: 4,
          nodesExplored: 120,
          elapsedMs: 12,
        });
        return Promise.resolve({
          mode: 'fast',
          moves: FAST_SOLUTION_MOVES,
          moveCount: FAST_SOLUTION_MOVES.length,
          solveTimeMs: 18,
          isProvablyOptimal: false,
        });
      }
      return Promise.reject(
        new Error(`Unexpected facelet state in fast mock solver: ${facelets}`),
      );
    },
    dispose(): void {
      // No-op mock cleanup.
    },
  };

  const optimalAdapter: SolverAdapter = {
    mode: 'optimal',
    init(): Promise<void> {
      return Promise.resolve();
    },
    solve(facelets: FaceletString, options: SolveOptions): Promise<SolveResult> {
      optimalSolveCalls.push(facelets);
      if (facelets === TEST_SCRAMBLE_FACELETS) {
        assertSolutionSolvesState(facelets, OPTIMAL_SOLUTION_MOVES);
        options.onProgress?.({
          phase: 'searching',
          currentDepth: 4,
          nodesExplored: 4800,
          elapsedMs: 240,
        });
        return Promise.resolve({
          mode: 'optimal',
          moves: OPTIMAL_SOLUTION_MOVES,
          moveCount: OPTIMAL_SOLUTION_MOVES.length,
          solveTimeMs: 420,
          isProvablyOptimal: true,
        });
      }
      return Promise.reject(
        new Error(`Unexpected facelet state in optimal mock solver: ${facelets}`),
      );
    },
    dispose(): void {
      // No-op mock cleanup.
    },
  };

  const orchestrator = new SolverOrchestrator({
    fastAdapter,
    optimalAdapter,
    capabilities: SUPPORTED_CAPABILITIES,
  });

  return {
    orchestrator,
    fastSolveCalls,
    optimalSolveCalls,
  };
}

function applyCustomNotationThroughUi(notation: string): void {
  const splitButton = screen.getByTestId('scramble-split-button');
  fireEvent.click(within(splitButton).getByRole('button', { name: 'Scramble options' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Custom Notation…' }));

  const dialog = screen.getByRole('dialog');
  const textarea = within(dialog).getByRole('textbox');
  fireEvent.change(textarea, { target: { value: notation } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Apply Scramble' }));
}

function assertTourStepButtonsMinHeight(dialog: HTMLElement): void {
  const buttons = within(dialog).getAllByRole('button');
  expect(buttons.length).toBeGreaterThan(0);
  for (const button of buttons) {
    expect(button.classList.contains('min-h-12')).toBe(true);
  }
}

let consoleErrorSpy: MockInstance<typeof console.error>;
let consoleWarnSpy: MockInstance<typeof console.warn>;
let suppressConsoleAssertions = false;
let originalMatchMediaDescriptor: PropertyDescriptor | undefined;

beforeEach(() => {
  window.localStorage.clear();
  originalMatchMediaDescriptor = Object.getOwnPropertyDescriptor(window, 'matchMedia');
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: (): void => {},
      removeEventListener: (): void => {},
      addListener: (): void => {},
      removeListener: (): void => {},
      dispatchEvent: (): boolean => false,
    }),
  });
  mockSceneState.viewportShouldThrow = false;
  mockSceneState.resetCamera.mockClear();
  suppressConsoleAssertions = false;
  consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
  consoleWarnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  if (originalMatchMediaDescriptor !== undefined) {
    Object.defineProperty(window, 'matchMedia', originalMatchMediaDescriptor);
  } else {
    Reflect.deleteProperty(window, 'matchMedia');
  }
  const errorCalls = [...consoleErrorSpy.mock.calls];
  const warnCalls = [...consoleWarnSpy.mock.calls];
  consoleErrorSpy.mockRestore();
  consoleWarnSpy.mockRestore();
  if (!suppressConsoleAssertions) {
    expect(errorCalls).toEqual([]);
    expect(warnCalls).toEqual([]);
  }
});

describe('Turn20 Studio App Integration', () => {
  it('T01: auto-opens the 3-step OnboardingTour on first visit, navigates forward/back, and persists turn20_tour_done on Done', () => {
    const rig = createMockSolverRig();
    const controller = new PlaybackController();
    render(
      <App
        studioOptions={{
          solverOrchestrator: rig.orchestrator,
          playbackController: controller,
          rng: createDeterministicRng(),
        }}
      />,
    );

    const dialog = screen.getByTestId('onboarding-tour');
    expect(dialog.getAttribute('role')).toBe('dialog');
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(dialog.getAttribute('data-tour-step')).toBe('0');

    const titleId = dialog.getAttribute('aria-labelledby');
    const descId = dialog.getAttribute('aria-describedby');
    expect(titleId).not.toBeNull();
    expect(descId).not.toBeNull();
    expect(document.getElementById(titleId ?? '')?.textContent.trim()).toBe(
      'Orbit & Turn',
    );
    expect(
      (document.getElementById(descId ?? '')?.textContent.trim().length ?? 0) > 0,
    ).toBe(true);
    expect(screen.getByTestId('tour-step-indicator').textContent.trim()).toBe(
      'Step 1 of 3',
    );
    expect(screen.queryByTestId('tour-back-button')).toBeNull();
    assertTourStepButtonsMinHeight(dialog);

    // Step 1 -> Step 2.
    fireEvent.click(screen.getByTestId('tour-next-button'));
    expect(dialog.getAttribute('data-tour-step')).toBe('1');
    expect(screen.getByTestId('tour-step-indicator').textContent.trim()).toBe(
      'Step 2 of 3',
    );
    expect(
      document.getElementById(dialog.getAttribute('aria-labelledby') ?? '')?.textContent.trim(),
    ).toBe('Scramble & Solve');
    assertTourStepButtonsMinHeight(dialog);

    // Step 2 -> Back -> Step 1.
    fireEvent.click(screen.getByTestId('tour-back-button'));
    expect(dialog.getAttribute('data-tour-step')).toBe('0');
    expect(
      document.getElementById(dialog.getAttribute('aria-labelledby') ?? '')?.textContent.trim(),
    ).toBe('Orbit & Turn');

    // Step 1 -> Step 2 -> Step 3.
    fireEvent.click(screen.getByTestId('tour-next-button'));
    fireEvent.click(screen.getByTestId('tour-next-button'));
    expect(dialog.getAttribute('data-tour-step')).toBe('2');
    expect(screen.getByTestId('tour-step-indicator').textContent.trim()).toBe(
      'Step 3 of 3',
    );
    expect(
      document.getElementById(dialog.getAttribute('aria-labelledby') ?? '')?.textContent.trim(),
    ).toBe('Animate & Scrub');
    expect(screen.queryByTestId('tour-next-button')).toBeNull();
    assertTourStepButtonsMinHeight(dialog);

    // Done closes tour and persists turn20_tour_done = 'true'.
    fireEvent.click(screen.getByTestId('tour-done-button'));
    expect(screen.queryByTestId('onboarding-tour')).toBeNull();
    expect(window.localStorage.getItem(TOUR_STORAGE_KEY)).toBe('true');
  });

  it('T02: skips auto-open when turn20_tour_done is true, replays from Step 1 via header ?, and dismisses via Skip, close ×, and Escape', () => {
    window.localStorage.setItem(TOUR_STORAGE_KEY, 'true');
    const rig = createMockSolverRig();
    const controller = new PlaybackController();
    render(
      <App
        studioOptions={{
          solverOrchestrator: rig.orchestrator,
          playbackController: controller,
          rng: createDeterministicRng(),
        }}
      />,
    );

    expect(screen.queryByTestId('onboarding-tour')).toBeNull();

    const replayButton = screen.getByRole('button', { name: 'Help and replay tour' });

    // Replay -> dismiss via Skip.
    fireEvent.click(replayButton);
    expect(screen.getByTestId('onboarding-tour').getAttribute('data-tour-step')).toBe('0');
    fireEvent.click(screen.getByTestId('tour-next-button'));
    expect(screen.getByTestId('onboarding-tour').getAttribute('data-tour-step')).toBe('1');
    fireEvent.click(screen.getByTestId('tour-skip-button'));
    expect(screen.queryByTestId('onboarding-tour')).toBeNull();
    expect(window.localStorage.getItem(TOUR_STORAGE_KEY)).toBe('true');

    // Replay resets to Step 1 -> dismiss via × close button.
    fireEvent.click(replayButton);
    expect(screen.getByTestId('onboarding-tour').getAttribute('data-tour-step')).toBe('0');
    fireEvent.click(screen.getByTestId('tour-close-button'));
    expect(screen.queryByTestId('onboarding-tour')).toBeNull();
    expect(window.localStorage.getItem(TOUR_STORAGE_KEY)).toBe('true');

    // Replay -> dismiss via Escape key.
    fireEvent.click(replayButton);
    expect(screen.getByTestId('onboarding-tour').getAttribute('data-tour-step')).toBe('0');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('onboarding-tour')).toBeNull();
    expect(window.localStorage.getItem(TOUR_STORAGE_KEY)).toBe('true');
  });

  it('T03: suppresses cube keyboard shortcuts while the tour is open, then restores Plain WASD+QE and Dev Mode Singmaster turns after dismissal', () => {
    const rig = createMockSolverRig();
    const controller = new PlaybackController();
    render(
      <App
        studioOptions={{
          solverOrchestrator: rig.orchestrator,
          playbackController: controller,
          rng: createDeterministicRng(),
        }}
      />,
    );

    expect(screen.getByTestId('onboarding-tour')).toBeTruthy();

    // Shortcuts must be suppressed while tour is open.
    fireEvent.keyDown(window, { key: 'w' });
    fireEvent.keyDown(window, { key: 'r' });
    fireEvent.keyDown(window, { key: ' ', code: 'Space' });
    expect(controller.getSnapshot().activeAnimation).toBeNull();
    expect(controller.getSnapshot().queue).toEqual([]);
    expect(controller.getSnapshot().isSolved).toBe(true);
    expect(screen.getByTestId('cube-status-chip').getAttribute('data-cube-status')).toBe(
      'solved',
    );

    // Dismiss tour, then Plain Mode 'w' turns U face.
    fireEvent.click(screen.getByTestId('tour-skip-button'));
    expect(screen.queryByTestId('onboarding-tour')).toBeNull();

    fireEvent.keyDown(window, { key: 'w' });
    expect(controller.getSnapshot().activeAnimation?.move).toBe('U');
    act(() => {
      controller.completeActiveAnimation();
    });
    expect(controller.getSnapshot().isSolved).toBe(false);
    expect(screen.getByTestId('cube-status-chip').getAttribute('data-cube-status')).toBe(
      'scrambled',
    );

    // Toggle Dev Mode and press Singmaster 'r' -> R turn.
    fireEvent.click(screen.getByRole('switch', { name: 'Dev Mode' }));
    fireEvent.keyDown(window, { key: 'r' });
    expect(controller.getSnapshot().activeAnimation?.move).toBe('R');
    act(() => {
      controller.completeActiveAnimation();
    });
    const expectedFacelets = toFacelets(applyMoves(createSolvedCube(), ['U', 'R']));
    expect(controller.getSnapshot().facelets).toBe(expectedFacelets);
  });

  it('T04: drives Scramble split button, Checkerboard preset banner, and validated Custom Notation dialog', () => {
    window.localStorage.setItem(TOUR_STORAGE_KEY, 'true');
    const rig = createMockSolverRig();
    const controller = new PlaybackController();
    render(
      <App
        studioOptions={{
          solverOrchestrator: rig.orchestrator,
          playbackController: controller,
          rng: createDeterministicRng(),
        }}
      />,
    );

    // Solved state elevates Scramble and hides solver toggle + Solve Cube.
    const actionBar = screen.getByTestId('stage-action-bar');
    expect(actionBar.getAttribute('data-stage-state')).toBe('solved');
    expect(screen.getByTestId('scramble-split-button').getAttribute('data-variant')).toBe(
      'primary',
    );
    expect(screen.queryByRole('group', { name: 'Solver mode' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Solve Cube' })).toBeNull();

    // Primary Scramble click randomizes and reveals Quick | Shortest + Solve Cube.
    fireEvent.click(
      within(screen.getByTestId('scramble-split-button')).getByRole('button', {
        name: 'Scramble',
      }),
    );
    expect(actionBar.getAttribute('data-stage-state')).toBe('scrambled');
    expect(controller.getSnapshot().isSolved).toBe(false);
    expect(screen.getByRole('group', { name: 'Solver mode' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Quick' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Shortest' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Solve Cube' })).toBeTruthy();

    // Scramble ▾ -> Checkerboard preset loads pattern with status banner.
    const splitButton = screen.getByTestId('scramble-split-button');
    fireEvent.click(
      within(splitButton).getByRole('button', { name: 'Scramble options' }),
    );
    fireEvent.click(screen.getByRole('menuitem', { name: 'Checkerboard' }));

    const checkerboardFacelets = createClassicPresetCube('checkerboard').facelets;
    expect(controller.getSnapshot().facelets).toBe(checkerboardFacelets);
    const patternBanner = screen
      .getByTestId('status-banner-zone')
      .querySelector('[data-banner-kind="pattern-loaded"]');
    expect(patternBanner).not.toBeNull();
    expect(patternBanner?.textContent).toContain('Checkerboard');

    // Scramble ▾ -> Custom Notation rejects invalid input inline, then applies "R U R' U'".
    fireEvent.click(
      within(splitButton).getByRole('button', { name: 'Scramble options' }),
    );
    fireEvent.click(screen.getByRole('menuitem', { name: 'Custom Notation…' }));

    const dialog = screen.getByRole('dialog');
    const textarea = within(dialog).getByRole('textbox');
    fireEvent.change(textarea, { target: { value: 'Z9 INVALID' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Apply Scramble' }));
    expect(within(dialog).getByRole('alert')).toBeTruthy();
    // Preserve last valid cube state on invalid submission.
    expect(controller.getSnapshot().facelets).toBe(checkerboardFacelets);

    fireEvent.change(textarea, { target: { value: TEST_SCRAMBLE_NOTATION } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Apply Scramble' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(controller.getSnapshot().facelets).toBe(TEST_SCRAMBLE_FACELETS);
  });

  it('T05: runs Fast and Optimal dual solves on "R U R\' U\'", populates ComparisonCard with savings badge, and switches active path via Watch/Watching', async () => {
    window.localStorage.setItem(TOUR_STORAGE_KEY, 'true');
    const rig = createMockSolverRig();
    const controller = new PlaybackController();
    render(
      <App
        studioOptions={{
          solverOrchestrator: rig.orchestrator,
          playbackController: controller,
          rng: createDeterministicRng(),
        }}
      />,
    );

    applyCustomNotationThroughUi(TEST_SCRAMBLE_NOTATION);

    // Run Quick (Fast) solve.
    fireEvent.click(screen.getByRole('button', { name: 'Solve Cube' }));
    await waitFor(() => {
      expect(
        screen
          .getByTestId('status-banner-zone')
          .querySelector('[data-banner-kind="solution-ready"]'),
      ).not.toBeNull();
    });

    expect(rig.fastSolveCalls).toEqual([TEST_SCRAMBLE_FACELETS]);
    expect(screen.getByRole('button', { name: 'Play Solve' })).toBeTruthy();
    expect(screen.getByTestId('simulation-toolbar')).toBeTruthy();
    expect(screen.getByTestId('stage-action-bar').getAttribute('data-stage-state')).toBe(
      'solution-loaded',
    );
    expect(screen.getByTestId('move-step-counter').textContent.trim()).toBe('0 / 6');

    const fastSlot = screen.getByTestId('comparison-slot-fast');
    const optimalSlot = screen.getByTestId('comparison-slot-optimal');
    expect(fastSlot.getAttribute('data-active')).toBe('true');
    expect(fastSlot.textContent).toContain('6 turns · instant');
    expect(optimalSlot.textContent).toContain('—');

    // Run Shortest (Optimal) solve.
    fireEvent.click(screen.getByRole('button', { name: 'Shortest' }));
    fireEvent.click(screen.getByRole('button', { name: 'Re-Solve · Shortest' }));
    await waitFor(() => {
      expect(optimalSlot.getAttribute('data-active')).toBe('true');
    });

    expect(rig.optimalSolveCalls).toEqual([TEST_SCRAMBLE_FACELETS]);
    expect(optimalSlot.textContent).toContain('4 turns · 420 ms');
    expect(screen.getByTestId('comparison-delta-badge').textContent.trim()).toBe(
      '-2 turns',
    );
    expect(screen.getByTestId('comparison-select-optimal').textContent.trim()).toBe(
      'Watching',
    );
    expect(screen.getByTestId('comparison-select-fast').textContent.trim()).toBe(
      'Watch',
    );
    expect(screen.getByTestId('move-step-counter').textContent.trim()).toBe('0 / 4');

    // Switch back to Fast path via Watch button.
    fireEvent.click(screen.getByTestId('comparison-select-fast'));
    expect(fastSlot.getAttribute('data-active')).toBe('true');
    expect(optimalSlot.getAttribute('data-active')).toBe('false');
    expect(screen.getByTestId('comparison-select-fast').textContent.trim()).toBe(
      'Watching',
    );
    expect(screen.getByTestId('comparison-select-optimal').textContent.trim()).toBe(
      'Watch',
    );
    expect(screen.getByTestId('move-step-counter').textContent.trim()).toBe('0 / 6');

    // Dev Mode switches savings badge to HTM.
    fireEvent.click(screen.getByRole('switch', { name: 'Dev Mode' }));
    expect(screen.getByTestId('comparison-delta-badge').textContent.trim()).toBe(
      '-2 HTM',
    );
  });

  it('T06: morphs Play/Pause button, scrubs deterministically via MovePillStrip, steps with Instant speed, and shows Solved celebration banner with Replay CTA', async () => {
    window.localStorage.setItem(TOUR_STORAGE_KEY, 'true');
    const rig = createMockSolverRig();
    const controller = new PlaybackController();
    render(
      <App
        studioOptions={{
          solverOrchestrator: rig.orchestrator,
          playbackController: controller,
          rng: createDeterministicRng(),
        }}
      />,
    );

    applyCustomNotationThroughUi(TEST_SCRAMBLE_NOTATION);
    fireEvent.click(screen.getByRole('button', { name: 'Shortest' }));
    fireEvent.click(screen.getByRole('button', { name: 'Solve Cube' }));
    await waitFor(() => {
      expect(screen.getByTestId('simulation-toolbar')).toBeTruthy();
    });

    // Play -> Pause morph.
    const playPauseButton = getButton(screen.getByTestId('play-pause-button'));
    expect(playPauseButton.getAttribute('data-morph-shape')).toBe('circle');
    expect(playPauseButton.getAttribute('aria-label')).toBe('Play solution');

    fireEvent.click(playPauseButton);
    expect(playPauseButton.getAttribute('data-morph-shape')).toBe('squircle');
    expect(playPauseButton.getAttribute('aria-label')).toBe('Pause playback');
    expect(controller.getSnapshot().status).toBe('playing');

    fireEvent.click(playPauseButton);
    expect(playPauseButton.getAttribute('data-morph-shape')).toBe('circle');
    expect(playPauseButton.getAttribute('aria-label')).toBe('Play solution');
    expect(controller.getSnapshot().status).toBe('paused');

    // Scrub deterministically via MovePillStrip.
    const pillStrip = screen.getByTestId('move-pill-strip');
    const step2Button = within(pillStrip).getByRole('button', { name: /Step 2 of 4/i });
    fireEvent.click(step2Button);
    expect(screen.getByTestId('move-step-counter').textContent.trim()).toBe('2 / 4');
    expect(step2Button.getAttribute('aria-current')).toBe('step');

    // Select Instant speed preset and step forward / backward.
    const instantPreset = screen.getByRole('button', { name: 'Instant' });
    fireEvent.click(instantPreset);
    expect(instantPreset.getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId('speed-readout').textContent.trim()).toBe('Instant');

    const stepForwardButton = screen.getByRole('button', { name: 'Step forward' });
    const stepBackButton = screen.getByRole('button', { name: 'Step back' });

    fireEvent.click(stepForwardButton);
    expect(screen.getByTestId('move-step-counter').textContent.trim()).toBe('3 / 4');

    fireEvent.click(stepBackButton);
    expect(screen.getByTestId('move-step-counter').textContent.trim()).toBe('2 / 4');

    // Reach final step -> Solved celebration banner with Replay CTA.
    fireEvent.click(stepForwardButton);
    fireEvent.click(stepForwardButton);
    expect(screen.getByTestId('move-step-counter').textContent.trim()).toBe('4 / 4');
    expect(controller.getSnapshot().isSolved).toBe(true);

    const solvedBanner = screen
      .getByTestId('status-banner-zone')
      .querySelector('[data-banner-kind="solved"]');
    expect(solvedBanner).not.toBeNull();
    expect(solvedBanner?.textContent).toContain('Solved');
    expect(screen.getByRole('button', { name: 'Replay' })).toBeTruthy();
  });

  it('T07: toggles Dev Mode with localStorage persistence, Singmaster labels, live 54-char URFDLB diagnostics, and CORNER_TWIST_PARITY validation banner', () => {
    window.localStorage.setItem(TOUR_STORAGE_KEY, 'true');
    const rig = createMockSolverRig();
    const controller = new PlaybackController();
    render(
      <App
        studioOptions={{
          solverOrchestrator: rig.orchestrator,
          playbackController: controller,
          rng: createDeterministicRng(),
        }}
      />,
    );

    expect(screen.queryByTestId('dev-diagnostics-card')).toBeNull();

    const devSwitch = screen.getByRole('switch', { name: 'Dev Mode' });
    fireEvent.click(devSwitch);
    expect(devSwitch.getAttribute('aria-checked')).toBe('true');
    expect(window.localStorage.getItem(DEV_MODE_STORAGE_KEY)).toBe('true');

    // DevDiagnosticsCard renders live 54-char URFDLB FaceletString.
    expect(screen.getByTestId('dev-diagnostics-card')).toBeTruthy();
    expect(screen.getByTestId('dev-facelet-string').textContent).toBe(SOLVED_FACELETS);

    // Load Checkerboard via DevDiagnosticsCard so solver mode labels appear.
    fireEvent.click(screen.getByTestId('dev-demo-checkerboard'));
    const checkerboardFacelets = createClassicPresetCube('checkerboard').facelets;
    expect(screen.getByTestId('dev-facelet-string').textContent).toBe(checkerboardFacelets);

    expect(screen.getByRole('button', { name: 'Fast · Kociemba' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Optimal · WASM ≤20' })).toBeTruthy();
    expect(screen.getByTestId('manual-turning-pad').textContent).toContain('U/D/L/R/F/B');

    // Validator QA <details> starts collapsed; expanding reveals non-destructive Simulate Corner Twist.
    const validatorDetails = screen.getByTestId('dev-validator-qa');
    expect(validatorDetails.hasAttribute('open')).toBe(false);
    const validatorSummary = validatorDetails.querySelector('summary');
    expect(validatorSummary).not.toBeNull();
    if (validatorSummary !== null) {
      fireEvent.click(validatorSummary);
    }
    expect(validatorDetails.hasAttribute('open')).toBe(true);

    const simulateBtn = screen.getByTestId('dev-test-parity-error');
    expect(simulateBtn.textContent).toContain('Simulate Corner Twist');
    expect(simulateBtn.classList.contains('bg-error-container')).toBe(false);

    // Simulate Corner Twist shows CORNER_TWIST_PARITY alert with Dismiss Test (not Reset Cube) and preserves cube.
    fireEvent.click(simulateBtn);
    const errorBanner = screen
      .getByTestId('status-banner-zone')
      .querySelector('[data-banner-kind="validation-error"]');
    expect(errorBanner).not.toBeNull();
    expect(errorBanner?.getAttribute('role')).toBe('alert');
    expect(screen.getByTestId('banner-error-code').textContent.trim()).toBe(
      'CORNER_TWIST_PARITY',
    );
    expect(screen.queryByRole('button', { name: 'Reset Cube' })).toBeNull();
    expect(controller.getSnapshot().facelets).toBe(checkerboardFacelets);

    // Dismiss Test clears the banner while preserving the Checkerboard state intact.
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss Test' }));
    expect(controller.getSnapshot().facelets).toBe(checkerboardFacelets);
    expect(
      screen
        .getByTestId('status-banner-zone')
        .querySelector('[data-banner-kind="validation-error"]'),
    ).toBeNull();
  });

  it('T08: wires skip link target, dock collapse/expand Tools pill, Reset camera ref, and Reset to Solved', () => {
    window.localStorage.setItem(TOUR_STORAGE_KEY, 'true');
    const rig = createMockSolverRig();
    const controller = new PlaybackController();
    render(
      <App
        studioOptions={{
          solverOrchestrator: rig.orchestrator,
          playbackController: controller,
          rng: createDeterministicRng(),
        }}
      />,
    );

    const skipLink = screen.getByRole('link', { name: 'Skip to 3D cube stage' });
    expect(skipLink.getAttribute('href')).toBe('#cube-stage');
    const stage = document.getElementById('cube-stage');
    expect(stage?.tagName).toBe('MAIN');
    expect(stage?.getAttribute('tabindex')).toBe('-1');

    // Collapse & re-open ControlDock.
    expect(screen.getByTestId('control-dock')).toBeTruthy();
    expect(screen.queryByTestId('open-tools-pill')).toBeNull();

    fireEvent.click(screen.getByTestId('collapse-dock-button'));
    expect(screen.queryByTestId('control-dock')).toBeNull();
    const toolsPill = screen.getByTestId('open-tools-pill');
    expect(toolsPill.textContent).toContain('Tools');

    fireEvent.click(toolsPill);
    expect(screen.getByTestId('control-dock')).toBeTruthy();

    // Reset camera delegates to CubeViewport ref.resetCamera().
    fireEvent.click(screen.getByRole('button', { name: 'Reset camera' }));
    expect(mockSceneState.resetCamera).toHaveBeenCalledTimes(1);

    // Scramble then Reset to Solved restores solved state.
    fireEvent.click(
      within(screen.getByTestId('scramble-split-button')).getByRole('button', {
        name: 'Scramble',
      }),
    );
    expect(controller.getSnapshot().isSolved).toBe(false);

    fireEvent.click(screen.getByTestId('reset-to-solved-button'));
    expect(controller.getSnapshot().isSolved).toBe(true);
    expect(screen.getByTestId('cube-status-chip').getAttribute('data-cube-status')).toBe(
      'solved',
    );
  });

  it('T09: catches CubeViewport render errors with StudioErrorBoundary and recovers on Try Again', () => {
    window.localStorage.setItem(TOUR_STORAGE_KEY, 'true');
    suppressConsoleAssertions = true;
    mockSceneState.viewportShouldThrow = true;

    const rig = createMockSolverRig();
    const controller = new PlaybackController();
    render(
      <App
        studioOptions={{
          solverOrchestrator: rig.orchestrator,
          playbackController: controller,
          rng: createDeterministicRng(),
        }}
      />,
    );

    const boundary = screen.getByTestId('studio-error-boundary');
    expect(boundary.getAttribute('role')).toBe('alert');
    expect(boundary.textContent).toContain('Something went wrong');

    const retryButton = getButton(screen.getByTestId('error-boundary-retry'));
    expect(retryButton.textContent.trim()).toBe('Try Again');
    expect(retryButton.classList.contains('min-h-12')).toBe(true);

    // Clear simulated fault and click Try Again to recover live studio.
    mockSceneState.viewportShouldThrow = false;
    fireEvent.click(retryButton);

    expect(screen.queryByTestId('studio-error-boundary')).toBeNull();
    expect(screen.getByTestId('mock-cube-viewport')).toBeTruthy();
    expect(screen.getByTestId('cube-status-chip')).toBeTruthy();
  });

  it('T10: exports the complete UI barrel surface from src/ui/index.ts with zero unexpected console warnings or errors', () => {
    const expectedFunctions: readonly string[] = [
      'isEditableTarget',
      'resolveKeyboardAction',
      'attachKeyboardShortcuts',
      'useStudioState',
      'StudioHeader',
      'StatusBanner',
      'ScrambleSplitButton',
      'CustomNotationDialog',
      'StageActionBar',
      'StageTelemetryPill',
      'MovePillStrip',
      'SpeedController',
      'SimulationToolbar',
      'ManualTurningPad',
      'ComparisonCard',
      'DevDiagnosticsCard',
      'ControlDock',
      'OnboardingTour',
    ];

    for (const exportName of expectedFunctions) {
      expect(
        typeof Reflect.get(uiBarrel, exportName),
        `Expected src/ui export "${exportName}" to be a function`,
      ).toBe('function');
    }

    const expectedMemoComponents: readonly string[] = [
      'M3ExpressiveProgress',
      'M3ExpressiveLoader',
    ];

    for (const exportName of expectedMemoComponents) {
      const exported: unknown = Reflect.get(uiBarrel, exportName);
      expect(
        typeof exported === 'object' && exported !== null,
        `Expected src/ui export "${exportName}" to be a React.memo object`,
      ).toBe(true);
      expect(
        typeof exported === 'object' &&
          exported !== null &&
          Reflect.get(exported, '$$typeof') === Symbol.for('react.memo'),
        `Expected src/ui export "${exportName}" to be wrapped in React.memo`,
      ).toBe(true);
      expect(
        typeof exported === 'object' &&
          exported !== null &&
          typeof Reflect.get(exported, 'type') === 'function',
        `Expected src/ui export "${exportName}".type to be a function`,
      ).toBe(true);
    }

    const expectedObjects: readonly string[] = [
      'PLAIN_KEY_TO_FACE',
      'DEV_KEY_TO_FACE',
      'FACE_TO_PLAIN_KEY',
      'FACE_TO_DEV_KEY',
      'THEME_SURFACE_COLORS',
    ];

    for (const exportName of expectedObjects) {
      expect(
        typeof Reflect.get(uiBarrel, exportName),
        `Expected src/ui export "${exportName}" to be an object`,
      ).toBe('object');
    }

    expect(Reflect.get(uiBarrel, 'STORAGE_KEY_DEV_MODE')).toBe('turn20_dev_mode');
    expect(Reflect.get(uiBarrel, 'STORAGE_KEY_TOUR_DONE')).toBe('turn20_tour_done');
    expect(Reflect.get(uiBarrel, 'STORAGE_KEY_THEME')).toBe('turn20_theme');
    expect(Reflect.get(uiBarrel, 'OPTIMAL_SOFT_TIMEOUT_MS')).toBe(8000);
    expect(Reflect.get(uiBarrel, 'MOVE_STRIP_NUDGE_PX')).toBe(220);
    expect(Reflect.get(uiBarrel, 'MOVE_STRIP_DRAG_THRESHOLD_PX')).toBe(6);
    expect(Reflect.get(uiBarrel, 'SPEED_SLIDER_STEP')).toBe(0.25);
    expect(Reflect.get(uiBarrel, 'TOUR_STEP_COUNT')).toBe(3);
  });

  it('T11: syncs optimalTableCached from Not Cached to IndexedDB Cached during onProgress, persists across Cancel Search, and probes IDB on mount/tier switch', async () => {
    window.localStorage.setItem(TOUR_STORAGE_KEY, 'true');
    window.localStorage.setItem(DEV_MODE_STORAGE_KEY, 'true');

    // Part A: injected orchestrator with real OptimalSolverAdapter + controlled fake worker.
    const messageListeners = new Set<
      (event: { readonly data: OptimalWorkerResponse }) => void
    >();
    const emitWorkerMessage = (data: OptimalWorkerResponse): void => {
      for (const listener of messageListeners) {
        listener({ data });
      }
    };
    const worker: OptimalWorkerLike = {
      postMessage(message: OptimalWorkerRequest): void {
        if (message.type === 'init') {
          queueMicrotask(() => {
            emitWorkerMessage({
              type: 'ready',
              requestId: message.requestId,
              tier: message.tier,
              cachedInIndexedDb: false,
              initTimeMs: 5,
            });
          });
          return;
        }
        queueMicrotask(() => {
          emitWorkerMessage({
            type: 'progress',
            requestId: message.requestId,
            cachedInIndexedDb: true,
            progress: {
              phase: 'searching',
              currentDepth: 17,
              nodesExplored: 419_134_474,
              elapsedMs: 1200,
              message: 'Completed depth 16 · exploring depth 17…',
            },
          });
        });
      },
      addEventListener(
        type: 'message' | 'error',
        listener:
          | ((event: { readonly data: OptimalWorkerResponse }) => void)
          | ((event: { readonly message?: string; readonly error?: unknown }) => void),
      ): void {
        if (type === 'message') {
          messageListeners.add(
            listener as (event: { readonly data: OptimalWorkerResponse }) => void,
          );
        }
      },
      removeEventListener(
        type: 'message' | 'error',
        listener:
          | ((event: { readonly data: OptimalWorkerResponse }) => void)
          | ((event: { readonly message?: string; readonly error?: unknown }) => void),
      ): void {
        if (type === 'message') {
          messageListeners.delete(
            listener as (event: { readonly data: OptimalWorkerResponse }) => void,
          );
        }
      },
      terminate(): void {
        messageListeners.clear();
      },
    };

    const optimalAdapter = new OptimalSolverAdapter({
      createWorker: () => worker,
      capabilities: SUPPORTED_CAPABILITIES,
      defaultTier: 'cube48opt1',
    });
    const orchestrator = new SolverOrchestrator({
      optimalAdapter,
      capabilities: SUPPORTED_CAPABILITIES,
    });
    const controller = new PlaybackController();

    const firstMount = render(
      <App
        studioOptions={{
          solverOrchestrator: orchestrator,
          playbackController: controller,
          rng: createDeterministicRng(),
        }}
      />,
    );

    const dock = screen.getByTestId('control-dock');
    expect(within(dock).getByText('Not Cached')).toBeTruthy();

    applyCustomNotationThroughUi(TEST_SCRAMBLE_NOTATION);
    fireEvent.click(screen.getByRole('button', { name: 'Optimal · WASM ≤20' }));
    fireEvent.click(screen.getByRole('button', { name: 'Solve Cube' }));

    await waitFor(() => {
      expect(screen.getByTestId('telemetry-idb-cached')).toBeTruthy();
      expect(within(screen.getByTestId('control-dock')).getByText('IndexedDB Cached')).toBeTruthy();
    });

    // Cancel mid-search — cache badge must remain IndexedDB Cached.
    fireEvent.click(screen.getByRole('button', { name: 'Cancel Search' }));
    expect(within(screen.getByTestId('control-dock')).getByText('IndexedDB Cached')).toBeTruthy();

    firstMount.unmount();

    // Part B: without injected orchestrator, probes IDB has() on mount and on tier switch.
    mockIdbState.hasFn.mockReset();
    mockIdbState.hasFn.mockImplementation((tableName) =>
      Promise.resolve(tableName === CUBE48OPT_PINNED_TABLES.cube48opt3.tableName),
    );
    mockIdbState.overrideCapabilities = SUPPORTED_CAPABILITIES;

    try {
      render(
        <App
          studioOptions={{
            playbackController: new PlaybackController(),
            rng: createDeterministicRng(),
          }}
        />,
      );

      await waitFor(() => {
        expect(mockIdbState.hasFn).toHaveBeenCalledTimes(1);
      });

      fireEvent.click(screen.getByTestId('wasm-tier-cube48opt3'));
      await waitFor(() => {
        expect(mockIdbState.hasFn).toHaveBeenCalledWith(
          CUBE48OPT_PINNED_TABLES.cube48opt3.tableName,
          CUBE48OPT_PINNED_TABLES.cube48opt3.byteLength,
        );
        expect(
          within(screen.getByTestId('control-dock')).getByText('IndexedDB Cached'),
        ).toBeTruthy();
      });

      fireEvent.click(screen.getByTestId('wasm-tier-cube48opt1'));
      await waitFor(() => {
        expect(mockIdbState.hasFn).toHaveBeenCalledWith(
          CUBE48OPT_PINNED_TABLES.cube48opt1.tableName,
          CUBE48OPT_PINNED_TABLES.cube48opt1.byteLength,
        );
        expect(
          within(screen.getByTestId('control-dock')).getByText('Not Cached'),
        ).toBeTruthy();
      });
    } finally {
      mockIdbState.overrideCapabilities = null;
    }
  });

  it('T12: keeps optimalTableCached false when switching from a cached Optimal tier to an uncached tier and running a Fast solve', async () => {
    window.localStorage.setItem(TOUR_STORAGE_KEY, 'true');
    window.localStorage.setItem(DEV_MODE_STORAGE_KEY, 'true');

    const scrambleMoves = parseMoves(TEST_SCRAMBLE_NOTATION);
    const solutionMoves = invertMoves(scrambleMoves);
    const messageListeners = new Set<
      (event: { readonly data: OptimalWorkerResponse }) => void
    >();
    const emitOptimal = (data: OptimalWorkerResponse): void => {
      for (const listener of messageListeners) {
        listener({ data });
      }
    };
    const optimalWorker: OptimalWorkerLike = {
      postMessage(message: OptimalWorkerRequest): void {
        if (message.type === 'init') {
          queueMicrotask(() => {
            emitOptimal({
              type: 'ready',
              requestId: message.requestId,
              tier: message.tier,
              cachedInIndexedDb: message.tier === 'cube48opt3',
              initTimeMs: 3,
            });
          });
          return;
        }
        queueMicrotask(() => {
          emitOptimal({
            type: 'result',
            requestId: message.requestId,
            tier: message.tier,
            cachedInIndexedDb: message.tier === 'cube48opt3',
            result: {
              mode: 'optimal',
              moves: solutionMoves,
              moveCount: solutionMoves.length,
              solveTimeMs: 12,
              isProvablyOptimal: true,
            },
          });
        });
      },
      addEventListener(type, listener): void {
        if (type === 'message') {
          messageListeners.add(
            listener as (event: { readonly data: OptimalWorkerResponse }) => void,
          );
        }
      },
      removeEventListener(type, listener): void {
        if (type === 'message') {
          messageListeners.delete(
            listener as (event: { readonly data: OptimalWorkerResponse }) => void,
          );
        }
      },
      terminate(): void {
        messageListeners.clear();
      },
    };

    const optimalAdapter = new OptimalSolverAdapter({
      createWorker: () => optimalWorker,
      capabilities: { ...SUPPORTED_CAPABILITIES, defaultTier: 'cube48opt3' },
      defaultTier: 'cube48opt3',
    });
    const fastAdapter: SolverAdapter = {
      mode: 'fast',
      init: () => Promise.resolve(),
      solve: () =>
        Promise.resolve({
          mode: 'fast',
          moves: solutionMoves,
          moveCount: solutionMoves.length,
          solveTimeMs: 8,
          isProvablyOptimal: false,
        }),
      dispose: () => {
        // No-op.
      },
    };
    const orchestrator = new SolverOrchestrator({
      fastAdapter,
      optimalAdapter,
      capabilities: { ...SUPPORTED_CAPABILITIES, defaultTier: 'cube48opt3' },
    });
    const isCachedSpy = vi.spyOn(orchestrator, 'isOptimalTableCached');
    const getCacheStateSpy = vi.spyOn(orchestrator, 'getOptimalTableCacheState');

    render(
      <App
        studioOptions={{
          solverOrchestrator: orchestrator,
          playbackController: new PlaybackController(),
          rng: createDeterministicRng(),
        }}
      />,
    );

    const dock = screen.getByTestId('control-dock');
    applyCustomNotationThroughUi(TEST_SCRAMBLE_NOTATION);

    // 1. Complete Optimal solve on cached cube48opt3 -> IndexedDB Cached
    fireEvent.click(screen.getByRole('button', { name: 'Optimal · WASM ≤20' }));
    fireEvent.click(screen.getByRole('button', { name: 'Solve Cube' }));
    await waitFor(() => {
      expect(within(dock).getByText('IndexedDB Cached')).toBeTruthy();
    });

    // 2. Switch to uncached cube48opt1; stale cube48opt3 state stays isolated.
    expect(orchestrator.getOptimalTableCacheState('cube48opt1')).toBeNull();
    fireEvent.click(screen.getByTestId('wasm-tier-cube48opt1'));

    isCachedSpy.mockClear();
    getCacheStateSpy.mockClear();

    // 3. Re-solve using Fast mode — must NEVER read or sync optimal table cache state.
    fireEvent.click(screen.getByRole('button', { name: 'Re-Solve · Fast' }));
    await waitFor(() => {
      expect(screen.getByTestId('status-banner-zone').textContent).toContain('Solution ready');
    });
    expect(isCachedSpy).not.toHaveBeenCalled();
    expect(getCacheStateSpy).not.toHaveBeenCalled();
    expect(orchestrator.getOptimalTableCacheState('cube48opt1')).toBeNull();
    expect(orchestrator.getOptimalTableCacheState('cube48opt3')).toBe(true);
  });
});

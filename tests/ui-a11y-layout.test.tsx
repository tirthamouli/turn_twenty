// @vitest-environment jsdom
import fs from 'node:fs';
import path from 'node:path';
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { useState } from 'react';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App';
import {
  applyMoves,
  createSolvedCube,
  fromFacelets,
  isSolved,
  toFacelets,
} from '../src/core';
import type { FaceletString, Move, Rng, SolveResult } from '../src/core';
import { PlaybackController } from '../src/playback';
import type { CubeViewportProps } from '../src/scene';
import { SolverOrchestrator } from '../src/solvers';
import type {
  OptimalCapabilities,
  SolveOptions,
  SolverAdapter,
} from '../src/solvers/types';
import {
  ControlDock,
  CustomNotationDialog,
  OnboardingTour,
  resolveKeyboardAction,
  ScrambleSplitButton,
  SimulationToolbar,
  SpeedController,
  StageActionBar,
  StatusBanner,
  StudioHeader,
  useStudioState,
} from '../src/ui';
import type { StudioBanner } from '../src/ui';

vi.mock('../src/scene', async () => {
  const { useImperativeHandle } = await import('react');

  function MockCubeViewport({ ref, theme }: CubeViewportProps): ReactElement {
    useImperativeHandle(
      ref,
      () => ({
        resetCamera(): void {
          // No-op mock camera reset.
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
const INDEX_CSS_PATH = path.resolve(process.cwd(), 'src/index.css');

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

const FAST_SOLUTION_MOVES: readonly Move[] = ['U', 'R', "U'", "R'", 'U', "U'"];
const OPTIMAL_SOLUTION_MOVES: readonly Move[] = ['U', 'R', "U'", "R'"];

const SAMPLE_BANNER: StudioBanner = {
  kind: 'pattern-loaded',
  presetId: 'checkerboard',
  presetName: 'Checkerboard',
  moveCount: 6,
  message: 'Loaded Checkerboard pattern (6 turns).',
};

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function createDeterministicRng(): Rng {
  let seed = 0x12345678;
  return (): number => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0x100000000;
  };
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

interface DeferredSolve {
  readonly promise: Promise<SolveResult>;
  readonly resolve: (result: SolveResult) => void;
  readonly reject: (reason?: unknown) => void;
}

function createDeferredSolve(): DeferredSolve {
  let resolveFn: (result: SolveResult) => void = () => {};
  let rejectFn: (reason?: unknown) => void = () => {};
  const promise = new Promise<SolveResult>((resolve, reject) => {
    resolveFn = resolve;
    rejectFn = reject;
  });
  return {
    promise,
    resolve: resolveFn,
    reject: rejectFn,
  };
}

interface MockSolverRig {
  readonly orchestrator: SolverOrchestrator;
  readonly fastSolveCalls: FaceletString[];
  readonly optimalSolveCalls: FaceletString[];
  setPendingOptimalSolve: (deferred: DeferredSolve | null) => void;
}

function createMockSolverRig(): MockSolverRig {
  const fastSolveCalls: FaceletString[] = [];
  const optimalSolveCalls: FaceletString[] = [];
  let pendingOptimal: DeferredSolve | null = null;

  const fastAdapter: SolverAdapter = {
    mode: 'fast',
    init(): Promise<void> {
      return Promise.resolve();
    },
    solve(facelets: FaceletString, options: SolveOptions): Promise<SolveResult> {
      fastSolveCalls.push(facelets);
      if (facelets !== TEST_SCRAMBLE_FACELETS) {
        return Promise.reject(
          new Error(`Unexpected facelet state in fast mock solver: ${facelets}`),
        );
      }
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
      if (facelets !== TEST_SCRAMBLE_FACELETS) {
        return Promise.reject(
          new Error(`Unexpected facelet state in optimal mock solver: ${facelets}`),
        );
      }
      assertSolutionSolvesState(facelets, OPTIMAL_SOLUTION_MOVES);
      options.onProgress?.({
        phase: 'searching',
        currentDepth: 4,
        nodesExplored: 4800,
        elapsedMs: 240,
      });
      if (pendingOptimal !== null) {
        const deferred = pendingOptimal;
        pendingOptimal = null;
        options.signal.addEventListener(
          'abort',
          () => {
            const abortErr = new Error('Aborted');
            abortErr.name = 'AbortError';
            deferred.reject(abortErr);
          },
          { once: true },
        );
        return deferred.promise;
      }
      return Promise.resolve({
        mode: 'optimal',
        moves: OPTIMAL_SOLUTION_MOVES,
        moveCount: OPTIMAL_SOLUTION_MOVES.length,
        solveTimeMs: 420,
        isProvablyOptimal: true,
      });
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
    setPendingOptimalSolve(deferred: DeferredSolve | null): void {
      pendingOptimal = deferred;
    },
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

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  const candidates = container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR);
  return Array.from(candidates).filter(
    (el) => !el.hasAttribute('hidden') && el.getAttribute('aria-hidden') !== 'true',
  );
}

function dispatchKeyDown(
  target: EventTarget,
  init: KeyboardEventInit,
): KeyboardEvent {
  const event = new KeyboardEvent('keydown', {
    bubbles: true,
    cancelable: true,
    ...init,
  });
  act(() => {
    target.dispatchEvent(event);
  });
  return event;
}

function readIndexCss(): string {
  return fs.readFileSync(INDEX_CSS_PATH, 'utf8');
}

function getCssRuleBodiesForSelector(css: string, selector: string): string[] {
  const bodies: string[] = [];
  const ruleRegex = /([^{}]+)\{([^{}]*)\}/g;
  for (const match of css.matchAll(ruleRegex)) {
    const rawSelectors = match[1];
    const body = match[2];
    if (rawSelectors === undefined || body === undefined) {
      continue;
    }
    const selectorList = rawSelectors
      .split(',')
      .map((part) => part.trim())
      .filter((part) => part.length > 0);
    if (selectorList.includes(selector)) {
      bodies.push(body);
    }
  }
  return bodies;
}

let originalMatchMediaDescriptor: PropertyDescriptor | undefined;

function installMatchMediaMock(overlayMatches: boolean): void {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      matches: query === '(max-width: 1279px)' ? overlayMatches : false,
      media: query,
      onchange: null,
      addEventListener: (): void => {},
      removeEventListener: (): void => {},
      dispatchEvent: (): boolean => false,
    }),
  });
}

function removeMatchMedia(): void {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: undefined,
  });
}

function restoreMatchMedia(): void {
  if (originalMatchMediaDescriptor !== undefined) {
    Object.defineProperty(window, 'matchMedia', originalMatchMediaDescriptor);
  } else {
    Reflect.deleteProperty(window, 'matchMedia');
  }
}

beforeEach(() => {
  window.localStorage.clear();
  originalMatchMediaDescriptor = Object.getOwnPropertyDescriptor(window, 'matchMedia');
});

afterEach(() => {
  cleanup();
  restoreMatchMedia();
});

describe('T01: Defect #1 — Shared Bottom Stack & Zero Overlap', () => {
  it('places StageActionBar (with telemetry pill during re-solve) and SimulationToolbar inside one fixed stage-bottom-stack without overlapping or duplicating inset padding', async () => {
    window.localStorage.setItem(TOUR_STORAGE_KEY, 'true');
    const rig = createMockSolverRig();
    const controller = new PlaybackController();

    render(
      <App
        studioOptions={{
          solverOrchestrator: rig.orchestrator,
          playbackController: controller,
          rng: createDeterministicRng(),
          initialDockOpen: true,
        }}
      />,
    );

    applyCustomNotationThroughUi(TEST_SCRAMBLE_NOTATION);
    fireEvent.click(screen.getByRole('button', { name: 'Solve Cube' }));

    await waitFor(() => {
      expect(screen.getByTestId('simulation-toolbar')).toBeTruthy();
    });

    const stacks = document.querySelectorAll('[data-testid="stage-bottom-stack"]');
    expect(stacks).toHaveLength(1);

    const stack = screen.getByTestId('stage-bottom-stack');
    expect(stack.classList.contains('fixed')).toBe(true);
    expect(stack.classList.contains('inset-x-0')).toBe(true);
    expect(stack.classList.contains('flex-col')).toBe(true);
    expect(stack.classList.contains('gap-3')).toBe(true);
    expect(stack.classList.contains('pointer-events-none')).toBe(true);
    expect(stack.classList.contains('xl:pr-[var(--stage-right-inset)]')).toBe(true);

    const actionBar = screen.getByTestId('stage-action-bar');
    const toolbar = screen.getByTestId('simulation-toolbar');
    const toolbarWrapper = toolbar.parentElement;

    expect(stack.contains(actionBar)).toBe(true);
    expect(stack.contains(toolbar)).toBe(true);

    expect(actionBar.classList.contains('fixed')).toBe(false);
    expect(actionBar.className).not.toContain('bottom-[152px]');
    expect(actionBar.className).not.toContain('bottom-[160px]');
    expect(actionBar.classList.contains('xl:pr-[var(--stage-right-inset)]')).toBe(false);

    expect(toolbarWrapper).not.toBeNull();
    expect(toolbarWrapper?.classList.contains('fixed')).toBe(false);
    expect(toolbarWrapper?.className ?? '').not.toContain('bottom-[152px]');
    expect(toolbarWrapper?.className ?? '').not.toContain('bottom-[160px]');
    expect(
      toolbarWrapper?.classList.contains('xl:pr-[var(--stage-right-inset)]'),
    ).toBe(false);

    // Collapsing dock removes inset padding from shared stack.
    fireEvent.click(screen.getByTestId('collapse-dock-button'));
    expect(stack.classList.contains('xl:pr-[var(--stage-right-inset)]')).toBe(false);

    // Re-opening dock restores inset padding on shared stack.
    fireEvent.click(screen.getByTestId('open-tools-pill'));
    expect(stack.classList.contains('xl:pr-[var(--stage-right-inset)]')).toBe(true);

    // Trigger active re-solve while solution is loaded so telemetry pill + action bar + toolbar coexist.
    const deferredOptimal = createDeferredSolve();
    rig.setPendingOptimalSolve(deferredOptimal);

    fireEvent.click(screen.getByRole('button', { name: 'Re-Solve · Shortest' }));

    const telemetryPill = await screen.findByTestId('stage-telemetry-pill');
    expect(actionBar.getAttribute('data-stage-state')).toBe('solving');
    expect(stack.contains(telemetryPill)).toBe(true);
    expect(actionBar.contains(telemetryPill)).toBe(true);
    expect(stack.contains(toolbar)).toBe(true);
    expect(toolbar.getAttribute('data-locked')).toBe('true');

    expect(actionBar.classList.contains('fixed')).toBe(false);
    expect(actionBar.className).not.toContain('bottom-[152px]');
    expect(actionBar.className).not.toContain('bottom-[160px]');
    expect(actionBar.classList.contains('xl:pr-[var(--stage-right-inset)]')).toBe(false);

    // Complete pending solve cleanly.
    act(() => {
      deferredOptimal.resolve({
        mode: 'optimal',
        moves: OPTIMAL_SOLUTION_MOVES,
        moveCount: OPTIMAL_SOLUTION_MOVES.length,
        solveTimeMs: 420,
        isProvablyOptimal: true,
      });
    });

    await waitFor(() => {
      expect(actionBar.getAttribute('data-stage-state')).toBe('solution-loaded');
    });
  });

  it('supports optional dockOpen on standalone StageActionBar and SimulationToolbar', () => {
    const noop = (): void => {};

    const { unmount: unmountActionDefault } = render(
      <StageActionBar
        isSolved={true}
        isSolving={false}
        hasSolution={false}
        solverMode="fast"
        activeSolveMode={null}
        optimalCapabilities={SUPPORTED_CAPABILITIES}
        solveProgress={null}
        optimalSlowWarning={false}
        optimalTableCached={false}
        devMode={false}
        onScrambleRandom={noop}
        onScrambleEasy={noop}
        onSelectPreset={noop}
        onOpenCustomNotation={noop}
        onSelectSolverMode={noop}
        onSolve={noop}
        onCancelSolve={noop}
      />,
    );

    const standaloneActionDefault = screen.getByTestId('stage-action-bar');
    expect(standaloneActionDefault.classList.contains('fixed')).toBe(false);
    expect(
      standaloneActionDefault.classList.contains('xl:pr-[var(--stage-right-inset)]'),
    ).toBe(false);
    unmountActionDefault();

    const { unmount: unmountActionDockOpen } = render(
      <StageActionBar
        isSolved={true}
        isSolving={false}
        hasSolution={false}
        solverMode="fast"
        activeSolveMode={null}
        optimalCapabilities={SUPPORTED_CAPABILITIES}
        solveProgress={null}
        optimalSlowWarning={false}
        optimalTableCached={false}
        devMode={false}
        dockOpen={true}
        onScrambleRandom={noop}
        onScrambleEasy={noop}
        onSelectPreset={noop}
        onOpenCustomNotation={noop}
        onSelectSolverMode={noop}
        onSolve={noop}
        onCancelSolve={noop}
      />,
    );

    const standaloneActionDockOpen = screen.getByTestId('stage-action-bar');
    expect(standaloneActionDockOpen.classList.contains('fixed')).toBe(false);
    expect(
      standaloneActionDockOpen.classList.contains('xl:pr-[var(--stage-right-inset)]'),
    ).toBe(true);
    unmountActionDockOpen();

    const { unmount: unmountToolbarDefault } = render(
      <SimulationToolbar
        moves={OPTIMAL_SOLUTION_MOVES}
        cursorIndex={0}
        status="idle"
        speedMultiplier={1}
        isSolving={false}
        onResetToScramble={noop}
        onStepBackward={noop}
        onTogglePlayback={noop}
        onStepForward={noop}
        onSpeedChange={noop}
        onScrubTo={noop}
      />,
    );

    const toolbarDefaultWrapper = screen.getByTestId('simulation-toolbar').parentElement;
    expect(toolbarDefaultWrapper?.classList.contains('fixed')).toBe(false);
    expect(
      toolbarDefaultWrapper?.classList.contains('xl:pr-[var(--stage-right-inset)]'),
    ).toBe(false);
    unmountToolbarDefault();

    render(
      <SimulationToolbar
        moves={OPTIMAL_SOLUTION_MOVES}
        cursorIndex={0}
        status="idle"
        speedMultiplier={1}
        isSolving={false}
        dockOpen={true}
        onResetToScramble={noop}
        onStepBackward={noop}
        onTogglePlayback={noop}
        onStepForward={noop}
        onSpeedChange={noop}
        onScrubTo={noop}
      />,
    );

    const toolbarDockOpenWrapper = screen.getByTestId('simulation-toolbar').parentElement;
    expect(toolbarDockOpenWrapper?.classList.contains('fixed')).toBe(false);
    expect(
      toolbarDockOpenWrapper?.classList.contains('xl:pr-[var(--stage-right-inset)]'),
    ).toBe(true);
  });
});

describe('T02: Defect #2 & #7 — Single-Row Mobile StudioHeader Layout & <h1> Wordmark', () => {
  it('renders Turn20 as <h1 translate="no">, keeps a single Tools pill, stays single-row on mobile with compact More trigger, hides desktop inline utilities on mobile, and keeps Skip link first focusable', () => {
    const noop = (): void => {};

    render(
      <StudioHeader
        isSolved={true}
        theme="dark"
        devMode={false}
        dockOpen={false}
        onResetCamera={noop}
        onToggleTheme={noop}
        onToggleDevMode={noop}
        onReplayTour={noop}
        onOpenDock={noop}
      />,
    );

    const header = screen.getByRole('banner');
    expect(header.classList.contains('flex-nowrap')).toBe(true);

    const heading = screen.getByRole('heading', { level: 1, name: 'Turn20' });
    expect(heading.getAttribute('translate')).toBe('no');

    const toolsPills = document.querySelectorAll('[data-testid="open-tools-pill"]');
    expect(toolsPills).toHaveLength(1);
    const toolsPill = screen.getByTestId('open-tools-pill');

    const rightGroup = toolsPill.parentElement;
    expect(rightGroup).not.toBeNull();
    expect(rightGroup?.classList.contains('order-2')).toBe(true);
    expect(rightGroup?.classList.contains('ml-auto')).toBe(true);
    expect(rightGroup?.classList.contains('md:order-3')).toBe(true);
    expect(rightGroup?.classList.contains('md:ml-0')).toBe(true);

    const brandPill = heading.parentElement;
    expect(brandPill).not.toBeNull();
    expect(brandPill?.classList.contains('order-1')).toBe(true);

    const resetButton = screen.getByRole('button', { name: 'Reset camera' });
    const utilityGroup = resetButton.parentElement;
    expect(utilityGroup).not.toBeNull();
    expect(utilityGroup?.classList.contains('hidden')).toBe(true);
    expect(utilityGroup?.classList.contains('md:flex')).toBe(true);
    expect(utilityGroup?.classList.contains('md:ml-auto')).toBe(true);

    const moreButton = screen.getByTestId('mobile-header-more-button');
    expect(moreButton.parentElement?.classList.contains('md:hidden')).toBe(true);
    expect(moreButton.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('menu')).toBeNull();

    // 4 desktop utility controls + 1 mobile More trigger + 1 Tools pill = 6 closed controls.
    const buttons = within(header).getAllByRole('button');
    const switches = within(header).getAllByRole('switch');
    expect(buttons.length + switches.length).toBe(6);

    // Desktop utility group stays before mobile/Tools group in DOM order.
    if (utilityGroup !== null && rightGroup !== null) {
      expect(
        Boolean(
          utilityGroup.compareDocumentPosition(rightGroup) &
            Node.DOCUMENT_POSITION_FOLLOWING,
        ),
      ).toBe(true);
    }

    // Skip link remains the first focusable element inside <header>.
    const skipLink = within(header).getByRole('link', { name: 'Skip to 3D cube stage' });
    const focusables = getFocusableElements(header);
    expect(focusables[0]).toBe(skipLink);
  });
});

describe('T03: Defect #3 — Mobile/Tablet Initial ControlDock Closed & Overlay Escape', () => {
  it('defaults dockOpen to false on <1280px, true on >=1280px and when matchMedia is absent, and respects explicit initialDockOpen', () => {
    window.localStorage.setItem(TOUR_STORAGE_KEY, 'true');

    // < 1280px -> closed by default
    installMatchMediaMock(true);
    const { result: mobileResult, unmount: unmountMobile } = renderHook(() =>
      useStudioState({ enableKeyboardShortcuts: false }),
    );
    expect(mobileResult.current.dockOpen).toBe(false);
    unmountMobile();

    const { unmount: unmountMobileApp } = render(
      <App
        studioOptions={{
          solverOrchestrator: createMockSolverRig().orchestrator,
          playbackController: new PlaybackController(),
          rng: createDeterministicRng(),
        }}
      />,
    );
    expect(screen.queryByTestId('control-dock')).toBeNull();
    expect(screen.getByTestId('open-tools-pill')).toBeTruthy();
    unmountMobileApp();

    // Explicit initialDockOpen override on < 1280px
    const { result: mobileOverride, unmount: unmountMobileOverride } = renderHook(() =>
      useStudioState({
        enableKeyboardShortcuts: false,
        initialDockOpen: true,
      }),
    );
    expect(mobileOverride.current.dockOpen).toBe(true);
    unmountMobileOverride();

    // >= 1280px -> open by default
    installMatchMediaMock(false);
    const { result: desktopResult, unmount: unmountDesktop } = renderHook(() =>
      useStudioState({ enableKeyboardShortcuts: false }),
    );
    expect(desktopResult.current.dockOpen).toBe(true);
    unmountDesktop();

    // Explicit initialDockOpen override on >= 1280px
    const { result: desktopOverride, unmount: unmountDesktopOverride } = renderHook(() =>
      useStudioState({
        enableKeyboardShortcuts: false,
        initialDockOpen: false,
      }),
    );
    expect(desktopOverride.current.dockOpen).toBe(false);
    unmountDesktopOverride();

    // matchMedia absent -> open by default
    removeMatchMedia();
    const { result: absentResult, unmount: unmountAbsent } = renderHook(() =>
      useStudioState({ enableKeyboardShortcuts: false }),
    );
    expect(absentResult.current.dockOpen).toBe(true);
    unmountAbsent();
  });

  it('closes ControlDock on Escape only on <1280px viewports', () => {
    window.localStorage.setItem(TOUR_STORAGE_KEY, 'true');

    // Desktop >= 1280px: Escape keeps dock open.
    installMatchMediaMock(false);
    const { unmount: unmountDesktop } = render(
      <App
        studioOptions={{
          solverOrchestrator: createMockSolverRig().orchestrator,
          playbackController: new PlaybackController(),
          rng: createDeterministicRng(),
        }}
      />,
    );
    expect(screen.getByTestId('control-dock')).toBeTruthy();
    dispatchKeyDown(document, { key: 'Escape' });
    expect(screen.getByTestId('control-dock')).toBeTruthy();
    unmountDesktop();

    // Mobile/tablet < 1280px: Escape closes dock.
    installMatchMediaMock(true);
    const { unmount: unmountMobile } = render(
      <App
        studioOptions={{
          solverOrchestrator: createMockSolverRig().orchestrator,
          playbackController: new PlaybackController(),
          rng: createDeterministicRng(),
        }}
      />,
    );
    expect(screen.queryByTestId('control-dock')).toBeNull();
    fireEvent.click(screen.getByTestId('open-tools-pill'));
    expect(screen.getByTestId('control-dock')).toBeTruthy();

    dispatchKeyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('control-dock')).toBeNull();
    unmountMobile();

    // Standalone ControlDock obeys the same viewport rule.
    const onClose = vi.fn<() => void>();
    const noop = (): void => {};
    render(
      <ControlDock
        open={true}
        devMode={false}
        isSolved={true}
        isSolving={false}
        facelets={TEST_SCRAMBLE_FACELETS}
        comparisonCache={{}}
        activeSolverMode={null}
        wasmTier="cube48opt1"
        optimalCapabilities={SUPPORTED_CAPABILITIES}
        optimalTableCached={false}
        onClose={onClose}
        onResetToSolved={noop}
        onTurn={noop}
        onSelectSolver={noop}
        onSelectWasmTier={noop}
      />,
    );
    dispatchKeyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('closes only an open modal (OnboardingTour or CustomNotationDialog) on first Escape, then closes ControlDock on second Escape', () => {
    installMatchMediaMock(true);

    // 1) OnboardingTour open while ControlDock is open on <1280px.
    const { unmount: unmountTour } = render(
      <App
        studioOptions={{
          solverOrchestrator: createMockSolverRig().orchestrator,
          playbackController: new PlaybackController(),
          rng: createDeterministicRng(),
          initialDockOpen: true,
        }}
      />,
    );
    expect(screen.getByTestId('onboarding-tour')).toBeTruthy();
    expect(screen.getByTestId('control-dock')).toBeTruthy();

    dispatchKeyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('onboarding-tour')).toBeNull();
    expect(screen.getByTestId('control-dock')).toBeTruthy();

    dispatchKeyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('control-dock')).toBeNull();
    unmountTour();

    // 2) CustomNotationDialog open while ControlDock is open on <1280px.
    window.localStorage.setItem(TOUR_STORAGE_KEY, 'true');
    render(
      <App
        studioOptions={{
          solverOrchestrator: createMockSolverRig().orchestrator,
          playbackController: new PlaybackController(),
          rng: createDeterministicRng(),
          initialDockOpen: true,
        }}
      />,
    );
    const splitButton = screen.getByTestId('scramble-split-button');
    fireEvent.click(within(splitButton).getByRole('button', { name: 'Scramble options' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Custom Notation…' }));

    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(screen.getByTestId('control-dock')).toBeTruthy();

    dispatchKeyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByTestId('control-dock')).toBeTruthy();

    dispatchKeyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('control-dock')).toBeNull();
  });
});

describe('T04: Defect #4 — StatusBanner Stage-Inset Alignment', () => {
  it('centers StatusBanner within the stage inset without left-1/2 translate and caps inner pill width at 560px', () => {
    const noop = (): void => {};

    const { unmount: unmountClosed } = render(
      <StatusBanner
        banner={SAMPLE_BANNER}
        devMode={false}
        dockOpen={false}
        onDismiss={noop}
      />,
    );

    const closedZone = screen.getByTestId('status-banner-zone');
    expect(closedZone.classList.contains('status-banner-wrap')).toBe(true);
    expect(closedZone.classList.contains('fixed')).toBe(true);
    expect(closedZone.classList.contains('inset-x-0')).toBe(true);
    expect(closedZone.classList.contains('flex')).toBe(true);
    expect(closedZone.classList.contains('justify-center')).toBe(true);
    expect(closedZone.classList.contains('px-4')).toBe(true);
    expect(closedZone.classList.contains('pointer-events-none')).toBe(true);
    expect(closedZone.classList.contains('left-1/2')).toBe(false);
    expect(closedZone.classList.contains('-translate-x-1/2')).toBe(false);
    expect(closedZone.classList.contains('xl:pr-[var(--stage-right-inset)]')).toBe(false);

    const closedPill = closedZone.querySelector('[data-banner-kind="pattern-loaded"]');
    expect(closedPill).not.toBeNull();
    expect(closedPill?.classList.contains('max-w-[560px]')).toBe(true);
    expect(closedPill?.classList.contains('pointer-events-auto')).toBe(true);
    unmountClosed();

    const { unmount: unmountOpen } = render(
      <StatusBanner
        banner={SAMPLE_BANNER}
        devMode={false}
        dockOpen={true}
        onDismiss={noop}
      />,
    );

    const openZone = screen.getByTestId('status-banner-zone');
    expect(openZone.classList.contains('xl:pr-[var(--stage-right-inset)]')).toBe(true);
    unmountOpen();

    // Verify reactive dock toggling inside <App>.
    window.localStorage.setItem(TOUR_STORAGE_KEY, 'true');
    installMatchMediaMock(false);
    render(
      <App
        studioOptions={{
          solverOrchestrator: createMockSolverRig().orchestrator,
          playbackController: new PlaybackController(),
          rng: createDeterministicRng(),
          initialDockOpen: true,
        }}
      />,
    );

    const appZone = screen.getByTestId('status-banner-zone');
    expect(appZone.classList.contains('xl:pr-[var(--stage-right-inset)]')).toBe(true);
    fireEvent.click(screen.getByTestId('collapse-dock-button'));
    expect(appZone.classList.contains('xl:pr-[var(--stage-right-inset)]')).toBe(false);
    fireEvent.click(screen.getByTestId('open-tools-pill'));
    expect(appZone.classList.contains('xl:pr-[var(--stage-right-inset)]')).toBe(true);

    // Verify src/index.css .status-banner-wrap only sets top safe-zone positioning without outer max-width.
    const css = readIndexCss();
    const bannerBodies = getCssRuleBodiesForSelector(css, '.status-banner-wrap');
    expect(bannerBodies.length).toBeGreaterThan(0);
    const combinedBannerCss = bannerBodies.join('\n');
    expect(combinedBannerCss).toContain(
      'top: calc(max(16px, env(safe-area-inset-top)) + var(--header-safe-top));',
    );
    expect(combinedBannerCss).not.toMatch(/max-width\s*:/);
  });
});

describe('T05: Defect #5 — Modal Focus Trap, Opener Focus Restoration, Scroll Containment & Textarea Attrs', () => {
  it('traps Tab/Shift+Tab, restores opener focus, enables scroll containment, and sets textarea name/autocomplete on CustomNotationDialog', () => {
    function CustomDialogHarness(): ReactElement {
      const [open, setOpen] = useState<boolean>(false);
      return (
        <div>
          <button
            type="button"
            onClick={() => {
              setOpen(true);
            }}
          >
            Open Custom
          </button>
          <CustomNotationDialog
            open={open}
            devMode={false}
            onClose={() => {
              setOpen(false);
            }}
            onApply={() => ({ ok: true })}
          />
        </div>
      );
    }

    render(<CustomDialogHarness />);

    const opener = screen.getByRole('button', { name: 'Open Custom' });
    opener.focus();
    expect(document.activeElement).toBe(opener);

    fireEvent.click(opener);

    const dialog = screen.getByRole('dialog');
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(dialog.classList.contains('max-h-[90dvh]')).toBe(true);
    expect(dialog.classList.contains('overflow-y-auto')).toBe(true);
    expect(dialog.classList.contains('overscroll-contain')).toBe(true);

    const textarea = within(dialog).getByRole('textbox');
    expect(textarea.getAttribute('name')).toBe('custom-notation');
    expect(textarea.getAttribute('autocomplete')).toBe('off');
    expect(dialog.contains(document.activeElement)).toBe(true);

    const focusables = getFocusableElements(dialog);
    expect(focusables.length).toBeGreaterThanOrEqual(2);
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (first === undefined || last === undefined) {
      throw new Error('Expected focusable elements inside CustomNotationDialog.');
    }

    last.focus();
    const tabWrapEvent = dispatchKeyDown(last, { key: 'Tab' });
    expect(tabWrapEvent.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(first);

    first.focus();
    const shiftTabWrapEvent = dispatchKeyDown(first, { key: 'Tab', shiftKey: true });
    expect(shiftTabWrapEvent.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(last);

    dispatchKeyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it('traps Tab/Shift+Tab, restores opener focus, and enables scroll containment on OnboardingTour', () => {
    function TourHarness(): ReactElement {
      const [open, setOpen] = useState<boolean>(false);
      return (
        <div>
          <button
            type="button"
            onClick={() => {
              setOpen(true);
            }}
          >
            Replay Tour
          </button>
          <OnboardingTour
            open={open}
            step={0}
            devMode={false}
            onNext={() => {}}
            onPrev={() => {}}
            onDismiss={() => {
              setOpen(false);
            }}
          />
        </div>
      );
    }

    render(<TourHarness />);

    const opener = screen.getByRole('button', { name: 'Replay Tour' });
    opener.focus();
    expect(document.activeElement).toBe(opener);

    fireEvent.click(opener);

    const dialog = screen.getByRole('dialog');
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(dialog.classList.contains('max-h-[90dvh]')).toBe(true);
    expect(dialog.classList.contains('overflow-y-auto')).toBe(true);
    expect(dialog.classList.contains('overscroll-contain')).toBe(true);
    expect(dialog.contains(document.activeElement)).toBe(true);

    const focusables = getFocusableElements(dialog);
    expect(focusables.length).toBeGreaterThanOrEqual(2);
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (first === undefined || last === undefined) {
      throw new Error('Expected focusable elements inside OnboardingTour.');
    }

    last.focus();
    const tabWrapEvent = dispatchKeyDown(last, { key: 'Tab' });
    expect(tabWrapEvent.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(first);

    first.focus();
    const shiftTabWrapEvent = dispatchKeyDown(first, { key: 'Tab', shiftKey: true });
    expect(shiftTabWrapEvent.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(last);

    fireEvent.click(screen.getByTestId('tour-skip-button'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it('restores focus to the ScrambleSplitButton caret button after closing CustomNotationDialog via Escape in App', () => {
    window.localStorage.setItem(TOUR_STORAGE_KEY, 'true');
    installMatchMediaMock(false);

    render(
      <App
        studioOptions={{
          solverOrchestrator: createMockSolverRig().orchestrator,
          playbackController: new PlaybackController(),
          rng: createDeterministicRng(),
        }}
      />,
    );

    const splitButton = screen.getByTestId('scramble-split-button');
    const caretButton = within(splitButton).getByRole('button', {
      name: 'Scramble options',
    });

    caretButton.focus();
    fireEvent.click(caretButton);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Custom Notation…' }));

    expect(screen.getByRole('dialog')).toBeTruthy();

    dispatchKeyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(caretButton);
  });
});

describe('T06: Defect #6 — SpeedController 48px .speed-range Hit Box & Cross-Browser CSS', () => {
  it('uses .speed-range instead of h-2.5/track-well and defines cross-browser 48px hit box, track, thumb, and focus-visible CSS', () => {
    render(<SpeedController speedMultiplier={1} onSpeedChange={() => {}} />);

    const slider = screen.getByRole('slider', { name: 'Playback speed' });
    expect(slider.classList.contains('speed-range')).toBe(true);
    expect(slider.classList.contains('h-2.5')).toBe(false);
    expect(slider.classList.contains('track-well')).toBe(false);

    const css = readIndexCss();

    const baseRules = getCssRuleBodiesForSelector(css, '.speed-range').join('\n');
    expect(baseRules).toMatch(/min-height\s*:\s*48px/);
    expect(baseRules).toMatch(/background-color\s*:\s*transparent/);

    const focusRules = getCssRuleBodiesForSelector(
      css,
      '.speed-range:focus-visible',
    ).join('\n');
    expect(focusRules).toMatch(/outline\s*:/);

    const webkitTrack = getCssRuleBodiesForSelector(
      css,
      '.speed-range::-webkit-slider-runnable-track',
    ).join('\n');
    const mozTrack = getCssRuleBodiesForSelector(
      css,
      '.speed-range::-moz-range-track',
    ).join('\n');
    for (const trackCss of [webkitTrack, mozTrack]) {
      expect(trackCss).toMatch(/height\s*:\s*10px/);
      expect(trackCss).toContain('var(--color-track-well)');
      expect(trackCss).toMatch(/border\s*:\s*1\.5px solid var\(--color-outline\)/);
    }

    const webkitThumb = getCssRuleBodiesForSelector(
      css,
      '.speed-range::-webkit-slider-thumb',
    ).join('\n');
    const mozThumb = getCssRuleBodiesForSelector(
      css,
      '.speed-range::-moz-range-thumb',
    ).join('\n');
    for (const thumbCss of [webkitThumb, mozThumb]) {
      expect(thumbCss).toMatch(/width\s*:\s*20px/);
      expect(thumbCss).toMatch(/height\s*:\s*20px/);
      expect(thumbCss).toContain('var(--color-primary)');
    }
  });
});

describe('T07: Defect #7 — Global Space Guard, startSolve Mode Sync & Explicit Split-Button Transitions', () => {
  it('bypasses global Space Play/Pause on interactive controls and nested descendants while preserving stage Space and button turn/arrow keys', () => {
    const button = document.createElement('button');
    const buttonChild = document.createElement('span');
    button.appendChild(buttonChild);

    const anchor = document.createElement('a');
    anchor.href = '#cube-stage';

    const switchEl = document.createElement('div');
    switchEl.setAttribute('role', 'switch');

    const menuItem = document.createElement('div');
    menuItem.setAttribute('role', 'menuitem');
    const menuItemChild = document.createElement('span');
    menuItem.appendChild(menuItemChild);

    const slider = document.createElement('div');
    slider.setAttribute('role', 'slider');

    const interactiveTargets: readonly HTMLElement[] = [
      button,
      buttonChild,
      anchor,
      switchEl,
      menuItem,
      menuItemChild,
      slider,
    ];

    const plainContext = { devMode: false, modalOpen: false, tourOpen: false };
    const devContext = { devMode: true, modalOpen: false, tourOpen: false };

    for (const target of interactiveTargets) {
      expect(
        resolveKeyboardAction({ key: ' ', code: 'Space', target }, plainContext),
      ).toBeNull();
    }

    expect(
      resolveKeyboardAction(
        { key: ' ', code: 'Space', target: document.body },
        plainContext,
      ),
    ).toEqual({ type: 'toggle-playback' });

    expect(
      resolveKeyboardAction({ key: 'r', code: 'KeyR', target: button }, devContext),
    ).toEqual({
      type: 'turn',
      face: 'R',
      move: 'R',
      reversed: false,
    });

    expect(
      resolveKeyboardAction(
        { key: 'ArrowRight', code: 'ArrowRight', target: button },
        plainContext,
      ),
    ).toEqual({ type: 'step-forward' });
  });

  it('syncs solverMode when calling startSolve(modeOverride) and when clicking Re-Solve in App', async () => {
    window.localStorage.setItem(TOUR_STORAGE_KEY, 'true');
    installMatchMediaMock(false);

    // 1) Hook-level verification.
    const hookRig = createMockSolverRig();
    const hookController = new PlaybackController();
    const { result } = renderHook(() =>
      useStudioState({
        solverOrchestrator: hookRig.orchestrator,
        playbackController: hookController,
        rng: createDeterministicRng(),
        enableKeyboardShortcuts: false,
      }),
    );

    act(() => {
      result.current.applyCustomInput(TEST_SCRAMBLE_NOTATION);
    });
    expect(result.current.solverMode).toBe('fast');

    await act(async () => {
      await result.current.startSolve('optimal');
    });
    expect(result.current.solverMode).toBe('optimal');

    await act(async () => {
      await result.current.startSolve('fast');
    });
    expect(result.current.solverMode).toBe('fast');

    cleanup();

    // 2) App-level Re-Solve button synchronization.
    const appRig = createMockSolverRig();
    const appController = new PlaybackController();
    render(
      <App
        studioOptions={{
          solverOrchestrator: appRig.orchestrator,
          playbackController: appController,
          rng: createDeterministicRng(),
        }}
      />,
    );

    applyCustomNotationThroughUi(TEST_SCRAMBLE_NOTATION);
    fireEvent.click(screen.getByRole('button', { name: 'Solve Cube' }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Re-Solve · Shortest' })).toBeTruthy();
    });
    expect(screen.getByRole('button', { name: 'Quick' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    expect(
      screen.getByRole('button', { name: 'Shortest' }).getAttribute('aria-pressed'),
    ).toBe('false');

    // Click Re-Solve · Shortest directly without toggling Shortest first.
    fireEvent.click(screen.getByRole('button', { name: 'Re-Solve · Shortest' }));
    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: 'Shortest' }).getAttribute('aria-pressed'),
      ).toBe('true');
    });
    expect(screen.getByRole('button', { name: 'Quick' }).getAttribute('aria-pressed')).toBe(
      'false',
    );

    // Click Re-Solve · Quick directly without toggling Quick first.
    fireEvent.click(screen.getByRole('button', { name: 'Re-Solve · Quick' }));
    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: 'Quick' }).getAttribute('aria-pressed'),
      ).toBe('true');
    });
    expect(
      screen.getByRole('button', { name: 'Shortest' }).getAttribute('aria-pressed'),
    ).toBe('false');
  });

  it('uses explicit transition properties instead of transition-all on both ScrambleSplitButton halves', () => {
    const noop = (): void => {};
    render(
      <ScrambleSplitButton
        onScrambleRandom={noop}
        onScrambleEasy={noop}
        onSelectPreset={noop}
        onOpenCustomNotation={noop}
      />,
    );

    const primaryHalf = screen.getByRole('button', { name: 'Scramble' });
    const caretHalf = screen.getByRole('button', { name: 'Scramble options' });

    for (const half of [primaryHalf, caretHalf]) {
      expect(half.classList.contains('transition-all')).toBe(false);
      expect(
        half.classList.contains('transition-[background-color,border-color,color,opacity]'),
      ).toBe(true);
    }
  });
});

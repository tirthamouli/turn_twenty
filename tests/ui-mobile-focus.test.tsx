// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App';
import { applyMoves, createSolvedCube, parseMoves, toFacelets } from '../src/core';
import type { SolveResult } from '../src/core';
import { PlaybackController } from '../src/playback';
import type { CubeViewportProps, ViewportStageInsets } from '../src/scene';
import { SolverOrchestrator } from '../src/solvers';
import type { SolverAdapter } from '../src/solvers/types';
import { FocusPlaybackPill } from '../src/ui/FocusPlaybackPill';
import { SimulationToolbar } from '../src/ui/SimulationToolbar';
import { StudioHeader } from '../src/ui/StudioHeader';
import { STORAGE_KEY_TOUR_DONE } from '../src/ui/useStudioState';

const mockViewportState = vi.hoisted(() => ({
  lastInsets: undefined as ViewportStageInsets | undefined,
  resetCamera: vi.fn<() => void>(),
}));

vi.mock('../src/scene', async () => {
  const { useImperativeHandle } = await import('react');

  function MockCubeViewport({
    ref,
    theme,
    stageInsets,
  }: CubeViewportProps): ReactElement {
    mockViewportState.lastInsets = stageInsets;
    useImperativeHandle(
      ref,
      () => ({
        resetCamera(): void {
          mockViewportState.resetCamera();
        },
      }),
      [],
    );
    return (
      <div
        data-testid="mock-cube-viewport"
        data-theme={theme}
        data-insets={JSON.stringify(stageInsets ?? null)}
      />
    );
  }

  return {
    CubeViewport: MockCubeViewport,
  };
});

const SAMPLE_SCRAMBLE = parseMoves("R U F' D2 L B'");
const SAMPLE_SOLUTION = parseMoves("B L' D2 F U' R'");
const SAMPLE_SCRAMBLED_FACELETS = toFacelets(
  applyMoves(createSolvedCube(), SAMPLE_SCRAMBLE),
);
const SAMPLE_SOLVE_RESULT: SolveResult = {
  mode: 'fast',
  moves: SAMPLE_SOLUTION,
  moveCount: SAMPLE_SOLUTION.length,
  solveTimeMs: 14,
  isProvablyOptimal: false,
};

function installMatchMedia(matcher: (query: string) => boolean): void {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (query: string): MediaQueryList => {
      const mql = {
        matches: matcher(query),
        media: query,
        onchange: null,
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => false,
      };
      return mql as unknown as MediaQueryList;
    },
  });
}

function createMockOrchestrator(): SolverOrchestrator {
  const fastAdapter: SolverAdapter = {
    mode: 'fast',
    init: () => Promise.resolve(),
    solve: () => Promise.resolve(SAMPLE_SOLVE_RESULT),
    dispose: () => {},
  };
  const optimalAdapter: SolverAdapter = {
    mode: 'optimal',
    init: () => Promise.resolve(),
    solve: () => Promise.resolve({ ...SAMPLE_SOLVE_RESULT, mode: 'optimal' }),
    dispose: () => {},
  };
  return new SolverOrchestrator({ fastAdapter, optimalAdapter });
}

function createLoadedController(mode: 'fast' | 'optimal' = 'fast'): PlaybackController {
  const controller = new PlaybackController({
    initialFacelets: SAMPLE_SCRAMBLED_FACELETS,
    speedMultiplier: 1,
  });
  controller.loadSolution({ ...SAMPLE_SOLVE_RESULT, mode }, { autoPlay: false });
  return controller;
}

function dispatchPointer(
  target: EventTarget,
  type: 'pointerdown' | 'pointerup' | 'pointercancel',
  init: {
    readonly pointerId?: number;
    readonly clientX?: number;
    readonly clientY?: number;
    readonly isPrimary?: boolean;
    readonly button?: number;
  },
): void {
  const pointerId = init.pointerId ?? 1;
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperties(event, {
    pointerId: { value: pointerId },
    clientX: { value: init.clientX ?? 100 },
    clientY: { value: init.clientY ?? 200 },
    isPrimary: { value: init.isPrimary ?? true },
    button: { value: init.button ?? 0 },
  });
  act(() => {
    target.dispatchEvent(event);
  });
}

beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem(STORAGE_KEY_TOUR_DONE, 'true');
  mockViewportState.lastInsets = undefined;
  mockViewportState.resetCamera.mockReset();
});

afterEach(() => {
  cleanup();
});

describe('Mobile Header More Menu', () => {
  it('mounts role="menu" strictly when open, closes on Escape (restoring focus) and outside click, and invokes menu actions', () => {
    const onResetCamera = vi.fn<() => void>();
    const onToggleTheme = vi.fn<() => void>();
    const onToggleDevMode = vi.fn<() => void>();
    const onReplayTour = vi.fn<() => void>();
    const onOpenDock = vi.fn<() => void>();
    const onMoreMenuOpenChange = vi.fn<(open: boolean) => void>();

    render(
      <StudioHeader
        isSolved={true}
        theme="dark"
        devMode={false}
        dockOpen={false}
        onMoreMenuOpenChange={onMoreMenuOpenChange}
        onResetCamera={onResetCamera}
        onToggleTheme={onToggleTheme}
        onToggleDevMode={onToggleDevMode}
        onReplayTour={onReplayTour}
        onOpenDock={onOpenDock}
      />,
    );

    const moreButton = screen.getByTestId('mobile-header-more-button');
    expect(moreButton.getAttribute('aria-haspopup')).toBe('menu');
    expect(moreButton.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('menu')).toBeNull();

    // Open menu
    fireEvent.click(moreButton);
    expect(onMoreMenuOpenChange).toHaveBeenLastCalledWith(true);
    expect(moreButton.getAttribute('aria-expanded')).toBe('true');
    const menu = screen.getByRole('menu');
    expect(within(menu).getByRole('menuitemcheckbox', { name: 'Dev Mode' }).getAttribute('aria-checked')).toBe('false');

    // Escape closes menu and restores trigger focus
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onMoreMenuOpenChange).toHaveBeenLastCalledWith(false);
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(moreButton);

    // Outside click closes menu
    fireEvent.click(moreButton);
    expect(screen.getByRole('menu')).toBeTruthy();
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole('menu')).toBeNull();
    expect(onMoreMenuOpenChange).toHaveBeenLastCalledWith(false);

    // Trigger each menu item
    fireEvent.click(moreButton);
    fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: 'Reset Camera' }));
    expect(onResetCamera).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu')).toBeNull();

    fireEvent.click(moreButton);
    fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: 'Switch to light mode' }));
    expect(onToggleTheme).toHaveBeenCalledTimes(1);

    fireEvent.click(moreButton);
    fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitemcheckbox', { name: 'Dev Mode' }));
    expect(onToggleDevMode).toHaveBeenCalledTimes(1);

    fireEvent.click(moreButton);
    fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: 'Replay Tour' }));
    expect(onReplayTour).toHaveBeenCalledTimes(1);
  });

  it('preserves Skip link and h1 Turn20 landmarks while hiding secondary controls in focusMode', () => {
    const noop = (): void => {};
    render(
      <StudioHeader
        isSolved={false}
        theme="dark"
        devMode={true}
        dockOpen={false}
        focusMode={true}
        onResetCamera={noop}
        onToggleTheme={noop}
        onToggleDevMode={noop}
        onReplayTour={noop}
        onOpenDock={noop}
      />,
    );

    const header = screen.getByRole('banner');
    expect(within(header).getByRole('link', { name: 'Skip to 3D cube stage' }).getAttribute('href')).toBe('#cube-stage');
    expect(within(header).getByRole('heading', { level: 1, name: 'Turn20' })).toBeTruthy();
    expect(screen.getByTestId('cube-status-chip').getAttribute('data-cube-status')).toBe('playing');
    expect(screen.queryByTestId('mobile-header-more-button')).toBeNull();
    expect(screen.queryByTestId('open-tools-pill')).toBeNull();
    expect(screen.queryByRole('switch', { name: 'Dev Mode' })).toBeNull();
  });
});

describe('Mobile Speed Trigger Popover', () => {
  it('places mobile-speed-trigger outside Playback transport, avoids duplicate sliders, closes on Escape/outside click, and locks during isSolving', () => {
    const onSpeedChange = vi.fn<(speed: number) => void>();
    const onSpeedPopoverOpenChange = vi.fn<(open: boolean) => void>();
    const noop = (): void => {};

    const { rerender } = render(
      <SimulationToolbar
        moves={SAMPLE_SOLUTION}
        cursorIndex={1}
        status="paused"
        speedMultiplier={1}
        isSolving={false}
        onSpeedPopoverOpenChange={onSpeedPopoverOpenChange}
        onResetToScramble={noop}
        onStepBackward={noop}
        onTogglePlayback={noop}
        onStepForward={noop}
        onSpeedChange={onSpeedChange}
        onScrubTo={noop}
      />,
    );

    const toolbar = screen.getByTestId('simulation-toolbar');
    const transport = within(toolbar).getByRole('group', { name: 'Playback transport' });
    const speedTrigger = screen.getByTestId('mobile-speed-trigger');
    expect(transport.contains(speedTrigger)).toBe(false);
    expect(speedTrigger.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByTestId('mobile-speed-popover')).toBeNull();
    expect(screen.getAllByRole('slider', { name: 'Playback speed' })).toHaveLength(1);

    // Open popover — still strictly ONE slider in the DOM
    fireEvent.click(speedTrigger);
    expect(onSpeedPopoverOpenChange).toHaveBeenLastCalledWith(true);
    const popover = screen.getByTestId('mobile-speed-popover');
    expect(screen.getAllByRole('slider', { name: 'Playback speed' })).toHaveLength(1);
    fireEvent.click(within(popover).getByRole('button', { name: '5x' }));
    expect(onSpeedChange).toHaveBeenCalledWith(5);

    // Escape closes popover and restores focus
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onSpeedPopoverOpenChange).toHaveBeenLastCalledWith(false);
    expect(screen.queryByTestId('mobile-speed-popover')).toBeNull();
    expect(document.activeElement).toBe(speedTrigger);

    // Outside click closes popover
    fireEvent.click(speedTrigger);
    expect(screen.getByTestId('mobile-speed-popover')).toBeTruthy();
    fireEvent.mouseDown(document.body);
    expect(screen.queryByTestId('mobile-speed-popover')).toBeNull();

    // Auto-closes and disables when isSolving turns true
    fireEvent.click(speedTrigger);
    expect(screen.getByTestId('mobile-speed-popover')).toBeTruthy();
    rerender(
      <SimulationToolbar
        moves={SAMPLE_SOLUTION}
        cursorIndex={1}
        status="paused"
        speedMultiplier={1}
        isSolving={true}
        onSpeedPopoverOpenChange={onSpeedPopoverOpenChange}
        onResetToScramble={noop}
        onStepBackward={noop}
        onTogglePlayback={noop}
        onStepForward={noop}
        onSpeedChange={onSpeedChange}
        onScrubTo={noop}
      />,
    );
    expect(screen.getByTestId<HTMLButtonElement>('mobile-speed-trigger').disabled).toBe(true);
    expect(screen.queryByTestId('mobile-speed-popover')).toBeNull();
  });
});

describe('FocusPlaybackPill', () => {
  it('renders 48px minimum targets, cycles speed presets, pauses, expands controls, and omits aria-live on move readout', () => {
    const onPause = vi.fn<() => void>();
    const onSpeedChange = vi.fn<(speed: number) => void>();
    const onExpandControls = vi.fn<() => void>();

    render(
      <FocusPlaybackPill
        moves={SAMPLE_SOLUTION}
        cursorIndex={2}
        speedMultiplier={1}
        onPause={onPause}
        onSpeedChange={onSpeedChange}
        onExpandControls={onExpandControls}
      />,
    );

    const readout = screen.getByTestId('focus-move-readout');
    expect(readout.getAttribute('aria-live')).toBeNull();
    expect(readout.textContent).toBe(`${SAMPLE_SOLUTION[1] ?? ''} · 2/${String(SAMPLE_SOLUTION.length)}`);

    const pauseBtn = screen.getByTestId('focus-pause-button');
    const speedBtn = screen.getByTestId('focus-speed-button');
    const expandBtn = screen.getByTestId('focus-expand-controls');

    for (const btn of [pauseBtn, speedBtn, expandBtn]) {
      expect(btn.classList.contains('min-h-12')).toBe(true);
    }

    fireEvent.click(speedBtn);
    expect(onSpeedChange).toHaveBeenCalledWith(2);

    fireEvent.click(pauseBtn);
    expect(onPause).toHaveBeenCalledTimes(1);

    fireEvent.click(expandBtn);
    expect(onExpandControls).toHaveBeenCalledTimes(1);
  });
});

describe('App Immersive Focus Mode & Pinch-Safe Tap Toggle', () => {
  it('auto-enters playing-focused on mobile Play, dismisses stale banners, restores focus across mount/unmount, and handles Escape/Controls/Pause', () => {
    installMatchMedia(
      (query) => query.includes('767px') || query.includes('1279px'),
    );
    const controller = createLoadedController('optimal');
    const orchestrator = createMockOrchestrator();

    render(
      <App
        studioOptions={{
          playbackController: controller,
          solverOrchestrator: orchestrator,
        }}
      />,
    );

    // Load a pattern banner indirectly? Set via direct playback state: first confirm mobile insets.
    expect(mockViewportState.lastInsets).toEqual({
      top: 60,
      bottom: 208,
      left: 0,
      right: 0,
    });

    // Focus Play button and press click — enters playing-focused and migrates focus to focus-pause-button.
    const playBtn = screen.getByTestId('play-pause-button');
    playBtn.focus();
    fireEvent.click(playBtn);

    expect(screen.queryByTestId('stage-bottom-stack')).toBeNull();
    expect(screen.getByTestId('focus-playback-pill')).toBeTruthy();
    expect(mockViewportState.lastInsets).toEqual({
      top: 48,
      bottom: 72,
      left: 0,
      right: 0,
    });
    expect(document.activeElement).toBe(screen.getByTestId('focus-pause-button'));

    // Landmarks remain intact
    const header = screen.getByRole('banner');
    expect(within(header).getByRole('link', { name: 'Skip to 3D cube stage' })).toBeTruthy();
    expect(within(header).getByRole('heading', { level: 1, name: 'Turn20' })).toBeTruthy();

    // Polite mode announcer updated
    expect(screen.getByTestId('focus-mode-announcer').textContent).toContain('Focus mode active');

    // Speed cycle works mid-turn
    fireEvent.click(screen.getByTestId('focus-speed-button'));
    expect(controller.getSnapshot().speedMultiplier).toBe(2);

    // Focus Controls and press Escape to expand — focus restores to play-pause-button
    screen.getByTestId('focus-expand-controls').focus();
    fireEvent.keyDown(window, { key: 'Escape' });

    expect(screen.queryByTestId('focus-playback-pill')).toBeNull();
    expect(screen.getByTestId('stage-bottom-stack')).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByTestId('play-pause-button'));
    expect(screen.getByTestId('focus-mode-announcer').textContent).toContain('expanded');

    // Single tap toggles back to playing-focused
    const stage = document.getElementById('cube-stage');
    expect(stage).not.toBeNull();
    if (stage !== null) {
      // Orbit drag (dx = 24px) must NOT toggle
      dispatchPointer(stage, 'pointerdown', { pointerId: 1, clientX: 100, clientY: 100 });
      dispatchPointer(stage, 'pointerup', { pointerId: 1, clientX: 124, clientY: 100 });
      expect(screen.queryByTestId('focus-playback-pill')).toBeNull();

      // Pinch (2 active pointers) must NOT toggle
      dispatchPointer(stage, 'pointerdown', { pointerId: 1, clientX: 100, clientY: 100 });
      dispatchPointer(stage, 'pointerdown', { pointerId: 2, clientX: 150, clientY: 100, isPrimary: false });
      dispatchPointer(stage, 'pointerup', { pointerId: 2, clientX: 150, clientY: 100, isPrimary: false });
      dispatchPointer(stage, 'pointerup', { pointerId: 1, clientX: 100, clientY: 100 });
      expect(screen.queryByTestId('focus-playback-pill')).toBeNull();

      // Clean single tap toggles into playing-focused
      dispatchPointer(stage, 'pointerdown', { pointerId: 1, clientX: 100, clientY: 100 });
      dispatchPointer(stage, 'pointerup', { pointerId: 1, clientX: 102, clientY: 101 });
      expect(screen.getByTestId('focus-playback-pill')).toBeTruthy();
    }

    // Pause returns to loaded-paused with full bottom stack visible
    fireEvent.click(screen.getByTestId('focus-pause-button'));
    expect(screen.queryByTestId('focus-playback-pill')).toBeNull();
    expect(screen.getByTestId('stage-bottom-stack')).toBeTruthy();
    expect(controller.getSnapshot().status).toBe('paused');
  });

  it('dismisses stale solution-ready banner on Play and ignores canvas tap while menu is open', async () => {
    installMatchMedia(
      (query) => query.includes('767px') || query.includes('1279px'),
    );
    const controller = new PlaybackController({
      initialFacelets: SAMPLE_SCRAMBLED_FACELETS,
    });
    const orchestrator = createMockOrchestrator();

    render(
      <App
        studioOptions={{
          playbackController: controller,
          solverOrchestrator: orchestrator,
        }}
      />,
    );

    // Trigger solve to produce solution-ready banner
    fireEvent.click(screen.getByRole('button', { name: 'Solve Cube' }));
    await waitFor(() => {
      expect(document.querySelector('[data-banner-kind="solution-ready"]')).not.toBeNull();
    });

    // Playing via toolbar play button auto-dismisses the stale solution-ready banner
    fireEvent.click(screen.getByTestId('play-pause-button'));
    expect(document.querySelector('[data-banner-kind="solution-ready"]')).toBeNull();
    expect(screen.getByTestId('focus-playback-pill')).toBeTruthy();

    // Expand controls, open More menu, tap stage — must NOT toggle back into focus mode
    fireEvent.click(screen.getByTestId('focus-expand-controls'));
    expect(screen.queryByTestId('focus-playback-pill')).toBeNull();
    fireEvent.click(screen.getByTestId('mobile-header-more-button'));
    expect(screen.getByRole('menu')).toBeTruthy();

    const stage = document.getElementById('cube-stage');
    if (stage !== null) {
      dispatchPointer(stage, 'pointerdown', { pointerId: 1, clientX: 100, clientY: 100 });
      dispatchPointer(stage, 'pointerup', { pointerId: 1, clientX: 101, clientY: 101 });
    }
    expect(screen.queryByTestId('focus-playback-pill')).toBeNull();
  });

  it('stays in playing-expanded on Desktop Play', () => {
    installMatchMedia((query) => query.includes('1280px'));
    const controller = createLoadedController('optimal');
    const orchestrator = createMockOrchestrator();

    render(
      <App
        studioOptions={{
          playbackController: controller,
          solverOrchestrator: orchestrator,
          initialDockOpen: true,
        }}
      />,
    );

    expect(mockViewportState.lastInsets).toEqual({
      top: 64,
      bottom: 196,
      left: 0,
      right: 368,
    });

    act(() => {
      fireEvent.click(screen.getByTestId('play-pause-button'));
    });

    expect(screen.queryByTestId('focus-playback-pill')).toBeNull();
    expect(screen.getByTestId('stage-bottom-stack')).toBeTruthy();
    expect(controller.getSnapshot().status).toBe('playing');
  });

  it('closes More, Speed, and Scramble menus on Space-to-play with zero ghost re-opens and unobstructed Escape/tap', () => {
    installMatchMedia(
      (query) => query.includes('767px') || query.includes('1279px'),
    );
    const controller = createLoadedController('optimal');
    const orchestrator = createMockOrchestrator();

    render(
      <App
        studioOptions={{
          playbackController: controller,
          solverOrchestrator: orchestrator,
        }}
      />,
    );

    // Open each transient menu (Scramble, More, Speed) — in controlled mode they open cleanly.
    fireEvent.click(screen.getByRole('button', { name: 'Scramble options' }));
    expect(screen.getByRole('menu', { name: 'Scramble options' })).toBeTruthy();
    fireEvent.click(screen.getByTestId('mobile-header-more-button'));
    expect(screen.getByRole('menu', { name: 'More studio options' })).toBeTruthy();
    fireEvent.click(screen.getByTestId('mobile-speed-trigger'));
    expect(screen.getByTestId('mobile-speed-popover')).toBeTruthy();

    // Press Space to play — enters Focus Mode and force-closes all 3 transient menus.
    fireEvent.keyDown(window, { key: ' ', code: 'Space' });
    expect(screen.getByTestId('focus-playback-pill')).toBeTruthy();
    expect(screen.queryByRole('menu')).toBeNull();
    expect(screen.queryByTestId('mobile-speed-popover')).toBeNull();

    // Escape immediately expands controls (not swallowed by any closed/stale menu).
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('focus-playback-pill')).toBeNull();
    expect(screen.getByTestId('stage-bottom-stack')).toBeTruthy();

    // Zero ghost menus popped back open when Focus Mode exited.
    expect(screen.queryByRole('menu')).toBeNull();
    expect(screen.queryByTestId('mobile-speed-popover')).toBeNull();

    // Canvas single tap toggles back into Focus Mode unobstructed.
    const stage = document.getElementById('cube-stage');
    expect(stage).not.toBeNull();
    if (stage !== null) {
      dispatchPointer(stage, 'pointerdown', { pointerId: 1, clientX: 120, clientY: 120 });
      dispatchPointer(stage, 'pointerup', { pointerId: 1, clientX: 121, clientY: 121 });
    }
    expect(screen.getByTestId('focus-playback-pill')).toBeTruthy();

    // Pause returns to controls with zero ghost menus.
    fireEvent.click(screen.getByTestId('focus-pause-button'));
    expect(screen.queryByRole('menu')).toBeNull();
    expect(screen.queryByTestId('mobile-speed-popover')).toBeNull();
  });

  it('closes Scramble and Speed menus when starting a solve so Escape cancels the solve with zero ghost re-opens', async () => {
    installMatchMedia(
      (query) => query.includes('767px') || query.includes('1279px'),
    );
    const controller = createLoadedController('optimal');
    const pendingSolve = (
      _facelets: string,
      options: { readonly signal: AbortSignal },
    ): Promise<SolveResult> =>
      new Promise<SolveResult>((_resolve, reject) => {
        options.signal.addEventListener('abort', () => {
          const abortErr = new Error('Aborted');
          abortErr.name = 'AbortError';
          reject(abortErr);
        });
      });
    const fastAdapter: SolverAdapter = {
      mode: 'fast',
      init: () => Promise.resolve(),
      solve: pendingSolve,
      dispose: () => {},
    };
    const optimalAdapter: SolverAdapter = {
      mode: 'optimal',
      init: () => Promise.resolve(),
      solve: pendingSolve,
      dispose: () => {},
    };
    const orchestrator = new SolverOrchestrator({ fastAdapter, optimalAdapter });

    render(
      <App
        studioOptions={{
          playbackController: controller,
          solverOrchestrator: orchestrator,
        }}
      />,
    );

    // Open Speed popover and Scramble menu before re-solving.
    fireEvent.click(screen.getByTestId('mobile-speed-trigger'));
    expect(screen.getByTestId('mobile-speed-popover')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Scramble options' }));
    expect(screen.getByRole('menu', { name: 'Scramble options' })).toBeTruthy();

    // Click Re-Solve — starts solve and force-closes both menus.
    fireEvent.click(screen.getByRole('button', { name: /Re-Solve/i }));
    await waitFor(() => {
      expect(screen.getByTestId('stage-telemetry-pill')).toBeTruthy();
    });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(screen.queryByTestId('mobile-speed-popover')).toBeNull();

    // Escape cancels the active solve (not swallowed by any stale menu).
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByTestId('stage-telemetry-pill')).toBeNull();
    });
    expect(document.querySelector('[data-banner-kind="cancelled"]')).not.toBeNull();

    // Zero ghost menus re-open after solve ends/cancels.
    expect(screen.queryByRole('menu')).toBeNull();
    expect(screen.queryByTestId('mobile-speed-popover')).toBeNull();
  });

  it('cleans up active pointers released on window or cleared on window blur so subsequent single taps still toggle Focus Mode', () => {
    installMatchMedia(
      (query) => query.includes('767px') || query.includes('1279px'),
    );
    const controller = createLoadedController('optimal');
    const orchestrator = createMockOrchestrator();

    render(
      <App
        studioOptions={{
          playbackController: controller,
          solverOrchestrator: orchestrator,
        }}
      />,
    );

    // Enter playing-focused via direct controller.play() (also verifies subscribe transition).
    act(() => {
      controller.play();
    });
    expect(screen.getByTestId('focus-playback-pill')).toBeTruthy();

    const stage = document.getElementById('cube-stage');
    expect(stage).not.toBeNull();
    if (stage === null) {
      return;
    }

    // Start pointer on stage, release OUTSIDE <main> on window.
    dispatchPointer(stage, 'pointerdown', { pointerId: 42, clientX: 100, clientY: 100 });
    dispatchPointer(window, 'pointerup', {
      pointerId: 42,
      clientX: 10,
      clientY: 10,
    });

    // Subsequent single tap MUST still toggle Focus Mode -> playing-expanded.
    dispatchPointer(stage, 'pointerdown', { pointerId: 43, clientX: 100, clientY: 100 });
    dispatchPointer(stage, 'pointerup', { pointerId: 43, clientX: 101, clientY: 101 });
    expect(screen.queryByTestId('focus-playback-pill')).toBeNull();

    // Start another pointer on stage, then fire window blur (lost focus / app switch).
    dispatchPointer(stage, 'pointerdown', { pointerId: 44, clientX: 100, clientY: 100 });
    act(() => {
      window.dispatchEvent(new Event('blur'));
    });

    // Subsequent single tap MUST still toggle back into playing-focused.
    dispatchPointer(stage, 'pointerdown', { pointerId: 45, clientX: 100, clientY: 100 });
    dispatchPointer(stage, 'pointerup', { pointerId: 45, clientX: 101, clientY: 101 });
    expect(screen.getByTestId('focus-playback-pill')).toBeTruthy();
  });
});

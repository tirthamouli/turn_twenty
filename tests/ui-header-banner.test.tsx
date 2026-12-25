// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { StatusBanner } from '../src/ui/StatusBanner';
import type { StatusBannerProps } from '../src/ui/StatusBanner';
import { StudioHeader } from '../src/ui/StudioHeader';
import type { StudioHeaderProps } from '../src/ui/StudioHeader';
import type { StudioBanner } from '../src/ui/useStudioState';

interface HeaderHarness {
  readonly props: StudioHeaderProps;
  readonly onResetCamera: ReturnType<typeof vi.fn<() => void>>;
  readonly onToggleTheme: ReturnType<typeof vi.fn<() => void>>;
  readonly onToggleDevMode: ReturnType<typeof vi.fn<() => void>>;
  readonly onReplayTour: ReturnType<typeof vi.fn<() => void>>;
  readonly onOpenDock: ReturnType<typeof vi.fn<() => void>>;
}

function createHeaderHarness(overrides?: Partial<StudioHeaderProps>): HeaderHarness {
  const onResetCamera = vi.fn<() => void>();
  const onToggleTheme = vi.fn<() => void>();
  const onToggleDevMode = vi.fn<() => void>();
  const onReplayTour = vi.fn<() => void>();
  const onOpenDock = vi.fn<() => void>();

  const props: StudioHeaderProps = {
    isSolved: true,
    isSolving: false,
    theme: 'dark',
    devMode: false,
    dockOpen: true,
    onResetCamera,
    onToggleTheme,
    onToggleDevMode,
    onReplayTour,
    onOpenDock,
    ...overrides,
  };

  return {
    props,
    onResetCamera,
    onToggleTheme,
    onToggleDevMode,
    onReplayTour,
    onOpenDock,
  };
}

interface BannerHarness {
  readonly props: StatusBannerProps;
  readonly onDismiss: ReturnType<typeof vi.fn<() => void>>;
  readonly onPlaySolve: ReturnType<typeof vi.fn<() => void>>;
  readonly onReplay: ReturnType<typeof vi.fn<() => void>>;
  readonly onResetCube: ReturnType<typeof vi.fn<() => void>>;
}

function createBannerHarness(overrides?: Partial<StatusBannerProps>): BannerHarness {
  const onDismiss = vi.fn<() => void>();
  const onPlaySolve = vi.fn<() => void>();
  const onReplay = vi.fn<() => void>();
  const onResetCube = vi.fn<() => void>();

  const props: StatusBannerProps = {
    banner: null,
    devMode: false,
    onDismiss,
    onPlaySolve,
    onReplay,
    onResetCube,
    ...overrides,
  };

  return {
    props,
    onDismiss,
    onPlaySolve,
    onReplay,
    onResetCube,
  };
}

function hasClassToken(element: Element, token: string): boolean {
  return element.classList.contains(token);
}

const SAMPLE_SOLUTION_READY_BANNER: StudioBanner = {
  kind: 'solution-ready',
  mode: 'optimal',
  moveCount: 19,
  solveTimeMs: 24.4,
  isProvablyOptimal: true,
  message: 'Found shortest solution in 19 turns.',
};

const SAMPLE_SOLVED_BANNER: StudioBanner = {
  kind: 'solved',
  mode: 'fast',
  moveCount: 20,
  message: 'Solved in 20 turns · Quick Path',
};

const SAMPLE_VALIDATION_ERROR_BANNER: StudioBanner = {
  kind: 'validation-error',
  code: 'CORNER_TWIST_PARITY',
  message: "One corner sticker looks twisted—this cube can't be solved without peeling stickers.",
};

const SAMPLE_PATTERN_LOADED_BANNER: StudioBanner = {
  kind: 'pattern-loaded',
  presetId: 'superflip',
  presetName: 'Superflip',
  moveCount: 20,
  message: 'Loaded Superflip pattern (20 turns).',
};

const SAMPLE_COOP_DEGRADED_BANNER: StudioBanner = {
  kind: 'coop-degraded',
  reason: 'CROSS_ORIGIN_ISOLATION_REQUIRED',
  message:
    'Shortest path solver needs cross-origin isolation (COOP/COEP headers). Quick solve remains fully available.',
};

const SAMPLE_CANCELLED_BANNER: StudioBanner = {
  kind: 'cancelled',
  mode: 'optimal',
  message: 'Shortest path search cancelled.',
};

afterEach(() => {
  cleanup();
});

describe('StudioHeader', () => {
  it('T1: renders skip link to #cube-stage first inside header and Turn20 wordmark with translate="no"', () => {
    const { props } = createHeaderHarness();
    render(<StudioHeader {...props} />);

    const header = screen.getByRole('banner');
    const skipLink = within(header).getByRole('link', { name: /skip to/i });
    expect(skipLink.getAttribute('href')).toBe('#cube-stage');

    const focusables = Array.from(
      header.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ),
    );
    const firstFocusable = focusables.at(0);
    expect(firstFocusable).toBeDefined();
    expect(firstFocusable).toBe(skipLink);

    const wordmark = within(header).getByText('Turn20');
    expect(wordmark.getAttribute('translate')).toBe('no');
  });

  it('T2: reflects live Solved, Scrambled, and Solving status states in role="status" chip', () => {
    const solved = createHeaderHarness({ isSolved: true, isSolving: false });
    const { rerender } = render(<StudioHeader {...solved.props} />);

    const chip = screen.getByTestId('cube-status-chip');
    expect(chip.getAttribute('role')).toBe('status');
    expect(chip.getAttribute('aria-live')).toBe('polite');
    expect(chip.getAttribute('data-cube-status')).toBe('solved');
    expect(chip.textContent).toBe('Solved');

    rerender(
      <StudioHeader
        isSolved
        theme="dark"
        devMode={false}
        dockOpen
        onResetCamera={solved.onResetCamera}
        onToggleTheme={solved.onToggleTheme}
        onToggleDevMode={solved.onToggleDevMode}
        onReplayTour={solved.onReplayTour}
        onOpenDock={solved.onOpenDock}
      />,
    );
    expect(screen.getByTestId('cube-status-chip').getAttribute('data-cube-status')).toBe('solved');
    expect(screen.getByTestId('cube-status-chip').textContent).toBe('Solved');

    const scrambled = createHeaderHarness({ isSolved: false, isSolving: false });
    rerender(<StudioHeader {...scrambled.props} />);
    expect(screen.getByTestId('cube-status-chip').getAttribute('data-cube-status')).toBe('scrambled');
    expect(screen.getByTestId('cube-status-chip').textContent).toBe('Scrambled');

    const solving = createHeaderHarness({ isSolved: false, isSolving: true });
    rerender(<StudioHeader {...solving.props} />);
    expect(screen.getByTestId('cube-status-chip').getAttribute('data-cube-status')).toBe('solving');
    expect(screen.getByTestId('cube-status-chip').textContent).toBe('Solving…');

    const solvingOverridesSolved = createHeaderHarness({ isSolved: true, isSolving: true });
    rerender(<StudioHeader {...solvingOverridesSolved.props} />);
    expect(screen.getByTestId('cube-status-chip').getAttribute('data-cube-status')).toBe('solving');
    expect(screen.getByTestId('cube-status-chip').textContent).toBe('Solving…');
  });

  it('T3: wires Reset camera, Dark/Light theme toggle, and Help/Replay tour buttons', () => {
    const darkHarness = createHeaderHarness({ theme: 'dark' });
    const { rerender } = render(<StudioHeader {...darkHarness.props} />);

    const resetButton = screen.getByRole('button', { name: 'Reset camera' });
    fireEvent.click(resetButton);
    expect(darkHarness.onResetCamera).toHaveBeenCalledTimes(1);

    const toLightButton = screen.getByRole('button', { name: 'Switch to light mode' });
    expect(toLightButton.getAttribute('data-theme-mode')).toBe('dark');
    fireEvent.click(toLightButton);
    expect(darkHarness.onToggleTheme).toHaveBeenCalledTimes(1);

    const helpButton = screen.getByRole('button', { name: 'Help and replay tour' });
    fireEvent.click(helpButton);
    expect(darkHarness.onReplayTour).toHaveBeenCalledTimes(1);

    const lightHarness = createHeaderHarness({ theme: 'light' });
    rerender(<StudioHeader {...lightHarness.props} />);

    const toDarkButton = screen.getByRole('button', { name: 'Switch to dark mode' });
    expect(toDarkButton.getAttribute('data-theme-mode')).toBe('light');
    fireEvent.click(toDarkButton);
    expect(lightHarness.onToggleTheme).toHaveBeenCalledTimes(1);
  });

  it('T4: renders Dev Mode switch with role="switch", aria-checked, and active styling', () => {
    const offHarness = createHeaderHarness({ devMode: false });
    const { rerender } = render(<StudioHeader {...offHarness.props} />);

    const switchEl = screen.getByRole('switch', { name: /dev mode/i });
    expect(switchEl.getAttribute('aria-checked')).toBe('false');
    expect(hasClassToken(switchEl, 'bg-surface-container-high')).toBe(true);
    expect(hasClassToken(switchEl, 'bg-primary-container')).toBe(false);

    fireEvent.click(switchEl);
    expect(offHarness.onToggleDevMode).toHaveBeenCalledTimes(1);

    const onHarness = createHeaderHarness({ devMode: true });
    rerender(<StudioHeader {...onHarness.props} />);

    const activeSwitch = screen.getByRole('switch', { name: /dev mode/i });
    expect(activeSwitch.getAttribute('aria-checked')).toBe('true');
    expect(hasClassToken(activeSwitch, 'bg-primary-container')).toBe(true);
    expect(hasClassToken(activeSwitch, 'text-on-primary-container')).toBe(true);
  });

  it('T5: shows floating Tools pill only when dockOpen is false and fires onOpenDock', () => {
    const openHarness = createHeaderHarness({ dockOpen: true });
    const { rerender } = render(<StudioHeader {...openHarness.props} />);

    expect(screen.queryByRole('button', { name: /^tools$/i })).toBeNull();
    expect(screen.queryByTestId('open-tools-pill')).toBeNull();

    const closedHarness = createHeaderHarness({ dockOpen: false });
    rerender(<StudioHeader {...closedHarness.props} />);

    const toolsButton = screen.getByRole('button', { name: /^tools$/i });
    expect(toolsButton.getAttribute('aria-expanded')).toBe('false');
    expect(toolsButton.getAttribute('data-testid')).toBe('open-tools-pill');

    fireEvent.click(toolsButton);
    expect(closedHarness.onOpenDock).toHaveBeenCalledTimes(1);
  });

  it('T6: applies M3 48px touch target class (min-h-12) to all StudioHeader buttons and icon-only controls', () => {
    const { props } = createHeaderHarness({ dockOpen: false });
    render(<StudioHeader {...props} />);

    const buttons = screen.getAllByRole('button');
    const switches = screen.getAllByRole('switch');
    const allControls = [...buttons, ...switches];
    expect(allControls).toHaveLength(6);

    for (const control of allControls) {
      expect(hasClassToken(control, 'min-h-12')).toBe(true);
    }

    const iconOnlyButtons = [
      screen.getByRole('button', { name: 'Reset camera' }),
      screen.getByRole('button', { name: 'Switch to light mode' }),
      screen.getByRole('button', { name: 'Help and replay tour' }),
      screen.getByRole('button', { name: 'More studio options' }),
    ];
    for (const iconButton of iconOnlyButtons) {
      expect(hasClassToken(iconButton, 'min-w-12')).toBe(true);
    }
  });
});

describe('StatusBanner', () => {
  it('T7: keeps non-overlapping aria-live safe-zone wrapper mounted when banner is null and verifies index.css rules', () => {
    const { props } = createBannerHarness({ banner: null });
    render(<StatusBanner {...props} />);

    const zone = screen.getByTestId('status-banner-zone');
    expect(hasClassToken(zone, 'status-banner-wrap')).toBe(true);
    expect(zone.getAttribute('aria-live')).toBe('polite');
    expect(zone.children).toHaveLength(0);
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryAllByRole('button')).toHaveLength(0);

    const css = readFileSync(resolve(process.cwd(), 'src/index.css'), 'utf8');
    expect(css).toContain('--header-safe-top: 84px;');
    expect(css).toContain('@media (max-width: 767px)');
    expect(css).toContain('--header-safe-top: 72px;');
    expect(css).toContain('@media (max-height: 500px)');
    expect(css).toContain('--header-safe-top: 64px;');
    expect(css).toContain('.status-banner-wrap');
    expect(css).toContain('top: calc(max(16px, env(safe-area-inset-top)) + var(--header-safe-top));');
  });

  it('T8: renders solution-ready banner with Play Solve CTA, dismiss button, and Dev Mode monospace telemetry', () => {
    const plainHarness = createBannerHarness({
      banner: SAMPLE_SOLUTION_READY_BANNER,
      devMode: false,
    });
    const { rerender } = render(<StatusBanner {...plainHarness.props} />);

    const pill = screen.getByRole('status');
    expect(pill.getAttribute('data-banner-kind')).toBe('solution-ready');
    expect(hasClassToken(pill, 'bg-success-container')).toBe(true);
    expect(pill.textContent).toContain(SAMPLE_SOLUTION_READY_BANNER.message);
    expect(pill.textContent).not.toContain('19 HTM');

    const playSolveBtn = screen.getByRole('button', { name: 'Play Solve' });
    expect(hasClassToken(playSolveBtn, 'min-h-12')).toBe(true);
    fireEvent.click(playSolveBtn);
    expect(plainHarness.onPlaySolve).toHaveBeenCalledTimes(1);

    const dismissBtn = screen.getByRole('button', { name: 'Dismiss notification' });
    expect(hasClassToken(dismissBtn, 'min-h-12')).toBe(true);
    fireEvent.click(dismissBtn);
    expect(plainHarness.onDismiss).toHaveBeenCalledTimes(1);

    const devHarness = createBannerHarness({
      banner: SAMPLE_SOLUTION_READY_BANNER,
      devMode: true,
    });
    rerender(<StatusBanner {...devHarness.props} />);

    const devPill = screen.getByRole('status');
    const monoMetrics = devPill.querySelector('.font-mono.tabular-nums');
    expect(monoMetrics).not.toBeNull();
    expect(monoMetrics?.textContent).toMatch(/19\s*HTM/);
    expect(monoMetrics?.textContent).toMatch(/24\s*ms/);
    expect(monoMetrics?.textContent).toContain('Optimal');
  });

  it('T9: renders solved celebration banner with Replay CTA and dismiss button', () => {
    const harness = createBannerHarness({ banner: SAMPLE_SOLVED_BANNER, devMode: false });
    render(<StatusBanner {...harness.props} />);

    const pill = screen.getByRole('status');
    expect(pill.getAttribute('data-banner-kind')).toBe('solved');
    expect(hasClassToken(pill, 'bg-success-container')).toBe(true);
    expect(pill.textContent).toContain(SAMPLE_SOLVED_BANNER.message);

    const replayBtn = screen.getByRole('button', { name: 'Replay' });
    expect(hasClassToken(replayBtn, 'min-h-12')).toBe(true);
    fireEvent.click(replayBtn);
    expect(harness.onReplay).toHaveBeenCalledTimes(1);

    const dismissBtn = screen.getByRole('button', { name: 'Dismiss notification' });
    fireEvent.click(dismissBtn);
    expect(harness.onDismiss).toHaveBeenCalledTimes(1);
  });

  it('T10: renders validation-error alert hiding error code in Plain mode and revealing translate="no" code badge in Dev mode', () => {
    const plainHarness = createBannerHarness({
      banner: SAMPLE_VALIDATION_ERROR_BANNER,
      devMode: false,
    });
    const { container, rerender } = render(<StatusBanner {...plainHarness.props} />);

    const alert = screen.getByRole('alert');
    expect(alert.getAttribute('data-banner-kind')).toBe('validation-error');
    expect(hasClassToken(alert, 'bg-error-container')).toBe(true);
    expect(alert.textContent).toContain(SAMPLE_VALIDATION_ERROR_BANNER.message);
    expect(container.textContent).not.toContain('CORNER_TWIST_PARITY');
    expect(screen.queryByTestId('banner-error-code')).toBeNull();

    const resetBtn = screen.getByRole('button', { name: 'Reset Cube' });
    expect(hasClassToken(resetBtn, 'min-h-12')).toBe(true);
    fireEvent.click(resetBtn);
    expect(plainHarness.onResetCube).toHaveBeenCalledTimes(1);

    const devParityHarness = createBannerHarness({
      banner: SAMPLE_VALIDATION_ERROR_BANNER,
      devMode: true,
    });
    rerender(<StatusBanner {...devParityHarness.props} />);

    const codeBadge = screen.getByTestId('banner-error-code');
    expect(codeBadge.tagName.toLowerCase()).toBe('code');
    expect(codeBadge.getAttribute('translate')).toBe('no');
    expect(hasClassToken(codeBadge, 'font-mono')).toBe(true);
    expect(codeBadge.textContent).toBe('CORNER_TWIST_PARITY');

    const notationErrorBanner: StudioBanner = {
      kind: 'validation-error',
      code: 'INVALID_MOVE_TOKEN',
      message: 'Could not read that move sequence.',
    };
    const devNotationHarness = createBannerHarness({
      banner: notationErrorBanner,
      devMode: true,
    });
    rerender(<StatusBanner {...devNotationHarness.props} />);
    expect(screen.getByTestId('banner-error-code').textContent).toBe('INVALID_MOVE_TOKEN');

    // Simulated validation-error renders non-destructive Dismiss Test instead of Reset Cube.
    const simulatedBanner: StudioBanner = {
      kind: 'validation-error',
      code: 'CORNER_TWIST_PARITY',
      isSimulated: true,
      message: 'Simulated validator check: twisted corner. (Your current cube was not changed.)',
    };
    const simulatedHarness = createBannerHarness({
      banner: simulatedBanner,
      devMode: true,
    });
    rerender(<StatusBanner {...simulatedHarness.props} />);
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(screen.getByTestId('banner-error-code').textContent).toBe('CORNER_TWIST_PARITY');
    expect(screen.queryByRole('button', { name: 'Reset Cube' })).toBeNull();
    const dismissTestBtn = screen.getByRole('button', { name: 'Dismiss Test' });
    expect(hasClassToken(dismissTestBtn, 'min-h-12')).toBe(true);
    fireEvent.click(dismissTestBtn);
    expect(simulatedHarness.onDismiss).toHaveBeenCalledTimes(1);
    expect(simulatedHarness.onResetCube).not.toHaveBeenCalled();
  });

  it('T11: renders pattern-loaded toast without action CTAs and with dismiss button', () => {
    const harness = createBannerHarness({ banner: SAMPLE_PATTERN_LOADED_BANNER, devMode: false });
    render(<StatusBanner {...harness.props} />);

    const pill = screen.getByRole('status');
    expect(pill.getAttribute('data-banner-kind')).toBe('pattern-loaded');
    expect(hasClassToken(pill, 'bg-primary-container')).toBe(true);
    expect(pill.textContent).toContain('Loaded Superflip pattern (20 turns).');

    expect(screen.queryByRole('button', { name: 'Play Solve' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Replay' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Reset Cube' })).toBeNull();

    const dismissBtn = screen.getByRole('button', { name: 'Dismiss notification' });
    expect(hasClassToken(dismissBtn, 'min-h-12')).toBe(true);
    fireEvent.click(dismissBtn);
    expect(harness.onDismiss).toHaveBeenCalledTimes(1);
  });

  it('T12: renders coop-degraded warning hiding reason in Plain mode and revealing translate="no" code in Dev mode', () => {
    const plainHarness = createBannerHarness({
      banner: SAMPLE_COOP_DEGRADED_BANNER,
      devMode: false,
    });
    const { container, rerender } = render(<StatusBanner {...plainHarness.props} />);

    const pill = screen.getByRole('status');
    expect(pill.getAttribute('data-banner-kind')).toBe('coop-degraded');
    expect(hasClassToken(pill, 'bg-warning-container')).toBe(true);
    expect(pill.textContent).toContain(SAMPLE_COOP_DEGRADED_BANNER.message);
    expect(container.textContent).not.toContain('CROSS_ORIGIN_ISOLATION_REQUIRED');
    expect(screen.queryByTestId('banner-degraded-reason')).toBeNull();

    const dismissBtn = screen.getByRole('button', { name: 'Dismiss notification' });
    expect(hasClassToken(dismissBtn, 'min-h-12')).toBe(true);
    fireEvent.click(dismissBtn);
    expect(plainHarness.onDismiss).toHaveBeenCalledTimes(1);

    const devHarness = createBannerHarness({
      banner: SAMPLE_COOP_DEGRADED_BANNER,
      devMode: true,
    });
    rerender(<StatusBanner {...devHarness.props} />);

    const reasonBadge = screen.getByTestId('banner-degraded-reason');
    expect(reasonBadge.tagName.toLowerCase()).toBe('code');
    expect(reasonBadge.getAttribute('translate')).toBe('no');
    expect(hasClassToken(reasonBadge, 'font-mono')).toBe(true);
    expect(reasonBadge.textContent).toBe('CROSS_ORIGIN_ISOLATION_REQUIRED');
  });

  it('T13: renders cancelled search notice with secondary-container styling and dismiss button', () => {
    const harness = createBannerHarness({ banner: SAMPLE_CANCELLED_BANNER, devMode: false });
    render(<StatusBanner {...harness.props} />);

    const pill = screen.getByRole('status');
    expect(pill.getAttribute('data-banner-kind')).toBe('cancelled');
    expect(hasClassToken(pill, 'bg-secondary-container')).toBe(true);
    expect(pill.textContent).toContain(SAMPLE_CANCELLED_BANNER.message);

    const dismissBtn = screen.getByRole('button', { name: 'Dismiss notification' });
    expect(hasClassToken(dismissBtn, 'min-h-12')).toBe(true);
    fireEvent.click(dismissBtn);
    expect(harness.onDismiss).toHaveBeenCalledTimes(1);
  });

  it('T14: enforces min-h-12 touch target across all rendered buttons for all 6 banner states', () => {
    const cases: readonly { readonly banner: StudioBanner; readonly expectedButtons: number }[] = [
      { banner: SAMPLE_SOLUTION_READY_BANNER, expectedButtons: 2 },
      { banner: SAMPLE_SOLVED_BANNER, expectedButtons: 2 },
      { banner: SAMPLE_VALIDATION_ERROR_BANNER, expectedButtons: 2 },
      { banner: SAMPLE_PATTERN_LOADED_BANNER, expectedButtons: 1 },
      { banner: SAMPLE_COOP_DEGRADED_BANNER, expectedButtons: 1 },
      { banner: SAMPLE_CANCELLED_BANNER, expectedButtons: 1 },
    ];

    for (const testCase of cases) {
      const harness = createBannerHarness({ banner: testCase.banner, devMode: true });
      render(<StatusBanner {...harness.props} />);

      const buttons = screen.getAllByRole('button');
      expect(buttons).toHaveLength(testCase.expectedButtons);
      for (const button of buttons) {
        expect(hasClassToken(button, 'min-h-12')).toBe(true);
      }

      const dismissBtn = screen.getByRole('button', { name: 'Dismiss notification' });
      expect(hasClassToken(dismissBtn, 'min-w-12')).toBe(true);

      cleanup();
    }
  });
});

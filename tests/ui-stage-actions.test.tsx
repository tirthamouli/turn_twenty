// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  applyMoves,
  createSolvedCube,
  parseMoves,
  SOLVED_FACELETS,
  toFacelets,
} from '../src/core';
import type {
  ClassicPresetId,
  SolveProgress,
  SolverMode,
} from '../src/core';
import type { OptimalCapabilities } from '../src/solvers/types';
import { CustomNotationDialog } from '../src/ui/CustomNotationDialog';
import type { CustomNotationDialogProps } from '../src/ui/CustomNotationDialog';
import { ScrambleSplitButton } from '../src/ui/ScrambleSplitButton';
import type { ScrambleSplitButtonProps } from '../src/ui/ScrambleSplitButton';
import { StageActionBar, StageTelemetryPill } from '../src/ui/StageActionBar';
import type { StageActionBarProps, StageTelemetryPillProps } from '../src/ui/StageActionBar';
import type { CustomInputResult } from '../src/ui/useStudioState';

const SUPPORTED_OPTIMAL: OptimalCapabilities = {
  supported: true,
  crossOriginIsolated: true,
  sharedArrayBufferAvailable: true,
  defaultTier: 'cube48opt1',
  hardwareConcurrency: 8,
};

const UNSUPPORTED_OPTIMAL: OptimalCapabilities = {
  supported: false,
  reason: 'CROSS_ORIGIN_ISOLATION_REQUIRED',
  crossOriginIsolated: false,
  sharedArrayBufferAvailable: false,
  defaultTier: 'cube48opt1',
  hardwareConcurrency: 4,
};

function makeCornerTwistFacelets(): string {
  const cube = createSolvedCube();
  cube.co[0] = 1;
  return toFacelets(cube);
}

function makeEdgeFlipFacelets(): string {
  const cube = createSolvedCube();
  cube.eo[0] = 1;
  return toFacelets(cube);
}

function makeScrambledFacelets(notation: string): string {
  return toFacelets(applyMoves(createSolvedCube(), parseMoves(notation)));
}

function hasClassToken(element: Element, token: string): boolean {
  return element.classList.contains(token);
}

interface ScrambleHarness {
  readonly props: ScrambleSplitButtonProps;
  readonly onOpenChange: ReturnType<typeof vi.fn<(open: boolean) => void>>;
  readonly onScrambleRandom: ReturnType<typeof vi.fn<() => void>>;
  readonly onScrambleEasy: ReturnType<typeof vi.fn<() => void>>;
  readonly onSelectPreset: ReturnType<typeof vi.fn<(presetId: ClassicPresetId) => void>>;
  readonly onOpenCustomNotation: ReturnType<typeof vi.fn<() => void>>;
}

function createScrambleHarness(
  overrides?: Partial<ScrambleSplitButtonProps>,
): ScrambleHarness {
  const onOpenChange = vi.fn<(open: boolean) => void>();
  const onScrambleRandom = vi.fn<() => void>();
  const onScrambleEasy = vi.fn<() => void>();
  const onSelectPreset = vi.fn<(presetId: ClassicPresetId) => void>();
  const onOpenCustomNotation = vi.fn<() => void>();

  const props: ScrambleSplitButtonProps = {
    onScrambleRandom,
    onScrambleEasy,
    onSelectPreset,
    onOpenCustomNotation,
    ...overrides,
  };

  return {
    props,
    onOpenChange,
    onScrambleRandom,
    onScrambleEasy,
    onSelectPreset,
    onOpenCustomNotation,
  };
}

interface DialogHarness {
  readonly props: CustomNotationDialogProps;
  readonly onClose: ReturnType<typeof vi.fn<() => void>>;
  readonly onApply: ReturnType<typeof vi.fn<(rawInput: string) => CustomInputResult | undefined>>;
}

function createDialogHarness(
  overrides?: Partial<CustomNotationDialogProps>,
): DialogHarness {
  const onClose = vi.fn<() => void>();
  const onApply = vi.fn<(rawInput: string) => CustomInputResult | undefined>();

  const props: CustomNotationDialogProps = {
    open: true,
    devMode: false,
    onClose,
    onApply,
    ...overrides,
  };

  return {
    props,
    onClose,
    onApply,
  };
}

interface StageBarHarness {
  readonly props: StageActionBarProps;
  readonly onScrambleRandom: ReturnType<typeof vi.fn<() => void>>;
  readonly onScrambleEasy: ReturnType<typeof vi.fn<() => void>>;
  readonly onSelectPreset: ReturnType<typeof vi.fn<(presetId: ClassicPresetId) => void>>;
  readonly onOpenCustomNotation: ReturnType<typeof vi.fn<() => void>>;
  readonly onSelectSolverMode: ReturnType<typeof vi.fn<(mode: SolverMode) => void>>;
  readonly onSolve: ReturnType<typeof vi.fn<(modeOverride?: SolverMode) => void>>;
  readonly onCancelSolve: ReturnType<typeof vi.fn<() => void>>;
  readonly onSwitchToQuick: ReturnType<typeof vi.fn<() => void>>;
}

function createStageBarHarness(overrides?: Partial<StageActionBarProps>): StageBarHarness {
  const onScrambleRandom = vi.fn<() => void>();
  const onScrambleEasy = vi.fn<() => void>();
  const onSelectPreset = vi.fn<(presetId: ClassicPresetId) => void>();
  const onOpenCustomNotation = vi.fn<() => void>();
  const onSelectSolverMode = vi.fn<(mode: SolverMode) => void>();
  const onSolve = vi.fn<(modeOverride?: SolverMode) => void>();
  const onCancelSolve = vi.fn<() => void>();
  const onSwitchToQuick = vi.fn<() => void>();

  const props: StageActionBarProps = {
    isSolved: true,
    isSolving: false,
    hasSolution: false,
    solverMode: 'fast',
    activeSolveMode: null,
    activeSolutionMode: null,
    optimalCapabilities: SUPPORTED_OPTIMAL,
    solveProgress: null,
    optimalSlowWarning: false,
    optimalTableCached: false,
    devMode: false,
    dockOpen: true,
    onScrambleRandom,
    onScrambleEasy,
    onSelectPreset,
    onOpenCustomNotation,
    onSelectSolverMode,
    onSolve,
    onCancelSolve,
    onSwitchToQuick,
    ...overrides,
  };

  return {
    props,
    onScrambleRandom,
    onScrambleEasy,
    onSelectPreset,
    onOpenCustomNotation,
    onSelectSolverMode,
    onSolve,
    onCancelSolve,
    onSwitchToQuick,
  };
}

function getSplitPrimaryAndCaret(): {
  readonly primary: HTMLButtonElement;
  readonly caret: HTMLButtonElement;
} {
  const root = screen.getByTestId('scramble-split-button');
  const primary = within(root).getByRole('button', { name: 'Scramble' });
  const caret = within(root).getByRole('button', { name: 'Scramble options' });
  if (!(primary instanceof HTMLButtonElement) || !(caret instanceof HTMLButtonElement)) {
    throw new Error('Expected Scramble split button halves to be HTMLButtonElement instances.');
  }
  return { primary, caret };
}

afterEach(() => {
  cleanup();
});

describe('ScrambleSplitButton', () => {
  it('T1: renders M3 split halves, primary vs secondary variants, ARIA menu attributes, and primary click callback', () => {
    const primaryHarness = createScrambleHarness({ variant: 'primary' });
    const { rerender } = render(<ScrambleSplitButton {...primaryHarness.props} />);

    const root = screen.getByTestId('scramble-split-button');
    expect(root.getAttribute('data-variant')).toBe('primary');

    const { primary, caret } = getSplitPrimaryAndCaret();
    expect(hasClassToken(primary, 'split-btn-left')).toBe(true);
    expect(hasClassToken(primary, 'min-h-12')).toBe(true);
    expect(hasClassToken(primary, 'bg-primary')).toBe(true);
    expect(hasClassToken(primary, 'text-on-primary')).toBe(true);
    expect(hasClassToken(primary, 'border-primary')).toBe(true);

    expect(hasClassToken(caret, 'split-btn-right')).toBe(true);
    expect(hasClassToken(caret, 'min-h-12')).toBe(true);
    expect(hasClassToken(caret, 'min-w-12')).toBe(true);
    expect(hasClassToken(caret, 'bg-primary')).toBe(true);
    expect(hasClassToken(caret, 'text-on-primary')).toBe(true);

    const pair = primary.parentElement;
    expect(pair).not.toBeNull();
    expect(pair?.classList.contains('gap-[2px]')).toBe(true);

    expect(caret.getAttribute('aria-haspopup')).toBe('menu');
    expect(caret.getAttribute('aria-expanded')).toBe('false');
    const controlledId = caret.getAttribute('aria-controls');
    expect(controlledId).toBeTruthy();

    fireEvent.click(primary);
    expect(primaryHarness.onScrambleRandom).toHaveBeenCalledTimes(1);

    fireEvent.click(caret);
    expect(caret.getAttribute('aria-expanded')).toBe('true');
    const menu = screen.getByRole('menu', { name: 'Scramble options' });
    expect(menu.id).toBe(controlledId);

    const secondaryHarness = createScrambleHarness({ variant: 'secondary' });
    rerender(<ScrambleSplitButton {...secondaryHarness.props} />);

    expect(screen.getByTestId('scramble-split-button').getAttribute('data-variant')).toBe(
      'secondary',
    );
    const updated = getSplitPrimaryAndCaret();
    expect(hasClassToken(updated.primary, 'bg-secondary-container')).toBe(true);
    expect(hasClassToken(updated.primary, 'text-on-secondary-container')).toBe(true);
    expect(hasClassToken(updated.primary, 'border-outline')).toBe(true);
    expect(hasClassToken(updated.caret, 'bg-secondary-container')).toBe(true);
    expect(hasClassToken(updated.caret, 'text-on-secondary-container')).toBe(true);
    expect(hasClassToken(updated.caret, 'border-outline')).toBe(true);
  });

  it('T2: opens popover menu with all 6 min-h-12 menuitems firing exact callbacks and closing menu', () => {
    const harness = createScrambleHarness({ variant: 'secondary' });
    render(<ScrambleSplitButton {...harness.props} />);

    const cases: readonly {
      readonly label: string;
      readonly assertCalled: () => void;
    }[] = [
      {
        label: 'Random (~20 turns)',
        assertCalled: () => {
          expect(harness.onScrambleRandom).toHaveBeenCalledTimes(1);
        },
      },
      {
        label: 'Easy (6–8 turns)',
        assertCalled: () => {
          expect(harness.onScrambleEasy).toHaveBeenCalledTimes(1);
        },
      },
      {
        label: 'Checkerboard',
        assertCalled: () => {
          expect(harness.onSelectPreset).toHaveBeenCalledWith('checkerboard');
        },
      },
      {
        label: 'Superflip',
        assertCalled: () => {
          expect(harness.onSelectPreset).toHaveBeenCalledWith('superflip');
        },
      },
      {
        label: 'Cube-in-a-Cube',
        assertCalled: () => {
          expect(harness.onSelectPreset).toHaveBeenCalledWith('cube-in-a-cube');
        },
      },
      {
        label: 'Custom Notation…',
        assertCalled: () => {
          expect(harness.onOpenCustomNotation).toHaveBeenCalledTimes(1);
        },
      },
    ];

    for (const itemCase of cases) {
      const { caret } = getSplitPrimaryAndCaret();
      fireEvent.click(caret);

      const menu = screen.getByRole('menu', { name: 'Scramble options' });
      expect(within(menu).getByText('Classic Patterns')).toBeTruthy();

      const menuItems = within(menu).getAllByRole('menuitem');
      expect(menuItems).toHaveLength(6);
      for (const item of menuItems) {
        expect(hasClassToken(item, 'min-h-12')).toBe(true);
      }

      const target = within(menu).getByRole('menuitem', { name: itemCase.label });
      fireEvent.click(target);

      itemCase.assertCalled();
      expect(screen.queryByRole('menu')).toBeNull();
      expect(caret.getAttribute('aria-expanded')).toBe('false');
    }

    expect(harness.onSelectPreset).toHaveBeenCalledTimes(3);
  });

  it('T3: dismisses on Escape and outside click, supports controlled open/onOpenChange, and suppresses menu when disabled', () => {
    const harness = createScrambleHarness();
    const { rerender } = render(<ScrambleSplitButton {...harness.props} />);

    // Uncontrolled Escape closes menu and returns focus to caret.
    const { primary, caret } = getSplitPrimaryAndCaret();
    fireEvent.click(caret);
    expect(screen.getByRole('menu')).toBeTruthy();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(caret);

    // Uncontrolled mousedown inside menu keeps it open; outside closes it.
    fireEvent.click(caret);
    const openMenu = screen.getByRole('menu');
    fireEvent.mouseDown(openMenu);
    expect(screen.getByRole('menu')).toBeTruthy();
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole('menu')).toBeNull();

    // Primary click while open invokes random scramble and closes menu.
    fireEvent.click(caret);
    expect(screen.getByRole('menu')).toBeTruthy();
    fireEvent.click(primary);
    expect(harness.onScrambleRandom).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu')).toBeNull();

    // Controlled mode: closed.
    const controlled = createScrambleHarness({ open: false });
    rerender(
      <ScrambleSplitButton
        {...controlled.props}
        onOpenChange={controlled.onOpenChange}
      />,
    );
    const controlledButtons = getSplitPrimaryAndCaret();
    expect(screen.queryByRole('menu')).toBeNull();
    fireEvent.click(controlledButtons.caret);
    expect(controlled.onOpenChange).toHaveBeenCalledWith(true);
    expect(screen.queryByRole('menu')).toBeNull();

    // Controlled mode: open.
    rerender(
      <ScrambleSplitButton
        {...controlled.props}
        open
        onOpenChange={controlled.onOpenChange}
      />,
    );
    expect(screen.getByRole('menu')).toBeTruthy();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(controlled.onOpenChange).toHaveBeenCalledWith(false);

    // Disabled suppresses menu even when open={true} and disables both halves.
    const disabledHarness = createScrambleHarness({ disabled: true, open: true });
    rerender(<ScrambleSplitButton {...disabledHarness.props} />);
    const disabledButtons = getSplitPrimaryAndCaret();
    expect(disabledButtons.primary.disabled).toBe(true);
    expect(disabledButtons.caret.disabled).toBe(true);
    expect(disabledButtons.caret.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('menu')).toBeNull();

    fireEvent.click(disabledButtons.primary);
    fireEvent.click(disabledButtons.caret);
    expect(disabledHarness.onScrambleRandom).not.toHaveBeenCalled();
  });
});

describe('CustomNotationDialog', () => {
  it('T4: returns null when closed; renders accessible modal with min-h-12 buttons and handles all dismissal paths', () => {
    const closedHarness = createDialogHarness({ open: false });
    const { container, rerender } = render(<CustomNotationDialog {...closedHarness.props} />);
    expect(container.firstChild).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();

    const openHarness = createDialogHarness({ open: true });
    rerender(<CustomNotationDialog {...openHarness.props} />);

    const backdrop = screen.getByTestId('custom-dialog-backdrop');
    const dialog = screen.getByRole('dialog');
    expect(dialog.getAttribute('aria-modal')).toBe('true');

    const labelledById = dialog.getAttribute('aria-labelledby');
    const describedById = dialog.getAttribute('aria-describedby');
    expect(labelledById).toBeTruthy();
    expect(describedById).toBeTruthy();
    const titleEl = labelledById !== null ? document.getElementById(labelledById) : null;
    const descEl = describedById !== null ? document.getElementById(describedById) : null;
    expect(titleEl?.textContent).toContain('Custom Notation');
    expect(descEl?.textContent.trim().length ?? 0).toBeGreaterThan(0);

    const closeBtn = within(dialog).getByRole('button', { name: 'Close dialog' });
    const cancelBtn = within(dialog).getByRole('button', { name: 'Cancel' });
    const applyBtn = within(dialog).getByRole('button', { name: 'Apply Scramble' });
    expect(hasClassToken(closeBtn, 'min-h-12')).toBe(true);
    expect(hasClassToken(closeBtn, 'min-w-12')).toBe(true);
    expect(hasClassToken(cancelBtn, 'min-h-12')).toBe(true);
    expect(hasClassToken(applyBtn, 'min-h-12')).toBe(true);

    // Click inside dialog panel does NOT dismiss.
    fireEvent.click(dialog);
    expect(openHarness.onClose).not.toHaveBeenCalled();

    // Backdrop self-click dismisses.
    fireEvent.click(backdrop);
    expect(openHarness.onClose).toHaveBeenCalledTimes(1);

    // Escape dismisses.
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(openHarness.onClose).toHaveBeenCalledTimes(2);

    // Cancel dismisses.
    fireEvent.click(cancelBtn);
    expect(openHarness.onClose).toHaveBeenCalledTimes(3);

    // Close button dismisses.
    fireEvent.click(closeBtn);
    expect(openHarness.onClose).toHaveBeenCalledTimes(4);
  });

  it('T5: Plain Mode validates Singmaster via src/core, rejects empty/bad tokens/54-char facelets without error code badge, and resets on edit or reopen', () => {
    const harness = createDialogHarness({ open: true, devMode: false });
    const { rerender } = render(<CustomNotationDialog {...harness.props} />);

    expect(screen.getByText('Move sequence')).toBeTruthy();
    expect(screen.queryByText(/54-char URFDLB/i)).toBeNull();

    const textarea = screen.getByRole('textbox');
    expect(textarea.getAttribute('translate')).toBe('no');
    expect(textarea.getAttribute('spellcheck')).toBe('false');
    expect(hasClassToken(textarea, 'font-mono')).toBe(true);
    expect(hasClassToken(textarea, 'track-well')).toBe(true);

    const applyBtn = screen.getByRole('button', { name: 'Apply Scramble' });

    // Empty input.
    fireEvent.change(textarea, { target: { value: '   ' } });
    fireEvent.click(applyBtn);
    expect(screen.getByRole('alert').textContent.length).toBeGreaterThan(0);
    expect(screen.queryByTestId('custom-dialog-error-code')).toBeNull();
    expect(textarea.getAttribute('aria-invalid')).toBe('true');
    expect(harness.onApply).not.toHaveBeenCalled();
    expect(harness.onClose).not.toHaveBeenCalled();

    // Editing clears error immediately.
    fireEvent.change(textarea, { target: { value: 'R' } });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(textarea.getAttribute('aria-invalid')).toBe('false');

    // Invalid Singmaster token.
    fireEvent.change(textarea, { target: { value: 'R Q U' } });
    fireEvent.click(applyBtn);
    expect(screen.getByRole('alert').textContent.length).toBeGreaterThan(0);
    expect(screen.queryByTestId('custom-dialog-error-code')).toBeNull();
    expect(harness.onApply).not.toHaveBeenCalled();

    // 54-char facelet string rejected in Plain Mode.
    fireEvent.change(textarea, { target: { value: SOLVED_FACELETS } });
    fireEvent.click(applyBtn);
    expect(screen.getByRole('alert').textContent.length).toBeGreaterThan(0);
    expect(screen.queryByTestId('custom-dialog-error-code')).toBeNull();
    expect(harness.onApply).not.toHaveBeenCalled();

    // Reopening resets draft input and error.
    rerender(<CustomNotationDialog {...harness.props} open={false} />);
    rerender(<CustomNotationDialog {...harness.props} open />);
    const reopenedTextarea = screen.getByRole('textbox');
    if (!(reopenedTextarea instanceof HTMLTextAreaElement)) {
      throw new Error('Expected dialog input to be an HTMLTextAreaElement.');
    }
    expect(reopenedTextarea.value).toBe('');
    expect(screen.queryByRole('alert')).toBeNull();

    // Valid Singmaster calls onApply and onClose.
    fireEvent.change(reopenedTextarea, { target: { value: "  R U R' U'  " } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply Scramble' }));
    expect(harness.onApply).toHaveBeenCalledTimes(1);
    expect(harness.onApply).toHaveBeenCalledWith("R U R' U'");
    expect(harness.onClose).toHaveBeenCalledTimes(1);
  });

  it('T6: Dev Mode accepts valid 54-char URFDLB facelets, rejects invalid length/char/parity with translate="no" code badge, and stays open if onApply returns { ok: false }', () => {
    const harness = createDialogHarness({ open: true, devMode: true });
    render(<CustomNotationDialog {...harness.props} />);

    expect(screen.getByText('Move sequence or 54-char URFDLB facelets')).toBeTruthy();
    const textarea = screen.getByRole('textbox');
    const applyBtn = screen.getByRole('button', { name: 'Apply Scramble' });

    const invalidCases: readonly { readonly input: string; readonly expectedCode: string }[] = [
      { input: 'U'.repeat(25), expectedCode: 'INVALID_LENGTH' },
      { input: `X${SOLVED_FACELETS.slice(1)}`, expectedCode: 'INVALID_CHAR' },
      { input: makeCornerTwistFacelets(), expectedCode: 'CORNER_TWIST_PARITY' },
      { input: makeEdgeFlipFacelets(), expectedCode: 'EDGE_FLIP_PARITY' },
      { input: 'R Z U', expectedCode: 'INVALID_MOVE_TOKEN' },
    ];

    for (const bad of invalidCases) {
      fireEvent.change(textarea, { target: { value: bad.input } });
      fireEvent.click(applyBtn);

      expect(screen.getByRole('alert')).toBeTruthy();
      const codeBadge = screen.getByTestId('custom-dialog-error-code');
      expect(codeBadge.tagName.toLowerCase()).toBe('code');
      expect(codeBadge.getAttribute('translate')).toBe('no');
      expect(codeBadge.textContent).toBe(bad.expectedCode);
      expect(harness.onApply).not.toHaveBeenCalled();
      expect(harness.onClose).not.toHaveBeenCalled();
    }

    // Valid facelet rejected server/controller-side stays open and surfaces error code.
    const scrambledFacelets = makeScrambledFacelets("R U R' U' F2");
    harness.onApply.mockReturnValueOnce({
      ok: false,
      error: 'Controller rejected layout.',
      code: 'PERMUTATION_PARITY',
    });
    fireEvent.change(textarea, { target: { value: scrambledFacelets } });
    fireEvent.click(applyBtn);

    expect(harness.onApply).toHaveBeenCalledWith(scrambledFacelets);
    expect(harness.onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toContain('Controller rejected layout.');
    expect(screen.getByTestId('custom-dialog-error-code').textContent).toBe('PERMUTATION_PARITY');

    // Valid 54-char facelet accepted closes dialog.
    harness.onApply.mockReturnValueOnce({ ok: true });
    fireEvent.change(textarea, { target: { value: SOLVED_FACELETS } });
    fireEvent.click(applyBtn);
    expect(harness.onApply).toHaveBeenCalledWith(SOLVED_FACELETS);
    expect(harness.onClose).toHaveBeenCalledTimes(1);
  });
});

describe('StageActionBar & StageTelemetryPill', () => {
  it('T7: State 1 (Solved) elevates ScrambleSplitButton to primary and hides solver toggle, Solve Cube, Cancel Search, and telemetry pill', () => {
    const harness = createStageBarHarness({
      isSolved: true,
      isSolving: false,
      hasSolution: false,
    });
    render(<StageActionBar {...harness.props} />);

    const bar = screen.getByTestId('stage-action-bar');
    expect(bar.getAttribute('data-stage-state')).toBe('solved');
    expect(bar.getAttribute('data-docked-above-playback')).toBe('false');

    expect(screen.getByTestId('scramble-split-button').getAttribute('data-variant')).toBe(
      'primary',
    );
    expect(screen.queryByRole('group', { name: 'Solver mode' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Solve Cube' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Cancel Search' })).toBeNull();
    expect(screen.queryByTestId('stage-telemetry-pill')).toBeNull();
  });

  it('T8: State 2 (Scrambled) renders secondary Scramble, Plain vs Dev solver toggle, primary Solve Cube CTA, and disabled Optimal with COOP/COEP description', () => {
    const plainHarness = createStageBarHarness({
      isSolved: false,
      isSolving: false,
      hasSolution: false,
      solverMode: 'fast',
      devMode: false,
      optimalCapabilities: SUPPORTED_OPTIMAL,
    });
    const { rerender } = render(<StageActionBar {...plainHarness.props} />);

    const bar = screen.getByTestId('stage-action-bar');
    expect(bar.getAttribute('data-stage-state')).toBe('scrambled');
    expect(bar.getAttribute('data-docked-above-playback')).toBe('false');
    expect(screen.getByTestId('scramble-split-button').getAttribute('data-variant')).toBe(
      'secondary',
    );

    const group = screen.getByRole('group', { name: 'Solver mode' });
    const quickBtn = within(group).getByRole('button', { name: 'Quick' });
    const shortestBtn = within(group).getByRole('button', { name: 'Shortest' });
    expect(quickBtn.getAttribute('aria-pressed')).toBe('true');
    expect(shortestBtn.getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(shortestBtn);
    expect(plainHarness.onSelectSolverMode).toHaveBeenCalledWith('optimal');

    const solveBtn = screen.getByRole('button', { name: 'Solve Cube' });
    expect(hasClassToken(solveBtn, 'bg-primary')).toBe(true);
    expect(hasClassToken(solveBtn, 'text-on-primary')).toBe(true);
    fireEvent.click(solveBtn);
    expect(plainHarness.onSolve).toHaveBeenCalledTimes(1);

    // Dev Mode labels + unsupported Optimal COOP/COEP description.
    const devUnsupported = createStageBarHarness({
      isSolved: false,
      isSolving: false,
      hasSolution: false,
      solverMode: 'fast',
      devMode: true,
      optimalCapabilities: UNSUPPORTED_OPTIMAL,
    });
    rerender(<StageActionBar {...devUnsupported.props} />);

    const devGroup = screen.getByRole('group', { name: 'Solver mode' });
    expect(within(devGroup).getByRole('button', { name: 'Fast · Kociemba' })).toBeTruthy();
    const optimalBtn = within(devGroup).getByRole('button', { name: 'Optimal · WASM ≤20' });
    if (!(optimalBtn instanceof HTMLButtonElement)) {
      throw new Error('Expected Optimal toggle option to be an HTMLButtonElement.');
    }
    expect(optimalBtn.disabled).toBe(true);
    const describedById = optimalBtn.getAttribute('aria-describedby');
    expect(describedById).toBeTruthy();
    const descEl = describedById !== null ? document.getElementById(describedById) : null;
    expect(descEl?.textContent).toMatch(/cross-origin|coop|coep/i);
  });

  it('T9: State 3 (Solving) morphs Solve into Cancel Search, disables Scramble, renders Plain vs Dev telemetry pill, IndexedDB badge, and slow warning', () => {
    const optimalProgress: SolveProgress = {
      phase: 'searching',
      currentDepth: 18,
      nodesExplored: 1250000,
      elapsedMs: 3200,
    };

    const plainSolving = createStageBarHarness({
      isSolved: false,
      isSolving: true,
      hasSolution: false,
      solverMode: 'optimal',
      activeSolveMode: 'optimal',
      solveProgress: optimalProgress,
      optimalSlowWarning: true,
      optimalTableCached: true,
      devMode: false,
    });
    const { rerender } = render(<StageActionBar {...plainSolving.props} />);

    const bar = screen.getByTestId('stage-action-bar');
    expect(bar.getAttribute('data-stage-state')).toBe('solving');

    const { primary, caret } = getSplitPrimaryAndCaret();
    expect(primary.disabled).toBe(true);
    expect(caret.disabled).toBe(true);

    const group = screen.getByRole('group', { name: 'Solver mode' });
    for (const toggleBtn of within(group).getAllByRole('button')) {
      expect(toggleBtn instanceof HTMLButtonElement && toggleBtn.disabled).toBe(true);
    }

    expect(screen.queryByRole('button', { name: 'Solve Cube' })).toBeNull();
    const cancelBtn = screen.getByRole('button', { name: 'Cancel Search' });
    expect(hasClassToken(cancelBtn, 'bg-error-container')).toBe(true);
    expect(hasClassToken(cancelBtn, 'text-on-error-container')).toBe(true);
    fireEvent.click(cancelBtn);
    expect(plainSolving.onCancelSolve).toHaveBeenCalledTimes(1);

    const pill = screen.getByTestId('stage-telemetry-pill');
    expect(pill.getAttribute('role')).toBe('status');
    expect(pill.getAttribute('aria-live')).toBe('polite');
    const progressBar = within(pill).getByRole('progressbar');
    expect(progressBar.getAttribute('aria-label')).toBe(
      'Finding shortest solution',
    );
    expect(progressBar.hasAttribute('aria-valuenow')).toBe(false);
    expect(progressBar.querySelector('svg')).not.toBeNull();
    expect(progressBar.querySelector('.m3-wave-phase-indet')).not.toBeNull();
    expect(pill.querySelector('svg[width="18"][height="18"][aria-hidden="true"]')).not.toBeNull();

    expect(pill.textContent).toContain('Finding shortest solution… 3.2 s');
    expect(pill.textContent).not.toMatch(/H48 IDA\*|Phase 1|Phase 2|Depth|Nodes/i);
    expect(screen.queryByTestId('telemetry-idb-cached')).toBeNull();

    const slowWarning = screen.getByTestId('telemetry-slow-warning');
    expect(hasClassToken(slowWarning, 'bg-warning-container')).toBe(true);
    expect(hasClassToken(slowWarning, 'text-on-warning-container')).toBe(true);
    const switchBtn = within(slowWarning).getByRole('button', { name: 'Switch to Quick' });
    expect(hasClassToken(switchBtn, 'min-h-12')).toBe(true);
    fireEvent.click(switchBtn);
    expect(plainSolving.onSwitchToQuick).toHaveBeenCalledTimes(1);

    // Plain Mode Fast copy.
    const plainFastPillProps: StageTelemetryPillProps = {
      activeSolveMode: 'fast',
      solveProgress: { phase: 'searching', subPhase: 'phase1', elapsedMs: 420 },
      devMode: false,
      optimalSlowWarning: false,
      optimalTableCached: false,
      onSwitchToQuick: undefined,
    };
    rerender(<StageTelemetryPill {...plainFastPillProps} />);
    expect(screen.getByTestId('stage-telemetry-pill').textContent).toContain('Solving…');
    expect(screen.queryByTestId('telemetry-slow-warning')).toBeNull();

    // Dev Mode Fast Phase 1 & Phase 2 + metrics.
    const devFastCases: readonly {
      readonly progress: SolveProgress;
      readonly expectedHeading: string;
    }[] = [
      {
        progress: { phase: 'initializing', elapsedMs: 120 },
        expectedHeading: 'Fast · Kociemba · Initializing tables…',
      },
      {
        progress: {
          phase: 'searching',
          subPhase: 'phase1',
          currentDepth: 7,
          nodesExplored: 420,
          elapsedMs: 15,
        },
        expectedHeading: 'Fast · Kociemba · Phase 1',
      },
      {
        progress: {
          phase: 'searching',
          subPhase: 'phase2',
          currentDepth: 11,
          nodesExplored: 1850,
          elapsedMs: 42,
        },
        expectedHeading: 'Fast · Kociemba · Phase 2',
      },
      {
        progress: { phase: 'searching', currentDepth: 14, nodesExplored: 900, elapsedMs: 1500 },
        expectedHeading: 'Fast · Kociemba · Phase 1 → Phase 2',
      },
    ];

    for (const fastCase of devFastCases) {
      rerender(
        <StageTelemetryPill
          activeSolveMode="fast"
          solveProgress={fastCase.progress}
          devMode
          optimalSlowWarning={false}
          optimalTableCached
          onSwitchToQuick={undefined}
        />,
      );
      const fastPill = screen.getByTestId('stage-telemetry-pill');
      expect(fastPill.textContent).toContain(fastCase.expectedHeading);
      expect(screen.queryByTestId('telemetry-idb-cached')).toBeNull();
    }

    // Dev Mode Optimal initializing & searching + IndexedDB Cached badge.
    rerender(
      <StageTelemetryPill
        activeSolveMode="optimal"
        solveProgress={{ phase: 'initializing', elapsedMs: 800 }}
        devMode
        optimalSlowWarning={false}
        optimalTableCached={false}
        onSwitchToQuick={undefined}
      />,
    );
    expect(screen.getByTestId('stage-telemetry-pill').textContent).toContain(
      'Optimal · WASM · Initializing H48 tables…',
    );
    expect(screen.queryByTestId('telemetry-idb-cached')).toBeNull();

    rerender(
      <StageTelemetryPill
        activeSolveMode="optimal"
        solveProgress={optimalProgress}
        devMode
        optimalSlowWarning={false}
        optimalTableCached
        onSwitchToQuick={undefined}
      />,
    );
    const devOptPill = screen.getByTestId('stage-telemetry-pill');
    expect(devOptPill.textContent).toContain('Optimal · H48 IDA*');
    expect(devOptPill.textContent).toContain('18 / 20');
    expect(devOptPill.textContent).toContain('3.2 s');
    expect(screen.getByTestId('telemetry-idb-cached').textContent).toBe('IndexedDB Cached');
  });

  it('T09b: StageTelemetryPill shows incremental Building table progress during initializing in Plain and Dev modes', () => {
    const initProgress: SolveProgress = {
      phase: 'initializing',
      currentDepth: 0,
      nodesExplored: 1_145_697_972,
      elapsedMs: 14_200,
      message: 'Building table 42%',
    };

    const { rerender } = render(
      <StageTelemetryPill
        activeSolveMode="optimal"
        solveProgress={initProgress}
        devMode={false}
        optimalSlowWarning={false}
        optimalTableCached={false}
        onSwitchToQuick={undefined}
      />,
    );

    const plainPill = screen.getByTestId('stage-telemetry-pill');
    expect(plainPill.textContent).toContain('Finding shortest solution… 14.2 s');
    expect(plainPill.textContent).toContain('Building table 42%');
    expect(plainPill.textContent).not.toMatch(/H48|Phase|Depth|Nodes/i);

    rerender(
      <StageTelemetryPill
        activeSolveMode="optimal"
        solveProgress={{
          ...initProgress,
          elapsedMs: 18_700,
          message: 'Building table 58%',
        }}
        devMode={false}
        optimalSlowWarning={false}
        optimalTableCached={false}
        onSwitchToQuick={undefined}
      />,
    );
    expect(screen.getByTestId('stage-telemetry-pill').textContent).toContain(
      'Finding shortest solution… 18.7 s · Building table 58%',
    );

    rerender(
      <StageTelemetryPill
        activeSolveMode="optimal"
        solveProgress={initProgress}
        devMode
        optimalSlowWarning={false}
        optimalTableCached={false}
        onSwitchToQuick={undefined}
      />,
    );
    const devPill = screen.getByTestId('stage-telemetry-pill');
    expect(devPill.textContent).toContain(
      'Optimal · WASM · Initializing H48 tables… (Building table 42%)',
    );
    expect(devPill.textContent).toContain('14.2 s');
  });

  it('T09c: StageTelemetryPill switches M3ExpressiveProgress from determinate Building table 64% to indeterminate searching', () => {
    const { rerender } = render(
      <StageTelemetryPill
        activeSolveMode="optimal"
        solveProgress={{
          phase: 'initializing',
          elapsedMs: 12_000,
          message: 'Building table 64%',
        }}
        devMode
        optimalSlowWarning={false}
        optimalTableCached={false}
      />,
    );

    const initBar = within(screen.getByTestId('stage-telemetry-pill')).getByRole(
      'progressbar',
    );
    expect(initBar.getAttribute('aria-valuenow')).toBe('64');
    expect(initBar.querySelector('.m3-wave-phase-det')).not.toBeNull();

    rerender(
      <StageTelemetryPill
        activeSolveMode="optimal"
        solveProgress={{
          phase: 'searching',
          currentDepth: 15,
          nodesExplored: 1024,
          elapsedMs: 14_500,
          message: 'Exploring depth 15…',
        }}
        devMode
        optimalSlowWarning={false}
        optimalTableCached
      />,
    );

    const searchBar = within(screen.getByTestId('stage-telemetry-pill')).getByRole(
      'progressbar',
    );
    expect(searchBar.hasAttribute('aria-valuenow')).toBe(false);
    expect(searchBar.querySelector('.m3-wave-phase-indet')).not.toBeNull();
  });

  it('T10: State 4 (Solution Loaded) docks above playback bar, offers Re-Solve targeting alternate mode, and disables Optimal Re-Solve when unsupported', () => {
    const fastLoadedPlain = createStageBarHarness({
      isSolved: false,
      isSolving: false,
      hasSolution: true,
      solverMode: 'fast',
      activeSolutionMode: 'fast',
      devMode: false,
      optimalCapabilities: SUPPORTED_OPTIMAL,
    });
    const { rerender } = render(<StageActionBar {...fastLoadedPlain.props} />);

    const bar = screen.getByTestId('stage-action-bar');
    expect(bar.getAttribute('data-stage-state')).toBe('solution-loaded');
    expect(bar.getAttribute('data-docked-above-playback')).toBe('true');
    expect(screen.getByTestId('scramble-split-button').getAttribute('data-variant')).toBe(
      'secondary',
    );

    const reSolveShortest = screen.getByRole('button', { name: 'Re-Solve · Shortest' });
    fireEvent.click(reSolveShortest);
    expect(fastLoadedPlain.onSolve).toHaveBeenCalledWith('optimal');

    // Optimal loaded -> Re-Solve targets Quick (Plain) / Fast (Dev).
    const optLoadedDev = createStageBarHarness({
      isSolved: false,
      isSolving: false,
      hasSolution: true,
      solverMode: 'optimal',
      activeSolutionMode: 'optimal',
      devMode: true,
      optimalCapabilities: UNSUPPORTED_OPTIMAL,
    });
    rerender(<StageActionBar {...optLoadedDev.props} />);

    const reSolveFast = screen.getByRole('button', { name: 'Re-Solve · Fast' });
    if (!(reSolveFast instanceof HTMLButtonElement)) {
      throw new Error('Expected Re-Solve button to be an HTMLButtonElement.');
    }
    expect(reSolveFast.disabled).toBe(false);
    fireEvent.click(reSolveFast);
    expect(optLoadedDev.onSolve).toHaveBeenCalledWith('fast');

    // Target Optimal while unsupported -> disabled Re-Solve.
    const fastLoadedUnsupported = createStageBarHarness({
      isSolved: false,
      isSolving: false,
      hasSolution: true,
      solverMode: 'fast',
      activeSolutionMode: 'fast',
      devMode: true,
      optimalCapabilities: UNSUPPORTED_OPTIMAL,
    });
    rerender(<StageActionBar {...fastLoadedUnsupported.props} />);

    const reSolveOptimalDisabled = screen.getByRole('button', { name: 'Re-Solve · Optimal' });
    if (!(reSolveOptimalDisabled instanceof HTMLButtonElement)) {
      throw new Error('Expected Re-Solve button to be an HTMLButtonElement.');
    }
    expect(reSolveOptimalDisabled.disabled).toBe(true);
    expect(reSolveOptimalDisabled.getAttribute('title')).toBeTruthy();
  });

  it('T11: applies xl:pr-[var(--stage-right-inset)] iff dockOpen is true and enforces min-h-12 on all buttons across all 4 states', () => {
    const states: readonly Partial<StageActionBarProps>[] = [
      { isSolved: true, isSolving: false, hasSolution: false },
      { isSolved: false, isSolving: false, hasSolution: false },
      {
        isSolved: false,
        isSolving: true,
        hasSolution: false,
        activeSolveMode: 'optimal',
        optimalSlowWarning: true,
        solveProgress: { phase: 'searching', elapsedMs: 1200 },
      },
      {
        isSolved: false,
        isSolving: false,
        hasSolution: true,
        activeSolutionMode: 'fast',
      },
    ];

    for (const stateOverride of states) {
      const openHarness = createStageBarHarness({ ...stateOverride, dockOpen: true });
      const { rerender } = render(<StageActionBar {...openHarness.props} />);

      const barOpen = screen.getByTestId('stage-action-bar');
      expect(hasClassToken(barOpen, 'xl:pr-[var(--stage-right-inset)]')).toBe(true);

      for (const btn of within(barOpen).getAllByRole('button')) {
        expect(hasClassToken(btn, 'min-h-12')).toBe(true);
      }

      rerender(<StageActionBar {...openHarness.props} dockOpen={false} />);
      const barClosed = screen.getByTestId('stage-action-bar');
      expect(hasClassToken(barClosed, 'xl:pr-[var(--stage-right-inset)]')).toBe(false);

      cleanup();
    }
  });

  it('T12: ticks ELAPSED at 100 ms with solveStartedAtMs and cleans up its interval on unmount', () => {
    vi.useFakeTimers();
    try {
      const startTime = 1000;
      vi.spyOn(performance, 'now').mockImplementation(() => Date.now());
      vi.setSystemTime(startTime);
      const clearIntervalSpy = vi.spyOn(window, 'clearInterval');

      const { rerender, unmount } = render(
        <StageTelemetryPill
          activeSolveMode="optimal"
          solveProgress={{
            phase: 'searching',
            currentDepth: 17,
            nodesExplored: 419_134_474,
            elapsedMs: 0,
            message: 'Completed depth 16 · exploring depth 17…',
          }}
          solveStartedAtMs={startTime}
          devMode
          optimalSlowWarning={false}
          optimalTableCached={false}
        />,
      );

      expect(screen.getByTestId('stage-telemetry-pill').textContent).toContain('0 ms');

      act(() => {
        vi.advanceTimersByTime(1250);
      });
      // Last 100 ms interval tick fired at 1200 ms.
      expect(screen.getByTestId('stage-telemetry-pill').textContent).toContain('1.2 s');

      act(() => {
        vi.advanceTimersByTime(100);
      });
      // Next 100 ms interval tick fired at 1300 ms.
      expect(screen.getByTestId('stage-telemetry-pill').textContent).toContain('1.3 s');

      // Direct Switch-to-Quick transition (startTime -> startTime + 2000) resets immediately.
      const secondStartTime = startTime + 2000;
      vi.setSystemTime(secondStartTime);
      rerender(
        <StageTelemetryPill
          activeSolveMode="fast"
          solveProgress={null}
          solveStartedAtMs={secondStartTime}
          devMode
          optimalSlowWarning={false}
          optimalTableCached={false}
        />,
      );
      expect(screen.getByTestId('stage-telemetry-pill').textContent).toContain('0 ms');

      act(() => {
        vi.advanceTimersByTime(300);
      });
      expect(screen.getByTestId('stage-telemetry-pill').textContent).toContain('300 ms');

      // t1 -> null -> t2 transition also resets immediately to 0 ms.
      rerender(
        <StageTelemetryPill
          activeSolveMode="fast"
          solveProgress={null}
          solveStartedAtMs={null}
          devMode
          optimalSlowWarning={false}
          optimalTableCached={false}
        />,
      );
      expect(screen.getByTestId('stage-telemetry-pill').textContent).toContain('0 ms');

      const thirdStartTime = secondStartTime + 2000;
      vi.setSystemTime(thirdStartTime);
      rerender(
        <StageTelemetryPill
          activeSolveMode="optimal"
          solveProgress={null}
          solveStartedAtMs={thirdStartTime}
          devMode
          optimalSlowWarning={false}
          optimalTableCached={false}
        />,
      );
      expect(screen.getByTestId('stage-telemetry-pill').textContent).toContain('0 ms');

      unmount();
      expect(clearIntervalSpy).toHaveBeenCalled();
    } finally {
      vi.restoreAllMocks();
      vi.useRealTimers();
    }
  });

  it('T13: shows telemetry-depth-status and cumulative nodes suffix in Dev Mode, hiding both in Plain-English Mode', () => {
    const progress: SolveProgress = {
      phase: 'searching',
      currentDepth: 18,
      nodesExplored: 419_134_474,
      elapsedMs: 8801.7,
      message: 'Completed depth 17 · exploring depth 18…',
    };

    const { rerender } = render(
      <StageTelemetryPill
        activeSolveMode="optimal"
        solveProgress={progress}
        devMode
        optimalSlowWarning={false}
        optimalTableCached={false}
      />,
    );

    const status = screen.getByTestId('telemetry-depth-status');
    expect(status.textContent).toBe('Completed depth 17 · exploring depth 18…');
    expect(screen.getByTestId('stage-telemetry-pill').textContent).toContain('419.13M+');

    rerender(
      <StageTelemetryPill
        activeSolveMode="optimal"
        solveProgress={progress}
        devMode={false}
        optimalSlowWarning={false}
        optimalTableCached={false}
      />,
    );

    expect(screen.queryByTestId('telemetry-depth-status')).toBeNull();
    expect(screen.getByTestId('stage-telemetry-pill').textContent).toContain(
      'Finding shortest solution… 8.8 s',
    );
    expect(screen.getByTestId('stage-telemetry-pill').textContent).not.toMatch(
      /Completed depth|exploring depth|419\.13M/i,
    );
  });

  it('T14: StageTelemetryPill isolates compositor without backdrop-blur and keeps depth status and + suffix mounted across transient message-less updates', () => {
    const startTime = 1000;
    const { rerender } = render(
      <StageTelemetryPill
        activeSolveMode="optimal"
        solveProgress={{
          phase: 'searching',
          currentDepth: 18,
          nodesExplored: 419_134_474,
          elapsedMs: 4200,
          message: 'Completed depth 17 · exploring depth 18…',
        }}
        solveStartedAtMs={startTime}
        devMode
        optimalSlowWarning={false}
        optimalTableCached
      />,
    );

    const pill = screen.getByTestId('stage-telemetry-pill');
    const classTokens = Array.from(pill.classList);
    expect(classTokens.some((tok) => tok.startsWith('backdrop-blur-'))).toBe(false);
    expect(pill.classList.contains('bg-surface-container')).toBe(true);
    expect(pill.classList.contains('isolate')).toBe(true);
    expect(pill.classList.contains('[contain:layout_paint]')).toBe(true);

    const initialStatusNode = screen.getByTestId('telemetry-depth-status');
    expect(initialStatusNode.classList.contains('truncate')).toBe(true);
    expect(pill.textContent).toContain('419.13M+');

    // Transient message: undefined update during the same solve must NOT unmount <p> or drop "+".
    rerender(
      <StageTelemetryPill
        activeSolveMode="optimal"
        solveProgress={{
          phase: 'searching',
          currentDepth: 18,
          nodesExplored: 425_000_000,
          elapsedMs: 4300,
        }}
        solveStartedAtMs={startTime}
        devMode
        optimalSlowWarning={false}
        optimalTableCached
      />,
    );
    expect(screen.getByTestId('telemetry-depth-status')).toBe(initialStatusNode);
    expect(initialStatusNode.textContent).toBe('Completed depth 17 · exploring depth 18…');
    expect(pill.textContent).toContain('425.00M+');

    // Plain Mode still hides telemetry-depth-status even when sticky message exists.
    rerender(
      <StageTelemetryPill
        activeSolveMode="optimal"
        solveProgress={{
          phase: 'searching',
          currentDepth: 18,
          nodesExplored: 425_000_000,
          elapsedMs: 4300,
        }}
        solveStartedAtMs={startTime}
        devMode={false}
        optimalSlowWarning={false}
        optimalTableCached
      />,
    );
    expect(screen.queryByTestId('telemetry-depth-status')).toBeNull();

    // New solve session clears sticky message cleanly.
    rerender(
      <StageTelemetryPill
        activeSolveMode="optimal"
        solveProgress={{
          phase: 'searching',
          currentDepth: 1,
          nodesExplored: 18,
          elapsedMs: 10,
        }}
        solveStartedAtMs={startTime + 5000}
        devMode
        optimalSlowWarning={false}
        optimalTableCached
      />,
    );
    expect(screen.queryByTestId('telemetry-depth-status')).toBeNull();
  });

  it('T15: StageTelemetryPill keeps ELAPSED strictly monotonic within a solve and resets on new solveStartedAtMs', () => {
    const startTime = 2000;
    const { rerender } = render(
      <StageTelemetryPill
        activeSolveMode="optimal"
        solveProgress={{
          phase: 'searching',
          currentDepth: 16,
          nodesExplored: 50_000,
          elapsedMs: 5400,
          message: 'Completed depth 15 · exploring depth 16…',
        }}
        solveStartedAtMs={startTime}
        devMode
        optimalSlowWarning={false}
        optimalTableCached={false}
      />,
    );

    expect(screen.getByTestId('stage-telemetry-pill').textContent).toContain('5.4 s');

    // Worker briefly emits a lower timestamp — ELAPSED must not step backward.
    rerender(
      <StageTelemetryPill
        activeSolveMode="optimal"
        solveProgress={{
          phase: 'searching',
          currentDepth: 17,
          nodesExplored: 120_000,
          elapsedMs: 5200,
          message: 'Completed depth 16 · exploring depth 17…',
        }}
        solveStartedAtMs={startTime}
        devMode
        optimalSlowWarning={false}
        optimalTableCached={false}
      />,
    );
    expect(screen.getByTestId('stage-telemetry-pill').textContent).toContain('5.4 s');

    // New solve session resets ELAPSED cleanly to 0 ms.
    rerender(
      <StageTelemetryPill
        activeSolveMode="optimal"
        solveProgress={null}
        solveStartedAtMs={startTime + 6000}
        devMode
        optimalSlowWarning={false}
        optimalTableCached={false}
      />,
    );
    expect(screen.getByTestId('stage-telemetry-pill').textContent).toContain('0 ms');
  });

  it('T16: StageTelemetryPill resets sticky depth message, + node suffix, and elapsed high-water mark when switching from optimal to fast mode', () => {
    const startTime = 3000;
    const { rerender } = render(
      <StageTelemetryPill
        activeSolveMode="optimal"
        solveProgress={{
          phase: 'searching',
          currentDepth: 17,
          nodesExplored: 250_000,
          elapsedMs: 6400,
          message: 'Completed depth 16 · exploring depth 17…',
        }}
        solveStartedAtMs={startTime}
        devMode
        optimalSlowWarning={false}
        optimalTableCached
      />,
    );

    const pill = screen.getByTestId('stage-telemetry-pill');
    expect(screen.getByTestId('telemetry-depth-status').textContent).toBe(
      'Completed depth 16 · exploring depth 17…',
    );
    expect(pill.textContent).toContain('250.0k+');
    expect(pill.textContent).toContain('6.4 s');

    // Switch to fast mode with the SAME solveStartedAtMs — nothing from optimal may leak.
    rerender(
      <StageTelemetryPill
        activeSolveMode="fast"
        solveProgress={{
          phase: 'searching',
          subPhase: 'phase1',
          currentDepth: 5,
          nodesExplored: 120,
          elapsedMs: 18,
        }}
        solveStartedAtMs={startTime}
        devMode
        optimalSlowWarning={false}
        optimalTableCached
      />,
    );

    expect(screen.queryByTestId('telemetry-depth-status')).toBeNull();
    expect(pill.textContent).toContain('120');
    expect(pill.textContent).not.toContain('120+');
    expect(pill.textContent).toContain('18 ms');
    expect(pill.textContent).not.toContain('6.4 s');

    // Also verify reset when solveStartedAtMs is null/omitted across mode transition.
    rerender(
      <StageTelemetryPill
        activeSolveMode="optimal"
        solveProgress={{
          phase: 'searching',
          currentDepth: 15,
          nodesExplored: 80_000,
          elapsedMs: 3100,
          message: 'Completed depth 14 · exploring depth 15…',
        }}
        devMode
        optimalSlowWarning={false}
        optimalTableCached={false}
      />,
    );
    expect(screen.getByTestId('telemetry-depth-status').textContent).toBe(
      'Completed depth 14 · exploring depth 15…',
    );
    expect(pill.textContent).toContain('80.0k+');

    rerender(
      <StageTelemetryPill
        activeSolveMode="fast"
        solveProgress={{
          phase: 'searching',
          subPhase: 'phase2',
          currentDepth: 9,
          nodesExplored: 42,
          elapsedMs: 12,
        }}
        devMode
        optimalSlowWarning={false}
        optimalTableCached={false}
      />,
    );
    expect(screen.queryByTestId('telemetry-depth-status')).toBeNull();
    expect(pill.textContent).toContain('42');
    expect(pill.textContent).not.toContain('42+');
    expect(pill.textContent).toContain('12 ms');
  });
});

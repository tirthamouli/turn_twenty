// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  PLAIN_ENGLISH_FACE_NAMES,
  plainEnglishMoveLabel,
  SOLVED_FACELETS,
  WCA_STICKER_COLORS,
} from '../src/core';
import type { ClassicPresetId, Face, Move, SolveResult, SolverMode } from '../src/core';
import type { OptimalCapabilities, WasmTier } from '../src/solvers/types';
import { ComparisonCard } from '../src/ui/ComparisonCard';
import type { ComparisonCardProps } from '../src/ui/ComparisonCard';
import { ControlDock } from '../src/ui/ControlDock';
import type { ControlDockProps } from '../src/ui/ControlDock';
import { DevDiagnosticsCard } from '../src/ui/DevDiagnosticsCard';
import type { DevDiagnosticsCardProps } from '../src/ui/DevDiagnosticsCard';
import { FACE_TO_DEV_KEY, FACE_TO_PLAIN_KEY } from '../src/ui/keyboard';
import { ManualTurningPad } from '../src/ui/ManualTurningPad';
import type { ManualTurningPadProps } from '../src/ui/ManualTurningPad';

const FACE_ORDER: readonly Face[] = ['U', 'D', 'L', 'R', 'F', 'B'];

const SCRAMBLED_FACELETS = 'DUUBULDBFRBFRRULLLBRDFFFBLURDBFDFDRFRULBLUFDURRBLBDUDL';

const FAST_RESULT: SolveResult = {
  mode: 'fast',
  moves: ['R', 'U', "R'", "U'"],
  moveCount: 19,
  solveTimeMs: 24,
  isProvablyOptimal: false,
};

const OPTIMAL_RESULT: SolveResult = {
  mode: 'optimal',
  moves: ['R', 'U', 'F2'],
  moveCount: 17,
  solveTimeMs: 5800,
  isProvablyOptimal: true,
};

const SUPPORTED_CAPABILITIES: OptimalCapabilities = {
  supported: true,
  crossOriginIsolated: true,
  sharedArrayBufferAvailable: true,
  defaultTier: 'cube48opt1',
  hardwareConcurrency: 8,
  deviceMemoryGb: 8,
};

const UNSUPPORTED_CAPABILITIES: OptimalCapabilities = {
  supported: false,
  reason: 'CROSS_ORIGIN_ISOLATION_REQUIRED',
  crossOriginIsolated: false,
  sharedArrayBufferAvailable: false,
  defaultTier: 'cube48opt1',
  hardwareConcurrency: 4,
};

const originalClipboardDescriptor = Object.getOwnPropertyDescriptor(
  navigator,
  'clipboard',
);

afterEach(() => {
  cleanup();
  vi.useRealTimers();

  if (originalClipboardDescriptor !== undefined) {
    Object.defineProperty(navigator, 'clipboard', originalClipboardDescriptor);
  } else {
    Reflect.deleteProperty(navigator, 'clipboard');
  }
});

function getButton(element: HTMLElement): HTMLButtonElement {
  if (!(element instanceof HTMLButtonElement)) {
    throw new Error('Expected element to be an HTMLButtonElement.');
  }
  return element;
}

function hexToRgb(hex: string): string {
  const clean = hex.replace('#', '');
  const r = Number.parseInt(clean.slice(0, 2), 16);
  const g = Number.parseInt(clean.slice(2, 4), 16);
  const b = Number.parseInt(clean.slice(4, 6), 16);
  return `rgb(${String(r)}, ${String(g)}, ${String(b)})`;
}

function hasExpectedColor(element: Element | null, hex: string): boolean {
  if (!(element instanceof HTMLElement)) {
    return false;
  }
  const actual = element.style.backgroundColor.trim().toLowerCase();
  return actual === hex.toLowerCase() || actual === hexToRgb(hex).toLowerCase();
}

function getAccessibleName(button: HTMLButtonElement): string {
  const ariaLabel = button.getAttribute('aria-label')?.trim();
  if (ariaLabel !== undefined && ariaLabel.length > 0) {
    return ariaLabel;
  }
  return button.textContent.trim();
}

function createPadProps(overrides?: Partial<ManualTurningPadProps>): {
  readonly props: ManualTurningPadProps;
  readonly onTurn: ReturnType<typeof vi.fn<(move: Move) => void>>;
} {
  const onTurn = vi.fn<(move: Move) => void>();
  const props: ManualTurningPadProps = {
    devMode: false,
    disabled: false,
    onTurn,
    ...overrides,
  };
  return { props, onTurn };
}

function createComparisonProps(overrides?: Partial<ComparisonCardProps>): {
  readonly props: ComparisonCardProps;
  readonly onSelectSolver: ReturnType<typeof vi.fn<(mode: SolverMode) => void>>;
} {
  const onSelectSolver = vi.fn<(mode: SolverMode) => void>();
  const props: ComparisonCardProps = {
    comparisonCache: {},
    activeSolverMode: null,
    devMode: false,
    disabled: false,
    onSelectSolver,
    ...overrides,
  };
  return { props, onSelectSolver };
}

function createDevCardProps(overrides?: Partial<DevDiagnosticsCardProps>): {
  readonly props: DevDiagnosticsCardProps;
  readonly onSelectWasmTier: ReturnType<typeof vi.fn<(tier: WasmTier) => void>>;
  readonly onLoadDemoPreset: ReturnType<typeof vi.fn<(presetId: ClassicPresetId) => void>>;
  readonly onTriggerParityError: ReturnType<typeof vi.fn<() => void>>;
} {
  const onSelectWasmTier = vi.fn<(tier: WasmTier) => void>();
  const onLoadDemoPreset = vi.fn<(presetId: ClassicPresetId) => void>();
  const onTriggerParityError = vi.fn<() => void>();
  const props: DevDiagnosticsCardProps = {
    devMode: true,
    facelets: SCRAMBLED_FACELETS,
    wasmTier: 'cube48opt1',
    optimalCapabilities: SUPPORTED_CAPABILITIES,
    optimalTableCached: false,
    disabled: false,
    onSelectWasmTier,
    onLoadDemoPreset,
    onTriggerParityError,
    ...overrides,
  };
  return { props, onSelectWasmTier, onLoadDemoPreset, onTriggerParityError };
}

function createDockProps(overrides?: Partial<ControlDockProps>): {
  readonly props: ControlDockProps;
  readonly onClose: ReturnType<typeof vi.fn<() => void>>;
  readonly onResetToSolved: ReturnType<typeof vi.fn<() => void>>;
  readonly onTurn: ReturnType<typeof vi.fn<(move: Move) => void>>;
  readonly onSelectSolver: ReturnType<typeof vi.fn<(mode: SolverMode) => void>>;
  readonly onSelectWasmTier: ReturnType<typeof vi.fn<(tier: WasmTier) => void>>;
  readonly onLoadDemoPreset: ReturnType<typeof vi.fn<(presetId: ClassicPresetId) => void>>;
  readonly onTriggerParityError: ReturnType<typeof vi.fn<() => void>>;
} {
  const onClose = vi.fn<() => void>();
  const onResetToSolved = vi.fn<() => void>();
  const onTurn = vi.fn<(move: Move) => void>();
  const onSelectSolver = vi.fn<(mode: SolverMode) => void>();
  const onSelectWasmTier = vi.fn<(tier: WasmTier) => void>();
  const onLoadDemoPreset = vi.fn<(presetId: ClassicPresetId) => void>();
  const onTriggerParityError = vi.fn<() => void>();

  const props: ControlDockProps = {
    open: true,
    devMode: false,
    isSolved: false,
    isSolving: false,
    facelets: SCRAMBLED_FACELETS,
    comparisonCache: {},
    activeSolverMode: null,
    wasmTier: 'cube48opt1',
    optimalCapabilities: SUPPORTED_CAPABILITIES,
    optimalTableCached: false,
    onClose,
    onResetToSolved,
    onTurn,
    onSelectSolver,
    onSelectWasmTier,
    onLoadDemoPreset,
    onTriggerParityError,
    ...overrides,
  };

  return {
    props,
    onClose,
    onResetToSolved,
    onTurn,
    onSelectSolver,
    onSelectWasmTier,
    onLoadDemoPreset,
    onTriggerParityError,
  };
}

function mockClipboard(writeText: (text: string) => Promise<void>): void {
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText },
  });
}

async function flushMicrotasks(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

describe('ManualTurningPad', () => {
  it('T01: renders Plain-English face buttons, WCA dots, WASD+QE keycaps, single Reverse toggle, and emits CW/prime moves', () => {
    const { props, onTurn } = createPadProps({ devMode: false });
    render(<ManualTurningPad {...props} />);

    const pad = screen.getByTestId('manual-turning-pad');
    expect(pad.tagName).toBe('SECTION');
    const headingId = pad.getAttribute('aria-labelledby');
    expect(headingId).not.toBeNull();
    expect(document.getElementById(headingId ?? '')?.textContent.trim()).toBe(
      'Manual Turning',
    );
    expect(pad.textContent).toContain('WASD + QE');

    // Plain mode has only the single Reverse toggle — no Dev Mode ' or 2 buttons.
    const reverseToggle = getButton(screen.getByTestId('modifier-reverse'));
    expect(reverseToggle.textContent).toContain('↺ Reverse');
    expect(reverseToggle.getAttribute('aria-pressed')).toBe('false');
    expect(reverseToggle.classList.contains('min-h-12')).toBe(true);
    expect(screen.queryByTestId('modifier-prime')).toBeNull();
    expect(screen.queryByTestId('modifier-double')).toBeNull();

    // All 6 faces appear in U, D, L, R, F, B order with WCA dots and WASD+QE keycaps.
    const faceButtons = FACE_ORDER.map((face) =>
      getButton(screen.getByTestId(`turn-face-${face}`)),
    );
    for (let i = 0; i < FACE_ORDER.length; i += 1) {
      const face = FACE_ORDER[i];
      const btn = faceButtons[i];
      if (face === undefined || btn === undefined) {
        throw new Error(`Missing face or button at index ${String(i)}`);
      }
      expect(btn.type).toBe('button');
      expect(btn.getAttribute('data-move')).toBe(face);
      expect(btn.getAttribute('aria-label')).toBe(plainEnglishMoveLabel(face));
      expect(btn.getAttribute('title')).toBe(plainEnglishMoveLabel(face));
      expect(btn.classList.contains('min-h-12')).toBe(true);
      expect(btn.classList.contains('border-[1.5px]')).toBe(true);
      expect(btn.classList.contains('border-outline')).toBe(true);
      expect(btn.textContent).toContain(PLAIN_ENGLISH_FACE_NAMES[face]);

      const kbd = btn.querySelector('kbd');
      expect(kbd?.textContent.trim()).toBe(FACE_TO_PLAIN_KEY[face]);

      const dot = btn.querySelector('[aria-hidden="true"]');
      expect(hasExpectedColor(dot, WCA_STICKER_COLORS[face])).toBe(true);

      if (i > 0) {
        const prevBtn = faceButtons[i - 1];
        if (prevBtn !== undefined) {
          expect(
            Boolean(
              prevBtn.compareDocumentPosition(btn) & Node.DOCUMENT_POSITION_FOLLOWING,
            ),
          ).toBe(true);
        }
      }
    }

    // Default CW turn.
    fireEvent.click(screen.getByTestId('turn-face-R'));
    expect(onTurn).toHaveBeenLastCalledWith('R');

    // Sticky ↺ Reverse toggle turns subsequent clicks into prime moves.
    fireEvent.click(reverseToggle);
    expect(reverseToggle.getAttribute('aria-pressed')).toBe('true');

    const topButton = getButton(screen.getByTestId('turn-face-U'));
    expect(topButton.getAttribute('data-move')).toBe("U'");
    expect(topButton.getAttribute('aria-label')).toBe(plainEnglishMoveLabel("U'"));
    expect(topButton.getAttribute('title')).toBe(plainEnglishMoveLabel("U'"));

    fireEvent.click(topButton);
    expect(onTurn).toHaveBeenLastCalledWith("U'");
    fireEvent.click(screen.getByTestId('turn-face-F'));
    expect(onTurn).toHaveBeenLastCalledWith("F'");

    // Toggling off restores CW moves.
    fireEvent.click(reverseToggle);
    expect(reverseToggle.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(screen.getByTestId('turn-face-L'));
    expect(onTurn).toHaveBeenLastCalledWith('L');
    expect(onTurn).toHaveBeenCalledTimes(4);
  });

  it('T02: renders Dev Mode Singmaster faces, mutually exclusive prime/double toggles, and safely drops 2 when leaving Dev Mode', () => {
    const { props, onTurn } = createPadProps({ devMode: true });
    const { rerender } = render(<ManualTurningPad {...props} />);

    const pad = screen.getByTestId('manual-turning-pad');
    expect(pad.textContent).toContain('U/D/L/R/F/B');
    expect(screen.queryByTestId('modifier-reverse')).toBeNull();

    const modifierGroup = within(pad).getByRole('group', { name: 'Turn modifiers' });
    const primeToggle = getButton(within(modifierGroup).getByTestId('modifier-prime'));
    const doubleToggle = getButton(within(modifierGroup).getByTestId('modifier-double'));

    expect(primeToggle.getAttribute('aria-label')).toBe(
      'Counter-clockwise prime modifier',
    );
    expect(doubleToggle.getAttribute('aria-label')).toBe('Double 180 degree modifier');
    expect(primeToggle.getAttribute('aria-pressed')).toBe('false');
    expect(doubleToggle.getAttribute('aria-pressed')).toBe('false');

    for (const face of FACE_ORDER) {
      const btn = getButton(screen.getByTestId(`turn-face-${face}`));
      expect(btn.querySelector('kbd')?.textContent.trim()).toBe(FACE_TO_DEV_KEY[face]);
      expect(btn.getAttribute('data-move')).toBe(face);
    }

    // CW emit.
    const rButton = getButton(screen.getByTestId('turn-face-R'));
    fireEvent.click(rButton);
    expect(onTurn).toHaveBeenLastCalledWith('R');

    // Prime modifier active.
    fireEvent.click(primeToggle);
    expect(primeToggle.getAttribute('aria-pressed')).toBe('true');
    expect(doubleToggle.getAttribute('aria-pressed')).toBe('false');
    expect(rButton.getAttribute('data-move')).toBe("R'");
    expect(rButton.textContent).toContain("R'");
    fireEvent.click(rButton);
    expect(onTurn).toHaveBeenLastCalledWith("R'");

    // Activating double clears prime (mutually exclusive).
    fireEvent.click(doubleToggle);
    expect(primeToggle.getAttribute('aria-pressed')).toBe('false');
    expect(doubleToggle.getAttribute('aria-pressed')).toBe('true');
    expect(rButton.getAttribute('data-move')).toBe('R2');
    expect(rButton.textContent).toContain('R2');
    fireEvent.click(rButton);
    expect(onTurn).toHaveBeenLastCalledWith('R2');

    // Clicking active toggle resets to CW ''.
    fireEvent.click(doubleToggle);
    expect(doubleToggle.getAttribute('aria-pressed')).toBe('false');
    expect(rButton.getAttribute('data-move')).toBe('R');

    // Re-activate '2' then switch back to Plain Mode -> '2' must be dropped safely.
    fireEvent.click(doubleToggle);
    expect(rButton.getAttribute('data-move')).toBe('R2');

    rerender(<ManualTurningPad {...props} devMode={false} />);
    const reverseToggle = getButton(screen.getByTestId('modifier-reverse'));
    expect(reverseToggle.getAttribute('aria-pressed')).toBe('false');
    expect(getButton(screen.getByTestId('turn-face-R')).getAttribute('data-move')).toBe(
      'R',
    );
    fireEvent.click(screen.getByTestId('turn-face-R'));
    expect(onTurn).toHaveBeenLastCalledWith('R');
  });

  it('T03: disables all face and modifier buttons when disabled=true and maintains min-h-12 and friendly ARIA labels', () => {
    const plain = createPadProps({ devMode: false, disabled: true });
    const { rerender } = render(<ManualTurningPad {...plain.props} />);

    const reverseBtn = getButton(screen.getByTestId('modifier-reverse'));
    expect(reverseBtn.disabled).toBe(true);
    expect(reverseBtn.classList.contains('min-h-12')).toBe(true);

    for (const face of FACE_ORDER) {
      const btn = getButton(screen.getByTestId(`turn-face-${face}`));
      expect(btn.disabled).toBe(true);
      expect(btn.classList.contains('min-h-12')).toBe(true);
      expect(btn.getAttribute('aria-label')).toBe(plainEnglishMoveLabel(face));
      expect(btn.getAttribute('title')).toBe(plainEnglishMoveLabel(face));
      fireEvent.click(btn);
    }
    expect(plain.onTurn).not.toHaveBeenCalled();

    rerender(<ManualTurningPad {...plain.props} devMode disabled />);
    const primeBtn = getButton(screen.getByTestId('modifier-prime'));
    const doubleBtn = getButton(screen.getByTestId('modifier-double'));
    expect(primeBtn.disabled).toBe(true);
    expect(doubleBtn.disabled).toBe(true);
    expect(primeBtn.classList.contains('min-h-12')).toBe(true);
    expect(doubleBtn.classList.contains('min-h-12')).toBe(true);

    fireEvent.click(primeBtn);
    fireEvent.click(doubleBtn);
    fireEvent.click(screen.getByTestId('turn-face-U'));
    expect(plain.onTurn).not.toHaveBeenCalled();
  });
});

describe('ComparisonCard', () => {
  it('T04: renders em-dash placeholders when uncached and only enables the action button for a single cached result', () => {
    const { props, onSelectSolver } = createComparisonProps({
      comparisonCache: {},
      activeSolverMode: null,
      devMode: false,
    });
    const { rerender } = render(<ComparisonCard {...props} />);

    const card = screen.getByTestId('comparison-card');
    expect(card.tagName).toBe('SECTION');
    expect(card.getAttribute('aria-labelledby')).not.toBeNull();

    const fastSlot = screen.getByTestId('comparison-slot-fast');
    const optimalSlot = screen.getByTestId('comparison-slot-optimal');

    expect(fastSlot.getAttribute('data-active')).toBe('false');
    expect(optimalSlot.getAttribute('data-active')).toBe('false');
    expect(fastSlot.textContent).toContain('—');
    expect(fastSlot.textContent).toContain('Not solved yet');
    expect(optimalSlot.textContent).toContain('—');
    expect(optimalSlot.textContent).toContain('Not solved yet');
    expect(screen.queryByTestId('comparison-select-fast')).toBeNull();
    expect(screen.queryByTestId('comparison-select-optimal')).toBeNull();
    expect(screen.queryByTestId('comparison-delta-badge')).toBeNull();

    // Single cached fast result populates only fast slot; optimal stays em-dash.
    rerender(
      <ComparisonCard
        {...props}
        comparisonCache={{ fast: FAST_RESULT }}
        activeSolverMode="fast"
      />,
    );

    expect(fastSlot.getAttribute('data-active')).toBe('true');
    expect(fastSlot.textContent).toContain('Quick');
    expect(fastSlot.textContent).toContain('19 turns · instant');
    const fastSelect = getButton(screen.getByTestId('comparison-select-fast'));
    expect(fastSelect.textContent.trim()).toBe('Watching');
    expect(fastSelect.getAttribute('aria-pressed')).toBe('true');
    expect(fastSelect.classList.contains('min-h-12')).toBe(true);

    expect(optimalSlot.getAttribute('data-active')).toBe('false');
    expect(optimalSlot.textContent).toContain('—');
    expect(optimalSlot.textContent).toContain('Not solved yet');
    expect(screen.queryByTestId('comparison-select-optimal')).toBeNull();
    expect(screen.queryByTestId('comparison-delta-badge')).toBeNull();

    fireEvent.click(fastSelect);
    expect(onSelectSolver).toHaveBeenCalledWith('fast');
  });

  it('T05: formats Plain vs Dev Mode metrics, savings delta badge, active states, switching callbacks, and disabled state', () => {
    const cache: Readonly<Partial<Record<SolverMode, SolveResult>>> = {
      fast: FAST_RESULT,
      optimal: OPTIMAL_RESULT,
    };
    const { props, onSelectSolver } = createComparisonProps({
      comparisonCache: cache,
      activeSolverMode: 'fast',
      devMode: false,
      disabled: false,
    });
    const { rerender } = render(<ComparisonCard {...props} />);

    // Plain Mode assertions.
    const fastSlot = screen.getByTestId('comparison-slot-fast');
    const optimalSlot = screen.getByTestId('comparison-slot-optimal');
    expect(fastSlot.textContent).toContain('Quick');
    expect(fastSlot.textContent).toContain('19 turns · instant');
    expect(fastSlot.querySelector('.tabular-nums')).not.toBeNull();
    expect(optimalSlot.textContent).toContain('Shortest');
    expect(optimalSlot.textContent).toContain('17 turns · 5.8 s');
    expect(optimalSlot.querySelector('.tabular-nums')).not.toBeNull();

    const deltaBadge = screen.getByTestId('comparison-delta-badge');
    expect(deltaBadge.textContent.trim()).toBe('-2 turns');

    const fastBtn = getButton(screen.getByTestId('comparison-select-fast'));
    const optimalBtn = getButton(screen.getByTestId('comparison-select-optimal'));
    expect(fastBtn.textContent.trim()).toBe('Watching');
    expect(fastBtn.getAttribute('aria-pressed')).toBe('true');
    expect(optimalBtn.textContent.trim()).toBe('Watch');
    expect(optimalBtn.getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(optimalBtn);
    expect(onSelectSolver).toHaveBeenLastCalledWith('optimal');

    // Dev Mode assertions with optimal active.
    rerender(
      <ComparisonCard
        {...props}
        activeSolverMode="optimal"
        devMode
      />,
    );

    expect(fastSlot.textContent).toContain('Fast');
    expect(fastSlot.textContent).toContain('19 moves · 24 ms');
    expect(optimalSlot.textContent).toContain('Optimal');
    expect(optimalSlot.textContent).toContain('17 moves · 5.8 s');
    expect(optimalSlot.textContent).toMatch(/≤\s*20|optimal/i);
    expect(screen.getByTestId('comparison-delta-badge').textContent.trim()).toBe('-2 HTM');

    expect(fastBtn.textContent.trim()).toBe('Load Path');
    expect(fastBtn.getAttribute('aria-pressed')).toBe('false');
    expect(optimalBtn.textContent.trim()).toBe('Loaded');
    expect(optimalBtn.getAttribute('aria-pressed')).toBe('true');
    expect(optimalSlot.getAttribute('data-active')).toBe('true');
    expect(fastSlot.getAttribute('data-active')).toBe('false');

    fireEvent.click(fastBtn);
    expect(onSelectSolver).toHaveBeenLastCalledWith('fast');

    // Disabled disables both select buttons.
    rerender(
      <ComparisonCard
        {...props}
        activeSolverMode="optimal"
        devMode
        disabled
      />,
    );
    expect(fastBtn.disabled).toBe(true);
    expect(optimalBtn.disabled).toBe(true);

    // No savings delta pill when optimal is not strictly shorter than fast.
    rerender(
      <ComparisonCard
        {...props}
        comparisonCache={{
          fast: { ...FAST_RESULT, moveCount: 17 },
          optimal: { ...OPTIMAL_RESULT, moveCount: 17 },
        }}
        activeSolverMode="optimal"
        devMode
      />,
    );
    expect(screen.queryByTestId('comparison-delta-badge')).toBeNull();
  });
});

describe('DevDiagnosticsCard', () => {
  it('T06: strictly returns null when devMode is false', () => {
    const { props } = createDevCardProps({ devMode: false });
    const { container } = render(<DevDiagnosticsCard {...props} />);
    expect(container.firstChild).toBeNull();
    expect(screen.queryByTestId('dev-diagnostics-card')).toBeNull();
  });

  it('T07: renders live 54-char URFDLB FaceletString with translate="no" and handles clipboard success, reset, and failure gracefully', async () => {
    vi.useFakeTimers();
    const writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined);
    mockClipboard(writeText);

    const { props } = createDevCardProps({ devMode: true, facelets: SCRAMBLED_FACELETS });
    render(<DevDiagnosticsCard {...props} />);

    const card = screen.getByTestId('dev-diagnostics-card');
    expect(card.tagName).toBe('SECTION');
    const headingId = card.getAttribute('aria-labelledby');
    expect(document.getElementById(headingId ?? '')?.textContent.trim()).toBe(
      'Dev Diagnostics',
    );

    const faceletCode = screen.getByTestId('dev-facelet-string');
    expect(faceletCode.tagName).toBe('CODE');
    expect(faceletCode.getAttribute('translate')).toBe('no');
    expect(faceletCode.textContent).toBe(SCRAMBLED_FACELETS);
    expect(faceletCode.textContent).toHaveLength(54);

    // Successful clipboard copy shows 'Copied' then resets after 2000ms.
    const copyBtn = getButton(screen.getByTestId('copy-facelets-button'));
    expect(copyBtn.classList.contains('min-h-12')).toBe(true);
    expect(copyBtn.textContent).toContain('Copy');

    fireEvent.click(copyBtn);
    await flushMicrotasks();
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText).toHaveBeenCalledWith(SCRAMBLED_FACELETS);
    expect(copyBtn.textContent).toContain('Copied');

    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(copyBtn.textContent).not.toContain('Copied');
    expect(copyBtn.textContent).toContain('Copy');

    // Clipboard rejection shows 'Copy failed' without throwing.
    writeText.mockRejectedValueOnce(new Error('Permission denied'));
    fireEvent.click(copyBtn);
    await flushMicrotasks();
    expect(copyBtn.textContent).toContain('Copy failed');

    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(copyBtn.textContent).not.toContain('Copy failed');

    // Missing clipboard API shows 'Copy failed' without throwing.
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: undefined,
    });
    expect(() => {
      fireEvent.click(copyBtn);
    }).not.toThrow();
    await flushMicrotasks();
    expect(copyBtn.textContent).toContain('Copy failed');
  });

  it('T08: renders strictly opt1 (30 MB) and opt3 (243 MB), cache badge, unsupported reason, and demo/parity tester callbacks', () => {
    const { props, onSelectWasmTier, onLoadDemoPreset, onTriggerParityError } =
      createDevCardProps({
        devMode: true,
        wasmTier: 'cube48opt1',
        optimalCapabilities: SUPPORTED_CAPABILITIES,
        optimalTableCached: false,
      });
    const { rerender } = render(<DevDiagnosticsCard {...props} />);

    const card = screen.getByTestId('dev-diagnostics-card');
    expect(card.textContent).not.toMatch(/opt2/i);

    const tierGroup = screen.getByTestId('wasm-tier-selector');
    expect(tierGroup.getAttribute('role')).toBe('group');
    expect(tierGroup.getAttribute('aria-label')).toBe('Optimal WASM table tier');

    const opt1Btn = getButton(screen.getByTestId('wasm-tier-cube48opt1'));
    const opt3Btn = getButton(screen.getByTestId('wasm-tier-cube48opt3'));
    expect(opt1Btn.textContent).toContain('30 MB');
    expect(opt3Btn.textContent).toContain('243 MB');
    expect(opt1Btn.getAttribute('aria-pressed')).toBe('true');
    expect(opt3Btn.getAttribute('aria-pressed')).toBe('false');
    expect(opt1Btn.classList.contains('min-h-12')).toBe(true);
    expect(opt3Btn.classList.contains('min-h-12')).toBe(true);
    expect(opt1Btn.disabled).toBe(false);
    expect(opt3Btn.disabled).toBe(false);

    fireEvent.click(opt3Btn);
    expect(onSelectWasmTier).toHaveBeenCalledWith('cube48opt3');

    // Uncached badge shown when optimalTableCached=false.
    expect(screen.getByTestId('dev-idb-uncached-badge').textContent.trim()).toBe(
      'Not Cached',
    );
    expect(screen.queryByTestId('dev-idb-cached-badge')).toBeNull();
    expect(screen.queryByTestId('dev-optimal-unsupported-note')).toBeNull();

    // Cached badge shown when optimalTableCached=true.
    rerender(
      <DevDiagnosticsCard
        {...props}
        wasmTier="cube48opt3"
        optimalTableCached
      />,
    );
    expect(opt1Btn.getAttribute('aria-pressed')).toBe('false');
    expect(opt3Btn.getAttribute('aria-pressed')).toBe('true');
    const cachedBadge = screen.getByTestId('dev-idb-cached-badge');
    expect(cachedBadge.textContent.trim()).toBe('IndexedDB Cached');
    expect(screen.queryByTestId('dev-idb-uncached-badge')).toBeNull();

    // Unsupported environment disables tier buttons and shows reason.
    rerender(
      <DevDiagnosticsCard
        {...props}
        optimalCapabilities={UNSUPPORTED_CAPABILITIES}
      />,
    );
    expect(opt1Btn.disabled).toBe(true);
    expect(opt3Btn.disabled).toBe(true);
    expect(screen.getByTestId('dev-optimal-unsupported-note').textContent).toContain(
      'CROSS_ORIGIN_ISOLATION_REQUIRED',
    );

    // Pattern presets group.
    const presetGroup = within(card).getByRole('group', {
      name: 'Pattern presets',
    });
    const superflipBtn = getButton(within(presetGroup).getByTestId('dev-demo-superflip'));
    const checkerboardBtn = getButton(
      within(presetGroup).getByTestId('dev-demo-checkerboard'),
    );

    expect(superflipBtn.classList.contains('min-h-12')).toBe(true);
    expect(checkerboardBtn.classList.contains('min-h-12')).toBe(true);

    fireEvent.click(superflipBtn);
    expect(onLoadDemoPreset).toHaveBeenCalledWith('superflip');
    fireEvent.click(checkerboardBtn);
    expect(onLoadDemoPreset).toHaveBeenCalledWith('checkerboard');

    // Collapsed-by-default Validator QA <details> disclosure.
    const validatorDetails = within(card).getByTestId('dev-validator-qa');
    expect(validatorDetails.tagName).toBe('DETAILS');
    expect(validatorDetails.hasAttribute('open')).toBe(false);

    const summary = validatorDetails.querySelector('summary');
    expect(summary).not.toBeNull();
    expect(summary?.textContent).toContain('Validator QA');
    expect(summary?.classList.contains('min-h-12')).toBe(true);
    if (summary !== null) {
      fireEvent.click(summary);
    }
    expect(validatorDetails.hasAttribute('open')).toBe(true);
    expect(validatorDetails.textContent).toContain(
      'Your current cube is not modified.',
    );

    const parityBtn = getButton(
      within(validatorDetails).getByTestId('dev-test-parity-error'),
    );
    expect(parityBtn.textContent).toContain('Simulate Corner Twist');
    expect(parityBtn.classList.contains('min-h-12')).toBe(true);
    expect(parityBtn.classList.contains('bg-error-container')).toBe(false);
    expect(parityBtn.classList.contains('bg-surface-container')).toBe(true);

    fireEvent.click(parityBtn);
    expect(onTriggerParityError).toHaveBeenCalledTimes(1);

    // Omitting optional tester callbacks disables their buttons cleanly.
    rerender(
      <DevDiagnosticsCard
        {...props}
        onLoadDemoPreset={undefined}
        onTriggerParityError={undefined}
      />,
    );
    expect(superflipBtn.disabled).toBe(true);
    expect(checkerboardBtn.disabled).toBe(true);
    expect(parityBtn.disabled).toBe(true);
  });
});

describe('ControlDock', () => {
  it('T09: collapses to null when closed, renders responsive aside/backdrop, wires Reset to Solved, and composes child cards', () => {
    const { props, onClose, onResetToSolved } = createDockProps({
      open: false,
      devMode: true,
      isSolved: false,
      isSolving: false,
    });
    const { container, rerender } = render(<ControlDock {...props} />);
    expect(container.firstChild).toBeNull();
    expect(screen.queryByTestId('control-dock')).toBeNull();
    expect(screen.queryByTestId('control-dock-backdrop')).toBeNull();

    // Open in Dev Mode.
    rerender(<ControlDock {...props} open devMode isSolved={false} isSolving={false} />);

    const backdrop = screen.getByTestId('control-dock-backdrop');
    expect(backdrop.getAttribute('aria-hidden')).toBe('true');
    expect(backdrop.classList.contains('xl:hidden')).toBe(true);
    fireEvent.click(backdrop);
    expect(onClose).toHaveBeenCalledTimes(1);

    const dock = screen.getByTestId('control-dock');
    expect(dock.tagName).toBe('ASIDE');
    expect(dock.getAttribute('data-open')).toBe('true');
    expect(dock.getAttribute('aria-label')).toBe('Control Studio');

    const dockClasses = dock.className;
    expect(dockClasses).toContain('max-h-[76dvh]');
    expect(dockClasses).toContain('env(safe-area-inset-bottom)');
    expect(dockClasses).toContain('md:w-[344px]');
    expect(dockClasses).toContain('xl:w-[344px]');
    expect(dockClasses).toContain('rounded-t-[var(--radius-dock)]');
    expect(dockClasses).toContain('md:rounded-[var(--radius-dock)]');
    expect(dockClasses).toContain('xl:rounded-[var(--radius-dock)]');

    const body = screen.getByTestId('control-dock-body');
    expect(body.classList.contains('overscroll-contain')).toBe(true);
    expect(body.classList.contains('overflow-y-auto')).toBe(true);

    const collapseBtn = getButton(screen.getByTestId('collapse-dock-button'));
    expect(collapseBtn.getAttribute('aria-label')).toBe('Collapse Control Studio');
    expect(collapseBtn.getAttribute('aria-expanded')).toBe('true');
    expect(collapseBtn.classList.contains('min-h-12')).toBe(true);
    expect(collapseBtn.classList.contains('min-w-12')).toBe(true);
    fireEvent.click(collapseBtn);
    expect(onClose).toHaveBeenCalledTimes(2);

    const resetBtn = getButton(screen.getByTestId('reset-to-solved-button'));
    expect(resetBtn.textContent).toContain('Reset to Solved');
    expect(resetBtn.classList.contains('min-h-12')).toBe(true);
    expect(resetBtn.classList.contains('w-full')).toBe(true);
    expect(resetBtn.disabled).toBe(false);
    expect(resetBtn.classList.contains('bg-secondary-container')).toBe(true);
    fireEvent.click(resetBtn);
    expect(onResetToSolved).toHaveBeenCalledTimes(1);

    // Child composition and ordering: Reset above ManualTurningPad, ComparisonCard, DevDiagnosticsCard.
    const pad = screen.getByTestId('manual-turning-pad');
    const comparison = screen.getByTestId('comparison-card');
    const devCard = screen.getByTestId('dev-diagnostics-card');
    expect(
      Boolean(resetBtn.compareDocumentPosition(pad) & Node.DOCUMENT_POSITION_FOLLOWING),
    ).toBe(true);
    expect(
      Boolean(pad.compareDocumentPosition(comparison) & Node.DOCUMENT_POSITION_FOLLOWING),
    ).toBe(true);
    expect(
      Boolean(
        comparison.compareDocumentPosition(devCard) & Node.DOCUMENT_POSITION_FOLLOWING,
      ),
    ).toBe(true);

    // Solved state uses secondary surface style; solving disables reset button.
    rerender(
      <ControlDock
        {...props}
        open
        devMode={false}
        isSolved
        isSolving
        facelets={SOLVED_FACELETS}
      />,
    );
    expect(resetBtn.classList.contains('bg-surface-container-high')).toBe(true);
    expect(resetBtn.disabled).toBe(true);
    expect(screen.queryByTestId('dev-diagnostics-card')).toBeNull();
  });

  it('T10: enforces >= 48px (min-h-12) touch targets, type="button", accessible names, and zero WebGL Canvas in jsdom', () => {
    const cache: Readonly<Partial<Record<SolverMode, SolveResult>>> = {
      fast: FAST_RESULT,
      optimal: OPTIMAL_RESULT,
    };

    const { props } = createDockProps({
      open: true,
      devMode: false,
      comparisonCache: cache,
      activeSolverMode: 'fast',
      optimalTableCached: true,
    });
    const { rerender } = render(<ControlDock {...props} />);

    const assertAudit = (): void => {
      expect(document.querySelector('canvas')).toBeNull();
      const dock = screen.getByTestId('control-dock');
      const buttons = Array.from(dock.querySelectorAll('button'));
      expect(buttons.length).toBeGreaterThan(0);
      for (const btn of buttons) {
        expect(btn.type).toBe('button');
        expect(btn.classList.contains('min-h-12')).toBe(true);
        expect(getAccessibleName(btn).length).toBeGreaterThan(0);
      }

      const sections = Array.from(
        screen.getByTestId('control-dock-body').querySelectorAll('section'),
      );
      expect(sections.length).toBeGreaterThan(0);
      for (const section of sections) {
        const labelledBy = section.getAttribute('aria-labelledby');
        expect(labelledBy).not.toBeNull();
        const heading = document.getElementById(labelledBy ?? '');
        expect(heading).not.toBeNull();
        expect((heading?.textContent ?? '').trim().length).toBeGreaterThan(0);
      }
    };

    // Plain Mode audit.
    assertAudit();

    // Dev Mode audit (includes WASM tiers, copy facelets, demo & parity tester buttons).
    rerender(<ControlDock {...props} devMode />);
    assertAudit();
  });
});

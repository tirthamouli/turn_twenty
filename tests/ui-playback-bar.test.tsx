// @vitest-environment jsdom
import { useSyncExternalStore } from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  applyMoves,
  createSolvedCube,
  parseMoves,
  plainEnglishMoveLabel,
  toFacelets,
} from '../src/core';
import type { Move, SolveResult } from '../src/core';
import {
  createPlaybackController,
  MAX_FINITE_SPEED_MULTIPLIER,
  MIN_SPEED_MULTIPLIER,
  SPEED_PRESETS,
} from '../src/playback';
import type { PlaybackStatus } from '../src/playback';
import {
  MOVE_STRIP_DRAG_THRESHOLD_PX,
  MOVE_STRIP_NUDGE_PX,
  MovePillStrip,
} from '../src/ui/MovePillStrip';
import type { MovePillStripProps } from '../src/ui/MovePillStrip';
import { SimulationToolbar } from '../src/ui/SimulationToolbar';
import type { SimulationToolbarProps } from '../src/ui/SimulationToolbar';
import { SPEED_SLIDER_STEP, SpeedController } from '../src/ui/SpeedController';
import type { SpeedControllerProps } from '../src/ui/SpeedController';

const SAMPLE_MOVES: readonly Move[] = parseMoves("R U R' U' F2 D L2 B' U2 R2");
const SHORT_MOVES: readonly Move[] = parseMoves("R U F' L2");

interface ScrollMetricsHandle {
  getScrollLeft: () => number;
  setScrollLeft: (value: number) => void;
  setDimensions: (clientWidth: number, scrollWidth: number) => void;
}

function attachScrollMetrics(
  element: HTMLElement,
  initial: {
    readonly scrollLeft: number;
    readonly clientWidth: number;
    readonly scrollWidth: number;
  },
): ScrollMetricsHandle {
  let scrollLeft = initial.scrollLeft;
  let clientWidth = initial.clientWidth;
  let scrollWidth = initial.scrollWidth;

  Object.defineProperty(element, 'scrollLeft', {
    configurable: true,
    get: (): number => scrollLeft,
    set: (value: number): void => {
      scrollLeft = value;
    },
  });
  Object.defineProperty(element, 'clientWidth', {
    configurable: true,
    get: (): number => clientWidth,
  });
  Object.defineProperty(element, 'scrollWidth', {
    configurable: true,
    get: (): number => scrollWidth,
  });

  return {
    getScrollLeft: (): number => scrollLeft,
    setScrollLeft: (value: number): void => {
      scrollLeft = value;
    },
    setDimensions: (nextClientWidth: number, nextScrollWidth: number): void => {
      clientWidth = nextClientWidth;
      scrollWidth = nextScrollWidth;
    },
  };
}

function dispatchPointerEvent(
  target: Element,
  type: 'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel',
  init: {
    readonly clientX: number;
    readonly button?: number;
    readonly pointerId?: number;
  },
): void {
  const PointerCtor = globalThis.PointerEvent;
  const event =
    typeof PointerCtor === 'function'
      ? new PointerCtor(type, {
          bubbles: true,
          cancelable: true,
          clientX: init.clientX,
          button: init.button ?? 0,
          pointerId: init.pointerId ?? 1,
        })
      : (() => {
          const fallback = new MouseEvent(type, {
            bubbles: true,
            cancelable: true,
            clientX: init.clientX,
            button: init.button ?? 0,
          });
          Object.defineProperty(fallback, 'pointerId', {
            configurable: true,
            value: init.pointerId ?? 1,
          });
          return fallback;
        })();

  act(() => {
    target.dispatchEvent(event);
  });
}

function getButton(element: HTMLElement): HTMLButtonElement {
  if (!(element instanceof HTMLButtonElement)) {
    throw new Error('Expected element to be an HTMLButtonElement.');
  }
  return element;
}

function getInput(element: HTMLElement): HTMLInputElement {
  if (!(element instanceof HTMLInputElement)) {
    throw new Error('Expected element to be an HTMLInputElement.');
  }
  return element;
}

function getMoveStrip(): HTMLOListElement {
  const el = document.getElementById('move-strip');
  if (!(el instanceof HTMLOListElement)) {
    throw new Error('Expected #move-strip to be an HTMLOListElement.');
  }
  return el;
}

function getMoveButtons(): HTMLButtonElement[] {
  const strip = getMoveStrip();
  return within(strip)
    .getAllByRole('button')
    .map((btn) => getButton(btn));
}

function createMoveStripProps(
  overrides?: Partial<MovePillStripProps>,
): {
  readonly props: MovePillStripProps;
  readonly onScrubTo: ReturnType<typeof vi.fn<(index: number) => void>>;
} {
  const onScrubTo = vi.fn<(index: number) => void>();
  const props: MovePillStripProps = {
    moves: SAMPLE_MOVES,
    cursorIndex: 0,
    disabled: false,
    reducedMotion: false,
    onScrubTo,
    ...overrides,
  };
  return { props, onScrubTo };
}

function createSpeedProps(
  overrides?: Partial<SpeedControllerProps>,
): {
  readonly props: SpeedControllerProps;
  readonly onSpeedChange: ReturnType<typeof vi.fn<(multiplier: number) => void>>;
} {
  const onSpeedChange = vi.fn<(multiplier: number) => void>();
  const props: SpeedControllerProps = {
    speedMultiplier: 1,
    disabled: false,
    onSpeedChange,
    ...overrides,
  };
  return { props, onSpeedChange };
}

interface ToolbarHarness {
  readonly props: SimulationToolbarProps;
  readonly onResetToScramble: ReturnType<typeof vi.fn<() => void>>;
  readonly onStepBackward: ReturnType<typeof vi.fn<() => void>>;
  readonly onTogglePlayback: ReturnType<typeof vi.fn<() => void>>;
  readonly onStepForward: ReturnType<typeof vi.fn<() => void>>;
  readonly onSpeedChange: ReturnType<typeof vi.fn<(multiplier: number) => void>>;
  readonly onScrubTo: ReturnType<typeof vi.fn<(index: number) => void>>;
}

function createToolbarHarness(
  overrides?: Partial<SimulationToolbarProps>,
): ToolbarHarness {
  const onResetToScramble = vi.fn<() => void>();
  const onStepBackward = vi.fn<() => void>();
  const onTogglePlayback = vi.fn<() => void>();
  const onStepForward = vi.fn<() => void>();
  const onSpeedChange = vi.fn<(multiplier: number) => void>();
  const onScrubTo = vi.fn<(index: number) => void>();

  const props: SimulationToolbarProps = {
    moves: SHORT_MOVES,
    cursorIndex: 0,
    status: 'idle',
    speedMultiplier: 1,
    isSolving: false,
    dockOpen: true,
    reducedMotion: false,
    onResetToScramble,
    onStepBackward,
    onTogglePlayback,
    onStepForward,
    onSpeedChange,
    onScrubTo,
    ...overrides,
  };

  return {
    props,
    onResetToScramble,
    onStepBackward,
    onTogglePlayback,
    onStepForward,
    onSpeedChange,
    onScrubTo,
  };
}

function makeMockMatchMedia(reducedMatches: boolean) {
  return vi.fn((query: string) => ({
    matches: query === '(prefers-reduced-motion: reduce)' ? reducedMatches : false,
    media: query,
    onchange: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(() => false),
  }));
}

const originalScrollIntoViewDescriptor = Object.getOwnPropertyDescriptor(
  Element.prototype,
  'scrollIntoView',
);
const originalScrollByDescriptor = Object.getOwnPropertyDescriptor(
  Element.prototype,
  'scrollBy',
);
const originalMatchMediaDescriptor = Object.getOwnPropertyDescriptor(
  window,
  'matchMedia',
);

afterEach(() => {
  cleanup();
  vi.useRealTimers();

  if (originalScrollIntoViewDescriptor !== undefined) {
    Object.defineProperty(
      Element.prototype,
      'scrollIntoView',
      originalScrollIntoViewDescriptor,
    );
  } else {
    Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
  }

  if (originalScrollByDescriptor !== undefined) {
    Object.defineProperty(Element.prototype, 'scrollBy', originalScrollByDescriptor);
  } else {
    Reflect.deleteProperty(Element.prototype, 'scrollBy');
  }

  if (originalMatchMediaDescriptor !== undefined) {
    Object.defineProperty(window, 'matchMedia', originalMatchMediaDescriptor);
  } else {
    Reflect.deleteProperty(window, 'matchMedia');
  }
});

describe('MovePillStrip', () => {
  it('T1: renders semantic <ol id="move-strip"> with .hit-target-48 pills, plain-English labels, active aria-current="step", and external N / M counter', () => {
    const { props, onScrubTo } = createMoveStripProps({
      moves: SAMPLE_MOVES,
      cursorIndex: 5,
    });
    render(<MovePillStrip {...props} />);

    const viewport = screen.getByTestId('move-strip-viewport');
    expect(viewport.classList.contains('move-strip-viewport')).toBe(true);

    const strip = getMoveStrip();
    expect(viewport.contains(strip)).toBe(true);
    expect(strip.classList.contains('move-strip')).toBe(true);
    expect(strip.getAttribute('aria-label')).toBe('Solution moves');

    const items = within(strip).getAllByRole('listitem');
    expect(items).toHaveLength(SAMPLE_MOVES.length);

    const buttons = getMoveButtons();
    expect(buttons).toHaveLength(SAMPLE_MOVES.length);

    const f2Move = SAMPLE_MOVES[4];
    expect(f2Move).toBe('F2');
    expect(plainEnglishMoveLabel('F2')).toBe('Front 180° (F2)');

    for (let i = 0; i < SAMPLE_MOVES.length; i += 1) {
      const move = SAMPLE_MOVES[i];
      const button = buttons[i];
      if (move === undefined || button === undefined) {
        throw new Error(`Missing move or button at index ${String(i)}`);
      }
      const plainLabel = plainEnglishMoveLabel(move);
      expect(button.type).toBe('button');
      expect(button.classList.contains('hit-target-48')).toBe(true);
      expect(button.getAttribute('title')).toBe(plainLabel);
      expect(button.getAttribute('aria-label')).toBe(
        `Step ${String(i + 1)} of ${String(SAMPLE_MOVES.length)}: ${plainLabel}`,
      );
      expect(
        button.getAttribute('translate') === 'no' ||
          button.querySelector('[translate="no"]') !== null,
      ).toBe(true);
      expect(button.textContent.trim()).toBe(move);

      if (i < 4) {
        expect(button.getAttribute('aria-current')).toBeNull();
        expect(button.getAttribute('data-move-state')).toBe('completed');
        expect(button.classList.contains('rounded-[var(--radius-pill-step)]')).toBe(true);
      } else if (i === 4) {
        expect(button.getAttribute('aria-current')).toBe('step');
        expect(button.getAttribute('data-move-state')).toBe('active');
        expect(button.classList.contains('rounded-full')).toBe(true);
      } else {
        expect(button.getAttribute('aria-current')).toBeNull();
        expect(button.getAttribute('data-move-state')).toBe('upcoming');
        expect(button.classList.contains('rounded-[var(--radius-pill-step)]')).toBe(true);
      }
    }

    const activePill = buttons[4];
    expect(activePill?.getAttribute('title')).toBe('Front 180° (F2)');
    if (activePill !== undefined) {
      expect(activePill.classList.contains('bg-primary')).toBe(true);
      expect(activePill.classList.contains('text-on-primary')).toBe(true);
    }

    const counter = screen.getByTestId('move-step-counter');
    expect(counter.getAttribute('aria-live')).toBe('polite');
    expect(counter.classList.contains('tabular-nums')).toBe(true);
    expect(counter.textContent.trim()).toBe(`5 / ${String(SAMPLE_MOVES.length)}`);
    expect(viewport.contains(counter)).toBe(false);

    const thirdPill = buttons[2];
    if (thirdPill === undefined) {
      throw new Error('Expected pill at index 2.');
    }
    fireEvent.click(thirdPill);
    expect(onScrubTo).toHaveBeenCalledTimes(1);
    expect(onScrubTo).toHaveBeenCalledWith(3);
  });

  it('T2: updates data-fade-left / data-fade-right from scroll geometry, disables 48px chevrons at edges, and nudges ±220px', () => {
    expect(MOVE_STRIP_NUDGE_PX).toBe(220);

    const { props } = createMoveStripProps({ reducedMotion: false });
    const { rerender } = render(<MovePillStrip {...props} />);

    const viewport = screen.getByTestId('move-strip-viewport');
    const strip = getMoveStrip();
    const leftBtn = getButton(screen.getByTestId('move-strip-scroll-left'));
    const rightBtn = getButton(screen.getByTestId('move-strip-scroll-right'));

    expect(leftBtn.classList.contains('min-h-12')).toBe(true);
    expect(leftBtn.classList.contains('min-w-12')).toBe(true);
    expect(rightBtn.classList.contains('min-h-12')).toBe(true);
    expect(rightBtn.classList.contains('min-w-12')).toBe(true);
    expect(leftBtn.getAttribute('aria-label')).toBe('Scroll moves left');
    expect(rightBtn.getAttribute('aria-label')).toBe('Scroll moves right');

    // Non-overflowing: both fades false, both buttons disabled.
    const metrics = attachScrollMetrics(strip, {
      scrollLeft: 0,
      clientWidth: 400,
      scrollWidth: 300,
    });
    fireEvent.scroll(strip);
    expect(viewport.getAttribute('data-fade-left')).toBe('false');
    expect(viewport.getAttribute('data-fade-right')).toBe('false');
    expect(leftBtn.disabled).toBe(true);
    expect(rightBtn.disabled).toBe(true);

    // Overflowing at start edge: only right fade true.
    metrics.setDimensions(400, 1000);
    metrics.setScrollLeft(0);
    fireEvent.scroll(strip);
    expect(viewport.getAttribute('data-fade-left')).toBe('false');
    expect(viewport.getAttribute('data-fade-right')).toBe('true');
    expect(leftBtn.disabled).toBe(true);
    expect(rightBtn.disabled).toBe(false);

    // Middle position: both fades true, both enabled.
    metrics.setScrollLeft(240);
    fireEvent.scroll(strip);
    expect(viewport.getAttribute('data-fade-left')).toBe('true');
    expect(viewport.getAttribute('data-fade-right')).toBe('true');
    expect(leftBtn.disabled).toBe(false);
    expect(rightBtn.disabled).toBe(false);

    // Right edge (maxScroll = 600): only left fade true.
    metrics.setScrollLeft(600);
    fireEvent.scroll(strip);
    expect(viewport.getAttribute('data-fade-left')).toBe('true');
    expect(viewport.getAttribute('data-fade-right')).toBe('false');
    expect(leftBtn.disabled).toBe(false);
    expect(rightBtn.disabled).toBe(true);

    // Test tolerance boundary (1px epsilon).
    metrics.setScrollLeft(1);
    fireEvent.scroll(strip);
    expect(viewport.getAttribute('data-fade-left')).toBe('false');
    metrics.setScrollLeft(599);
    fireEvent.scroll(strip);
    expect(viewport.getAttribute('data-fade-right')).toBe('false');

    // Mocked scrollBy path (±220px, smooth vs auto).
    const scrollByMock = vi.fn<(options: ScrollToOptions) => void>();
    Object.defineProperty(strip, 'scrollBy', {
      configurable: true,
      value: scrollByMock,
    });
    metrics.setScrollLeft(250);
    fireEvent.scroll(strip);

    fireEvent.click(rightBtn);
    expect(scrollByMock).toHaveBeenLastCalledWith({ left: 220, behavior: 'smooth' });
    fireEvent.click(leftBtn);
    expect(scrollByMock).toHaveBeenLastCalledWith({ left: -220, behavior: 'smooth' });

    rerender(<MovePillStrip {...props} reducedMotion />);
    fireEvent.click(rightBtn);
    expect(scrollByMock).toHaveBeenLastCalledWith({ left: 220, behavior: 'auto' });

    // Fallback path when scrollBy is undefined: mutates scrollLeft and clamps to [0, maxScroll].
    Object.defineProperty(strip, 'scrollBy', {
      configurable: true,
      value: undefined,
    });
    metrics.setScrollLeft(0);
    fireEvent.scroll(strip);
    fireEvent.click(rightBtn);
    expect(metrics.getScrollLeft()).toBe(220);
    expect(viewport.getAttribute('data-fade-left')).toBe('true');
    expect(viewport.getAttribute('data-fade-right')).toBe('true');

    fireEvent.click(rightBtn);
    expect(metrics.getScrollLeft()).toBe(440);
    fireEvent.click(rightBtn);
    expect(metrics.getScrollLeft()).toBe(600);
    expect(rightBtn.disabled).toBe(true);
    expect(viewport.getAttribute('data-fade-right')).toBe('false');

    fireEvent.click(leftBtn);
    expect(metrics.getScrollLeft()).toBe(380);
    expect(leftBtn.disabled).toBe(false);
    expect(rightBtn.disabled).toBe(false);
  });

  it('T3: converts vertical wheel deltaY to horizontal scrollLeft with preventDefault only when overflowing', () => {
    const { props } = createMoveStripProps();
    render(<MovePillStrip {...props} />);

    const strip = getMoveStrip();
    const viewport = screen.getByTestId('move-strip-viewport');

    // Content fits: wheel is a no-op and not prevented.
    const metrics = attachScrollMetrics(strip, {
      scrollLeft: 0,
      clientWidth: 500,
      scrollWidth: 320,
    });
    const noOverflowEvent = new WheelEvent('wheel', {
      deltaY: 120,
      deltaX: 0,
      bubbles: true,
      cancelable: true,
    });
    act(() => {
      strip.dispatchEvent(noOverflowEvent);
    });
    expect(noOverflowEvent.defaultPrevented).toBe(false);
    expect(metrics.getScrollLeft()).toBe(0);

    // Content overflows: vertical deltaY scrolls horizontally and calls preventDefault.
    metrics.setDimensions(400, 1000);
    metrics.setScrollLeft(100);
    fireEvent.scroll(strip);

    const overflowEvent = new WheelEvent('wheel', {
      deltaY: 150,
      deltaX: 0,
      bubbles: true,
      cancelable: true,
    });
    act(() => {
      strip.dispatchEvent(overflowEvent);
    });
    expect(overflowEvent.defaultPrevented).toBe(true);
    expect(metrics.getScrollLeft()).toBe(250);
    expect(viewport.getAttribute('data-fade-left')).toBe('true');

    // Primarily horizontal wheel gesture is left alone.
    const horizontalEvent = new WheelEvent('wheel', {
      deltaX: 90,
      deltaY: 10,
      bubbles: true,
      cancelable: true,
    });
    act(() => {
      strip.dispatchEvent(horizontalEvent);
    });
    expect(horizontalEvent.defaultPrevented).toBe(false);
    expect(metrics.getScrollLeft()).toBe(250);
  });

  it('T4: pointer drag updates scrollLeft and suppresses pill scrub click at >= 6px while keeping < 6px clicks working', () => {
    expect(MOVE_STRIP_DRAG_THRESHOLD_PX).toBe(6);

    vi.useFakeTimers();
    const { props, onScrubTo } = createMoveStripProps({ cursorIndex: 1 });
    render(<MovePillStrip {...props} />);

    const strip = getMoveStrip();
    const metrics = attachScrollMetrics(strip, {
      scrollLeft: 100,
      clientWidth: 360,
      scrollWidth: 1000,
    });
    fireEvent.scroll(strip);

    const buttons = getMoveButtons();
    const targetPill = buttons[2];
    if (targetPill === undefined) {
      throw new Error('Expected pill at index 2.');
    }

    // Drag beyond threshold (40px): updates scrollLeft and suppresses click scrub.
    dispatchPointerEvent(targetPill, 'pointerdown', { clientX: 200, pointerId: 1 });
    dispatchPointerEvent(strip, 'pointermove', { clientX: 160, pointerId: 1 });
    expect(metrics.getScrollLeft()).toBe(140);
    dispatchPointerEvent(strip, 'pointerup', { clientX: 160, pointerId: 1 });
    fireEvent.click(targetPill);
    expect(onScrubTo).not.toHaveBeenCalled();

    // Flush 0ms suppression cleanup so later clean clicks work.
    act(() => {
      vi.runAllTimers();
    });

    // Exact 6px threshold also suppresses scrub click.
    dispatchPointerEvent(targetPill, 'pointerdown', { clientX: 200, pointerId: 2 });
    dispatchPointerEvent(strip, 'pointermove', { clientX: 194, pointerId: 2 });
    expect(metrics.getScrollLeft()).toBe(146);
    dispatchPointerEvent(strip, 'pointerup', { clientX: 194, pointerId: 2 });
    fireEvent.click(targetPill);
    expect(onScrubTo).not.toHaveBeenCalled();

    act(() => {
      vi.runAllTimers();
    });

    // Pointer jitter below 6px (5px) does NOT drag-scroll and still triggers onScrubTo.
    dispatchPointerEvent(targetPill, 'pointerdown', { clientX: 200, pointerId: 3 });
    dispatchPointerEvent(strip, 'pointermove', { clientX: 195, pointerId: 3 });
    expect(metrics.getScrollLeft()).toBe(146);
    dispatchPointerEvent(strip, 'pointerup', { clientX: 195, pointerId: 3 });
    fireEvent.click(targetPill);
    expect(onScrubTo).toHaveBeenCalledTimes(1);
    expect(onScrubTo).toHaveBeenCalledWith(3);
  });

  it('T5: auto-centers active pill via guarded scrollIntoView, honors reducedMotion/matchMedia, and never throws when absent', () => {
    const scrollIntoViewMock = vi.fn<(arg?: boolean | ScrollIntoViewOptions) => void>();
    Object.defineProperty(Element.prototype, 'scrollIntoView', {
      configurable: true,
      writable: true,
      value: scrollIntoViewMock,
    });
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: makeMockMatchMedia(false),
    });

    const { props } = createMoveStripProps({ cursorIndex: 0, reducedMotion: false });
    const { rerender } = render(<MovePillStrip {...props} />);
    expect(scrollIntoViewMock).not.toHaveBeenCalled();

    // Advancing cursorIndex calls smooth center scrollIntoView on the active pill.
    rerender(<MovePillStrip {...props} cursorIndex={4} reducedMotion={false} />);
    expect(scrollIntoViewMock).toHaveBeenCalledTimes(1);
    expect(scrollIntoViewMock).toHaveBeenLastCalledWith({
      behavior: 'smooth',
      inline: 'center',
      block: 'nearest',
    });
    expect(scrollIntoViewMock.mock.instances[0]).toBe(getMoveButtons()[3]);

    // Explicit reducedMotion prop switches to behavior: 'auto'.
    rerender(<MovePillStrip {...props} cursorIndex={5} reducedMotion />);
    expect(scrollIntoViewMock).toHaveBeenLastCalledWith({
      behavior: 'auto',
      inline: 'center',
      block: 'nearest',
    });
    expect(scrollIntoViewMock.mock.instances.at(-1)).toBe(getMoveButtons()[4]);

    // OS prefers-reduced-motion: reduce also switches to behavior: 'auto'.
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: makeMockMatchMedia(true),
    });
    rerender(<MovePillStrip {...props} cursorIndex={6} reducedMotion={false} />);
    expect(scrollIntoViewMock).toHaveBeenLastCalledWith({
      behavior: 'auto',
      inline: 'center',
      block: 'nearest',
    });

    // Missing scrollIntoView and scrollBy in jsdom must never throw.
    Object.defineProperty(Element.prototype, 'scrollIntoView', {
      configurable: true,
      writable: true,
      value: undefined,
    });
    Object.defineProperty(Element.prototype, 'scrollBy', {
      configurable: true,
      writable: true,
      value: undefined,
    });

    expect(() => {
      rerender(<MovePillStrip {...props} cursorIndex={2} reducedMotion={false} />);
    }).not.toThrow();

    const strip = getMoveStrip();
    const metrics = attachScrollMetrics(strip, {
      scrollLeft: 0,
      clientWidth: 300,
      scrollWidth: 900,
    });
    fireEvent.scroll(strip);
    const rightBtn = getButton(screen.getByTestId('move-strip-scroll-right'));
    expect(() => {
      fireEvent.click(rightBtn);
    }).not.toThrow();
    expect(metrics.getScrollLeft()).toBe(220);
  });
});

describe('SpeedController', () => {
  it('T6: renders .sr-only labelled .track-well range slider, tabular-nums readout, and all 6 .hit-target-48 preset chips including Instant', () => {
    expect(SPEED_SLIDER_STEP).toBe(0.25);

    const { props, onSpeedChange } = createSpeedProps({ speedMultiplier: 1 });
    const { rerender } = render(<SpeedController {...props} />);

    const root = screen.getByTestId('speed-controller');
    const slider = getInput(within(root).getByRole('slider', { name: 'Playback speed' }));
    expect(slider.type).toBe('range');
    expect(slider.min).toBe(String(MIN_SPEED_MULTIPLIER));
    expect(slider.max).toBe(String(MAX_FINITE_SPEED_MULTIPLIER));
    expect(slider.step).toBe(String(SPEED_SLIDER_STEP));
    expect(slider.value).toBe('1');
    expect(slider.getAttribute('aria-valuetext')).toBe('1x');
    expect(slider.classList.contains('speed-range')).toBe(true);

    const label = root.querySelector(`label[for="${slider.id}"]`);
    expect(label).not.toBeNull();
    expect(label?.classList.contains('sr-only')).toBe(true);
    expect(label?.textContent).toBe('Playback speed');

    const readout = screen.getByTestId('speed-readout');
    expect(readout.classList.contains('tabular-nums')).toBe(true);
    expect(readout.textContent.trim()).toBe('1x');

    const presetGroup = within(root).getByRole('group', { name: 'Speed presets' });
    const chipButtons = within(presetGroup)
      .getAllByRole('button')
      .map((btn) => getButton(btn));
    expect(chipButtons).toHaveLength(SPEED_PRESETS.length);
    expect(chipButtons.map((btn) => btn.textContent.trim())).toEqual([
      '0.25x',
      '1x',
      '2x',
      '5x',
      '10x',
      'Instant',
    ]);

    for (const chip of chipButtons) {
      expect(chip.classList.contains('hit-target-48')).toBe(true);
      expect(chip.getAttribute('aria-pressed')).toBe(
        chip.textContent.trim() === '1x' ? 'true' : 'false',
      );
    }

    // Continuous slider change emits parsed numeric value.
    fireEvent.change(slider, { target: { value: '2.5' } });
    expect(onSpeedChange).toHaveBeenCalledWith(2.5);

    // Preset chips emit exact multiplier values including Infinity for Instant.
    fireEvent.click(within(presetGroup).getByRole('button', { name: '5x' }));
    expect(onSpeedChange).toHaveBeenCalledWith(5);

    fireEvent.click(within(presetGroup).getByRole('button', { name: 'Instant' }));
    expect(onSpeedChange).toHaveBeenCalledWith(Number.POSITIVE_INFINITY);

    // Instant readout, aria-valuetext, clamped slider position, and selected chip state.
    rerender(
      <SpeedController
        speedMultiplier={Number.POSITIVE_INFINITY}
        disabled={false}
        onSpeedChange={onSpeedChange}
      />,
    );
    expect(screen.getByTestId('speed-readout').textContent.trim()).toBe('Instant');
    expect(slider.value).toBe(String(MAX_FINITE_SPEED_MULTIPLIER));
    expect(slider.getAttribute('aria-valuetext')).toBe('Instant');
    const instantChip = getButton(
      within(presetGroup).getByRole('button', { name: 'Instant' }),
    );
    expect(instantChip.getAttribute('aria-pressed')).toBe('true');
    expect(instantChip.classList.contains('rounded-full')).toBe(true);

    // Disabled state disables slider and every preset chip.
    rerender(
      <SpeedController speedMultiplier={2} disabled onSpeedChange={onSpeedChange} />,
    );
    expect(slider.disabled).toBe(true);
    for (const chip of chipButtons) {
      expect(chip.disabled).toBe(true);
    }
  });

  it('T7: rescales an active PlaybackController turn mid-animation without aborting or corrupting cube state', () => {
    const scrambleMoves = parseMoves("R U F'");
    const solutionMoves = parseMoves("F U' R'");
    const scrambledFacelets = toFacelets(applyMoves(createSolvedCube(), scrambleMoves));
    const solveResult: SolveResult = {
      mode: 'fast',
      moves: solutionMoves,
      moveCount: solutionMoves.length,
      solveTimeMs: 12,
      isProvablyOptimal: false,
    };

    const controller = createPlaybackController({
      initialFacelets: scrambledFacelets,
      speedMultiplier: 1,
    });
    controller.loadSolution(solveResult);
    controller.play();

    // Advance halfway through the first quarter-turn (300ms @ 1x -> 150ms elapsed).
    controller.advance(150);
    const before = controller.getSnapshot();
    expect(before.activeAnimation).not.toBeNull();
    const beforeAnimId = before.activeAnimation?.id;
    const beforeMove = before.activeAnimation?.move;
    expect(before.activeAnimation?.durationMs).toBe(300);
    expect(before.activeAnimation?.elapsedMs).toBe(150);
    expect(before.activeAnimation?.progress).toBeCloseTo(0.5, 6);
    expect(before.facelets).toBe(scrambledFacelets);

    function Harness() {
      const snapshot = useSyncExternalStore(controller.subscribe, controller.getSnapshot);
      return (
        <SpeedController
          speedMultiplier={snapshot.speedMultiplier}
          onSpeedChange={(nextSpeed: number) => {
            controller.setSpeed(nextSpeed);
          }}
        />
      );
    }

    render(<Harness />);

    fireEvent.click(screen.getByRole('button', { name: '2x' }));

    const afterSpeed = controller.getSnapshot();
    expect(afterSpeed.speedMultiplier).toBe(2);
    expect(afterSpeed.activeAnimation).not.toBeNull();
    expect(afterSpeed.activeAnimation?.id).toBe(beforeAnimId);
    expect(afterSpeed.activeAnimation?.move).toBe(beforeMove);
    expect(afterSpeed.activeAnimation?.durationMs).toBe(150);
    expect(afterSpeed.activeAnimation?.elapsedMs).toBeCloseTo(75, 6);
    expect(afterSpeed.activeAnimation?.progress).toBeCloseTo(0.5, 6);
    expect(afterSpeed.facelets).toBe(scrambledFacelets);
    expect(screen.getByTestId('speed-readout').textContent.trim()).toBe('2x');

    // Finish the rescaled first turn cleanly (remaining 75ms @ 2x).
    const completed = controller.advance(75);
    expect(completed).toEqual(['F']);
    const afterFirstTurn = controller.getSnapshot();
    expect(afterFirstTurn.cursorIndex).toBe(1);
    const expectedAfterFirst = toFacelets(
      applyMoves(createSolvedCube(), [...scrambleMoves, 'F']),
    );
    expect(afterFirstTurn.facelets).toBe(expectedAfterFirst);

    // Complete remaining two turns (150ms each @ 2x).
    controller.advance(300);
    const finalSnapshot = controller.getSnapshot();
    expect(finalSnapshot.cursorIndex).toBe(solutionMoves.length);
    expect(finalSnapshot.isSolved).toBe(true);
    expect(finalSnapshot.status).toBe('idle');
  });
});

describe('SimulationToolbar', () => {
  it('T8: returns null for empty moves; renders 28px-radius floating toolbar, morphing 48px Play/Pause button, dock inset, SpeedController, and MovePillStrip', () => {
    const emptyHarness = createToolbarHarness({ moves: [] });
    const { container, rerender } = render(<SimulationToolbar {...emptyHarness.props} />);
    expect(container.firstChild).toBeNull();
    expect(screen.queryByTestId('simulation-toolbar')).toBeNull();

    const idleHarness = createToolbarHarness({
      moves: SHORT_MOVES,
      status: 'idle',
      dockOpen: true,
    });
    rerender(<SimulationToolbar {...idleHarness.props} />);

    const toolbar = screen.getByTestId('simulation-toolbar');
    expect(toolbar.tagName.toLowerCase()).toBe('section');
    expect(toolbar.getAttribute('aria-label')).toBe('Playback and move controls');
    expect(toolbar.getAttribute('data-locked')).toBe('false');
    expect(toolbar.getAttribute('aria-busy')).toBe('false');
    expect(toolbar.getAttribute('data-playback-status')).toBe('idle');
    expect(toolbar.classList.contains('rounded-[var(--radius-toolbar)]')).toBe(true);

    const wrapper = toolbar.parentElement;
    expect(wrapper?.classList.contains('xl:pr-[var(--stage-right-inset)]')).toBe(true);

    const transport = within(toolbar).getByRole('group', { name: 'Playback transport' });
    const resetBtn = getButton(
      within(transport).getByRole('button', { name: 'Reset to scramble' }),
    );
    const stepBackBtn = getButton(
      within(transport).getByRole('button', { name: 'Step back' }),
    );
    const playPauseBtn = getButton(within(transport).getByTestId('play-pause-button'));
    const stepFwdBtn = getButton(
      within(transport).getByRole('button', { name: 'Step forward' }),
    );

    for (const btn of [resetBtn, stepBackBtn, playPauseBtn, stepFwdBtn]) {
      expect(btn.classList.contains('min-h-12')).toBe(true);
      expect(btn.classList.contains('min-w-12')).toBe(true);
    }

    expect(playPauseBtn.getAttribute('data-morph-shape')).toBe('circle');
    expect(playPauseBtn.classList.contains('rounded-full')).toBe(true);
    expect(playPauseBtn.getAttribute('aria-label')).toBe('Play solution');
    expect(playPauseBtn.getAttribute('aria-pressed')).toBe('false');

    expect(within(toolbar).getByTestId('speed-controller')).toBeTruthy();
    expect(within(toolbar).getByTestId('move-pill-strip')).toBeTruthy();

    // Morphs to 16px squircle when playing, and drops dock inset when dockOpen={false}.
    const statusCases: readonly {
      readonly status: PlaybackStatus;
      readonly expectedShape: string;
      readonly expectedRadiusClass: string;
      readonly expectedLabel: string;
      readonly expectedPressed: string;
    }[] = [
      {
        status: 'playing',
        expectedShape: 'squircle',
        expectedRadiusClass: 'rounded-[var(--radius-squircle)]',
        expectedLabel: 'Pause playback',
        expectedPressed: 'true',
      },
      {
        status: 'paused',
        expectedShape: 'circle',
        expectedRadiusClass: 'rounded-full',
        expectedLabel: 'Play solution',
        expectedPressed: 'false',
      },
    ];

    for (const statusCase of statusCases) {
      rerender(
        <SimulationToolbar
          {...idleHarness.props}
          status={statusCase.status}
          dockOpen={false}
        />,
      );
      const updatedToolbar = screen.getByTestId('simulation-toolbar');
      expect(updatedToolbar.getAttribute('data-playback-status')).toBe(statusCase.status);
      expect(
        updatedToolbar.parentElement?.classList.contains(
          'xl:pr-[var(--stage-right-inset)]',
        ),
      ).toBe(false);

      const morphBtn = getButton(screen.getByTestId('play-pause-button'));
      expect(morphBtn.getAttribute('data-morph-shape')).toBe(statusCase.expectedShape);
      expect(morphBtn.classList.contains(statusCase.expectedRadiusClass)).toBe(true);
      expect(morphBtn.getAttribute('aria-label')).toBe(statusCase.expectedLabel);
      expect(morphBtn.getAttribute('aria-pressed')).toBe(statusCase.expectedPressed);
    }
  });

  it('T9: gates transport buttons at cursor boundaries, wires all callbacks, and locks every control while isSolving is true', () => {
    // At cursorIndex === 0: Reset and Step Back disabled; Play and Step Forward enabled.
    const startHarness = createToolbarHarness({
      moves: SHORT_MOVES,
      cursorIndex: 0,
      status: 'idle',
      isSolving: false,
    });
    const { rerender } = render(<SimulationToolbar {...startHarness.props} />);

    expect(getButton(screen.getByRole('button', { name: 'Reset to scramble' })).disabled).toBe(
      true,
    );
    expect(getButton(screen.getByRole('button', { name: 'Step back' })).disabled).toBe(true);
    expect(getButton(screen.getByTestId('play-pause-button')).disabled).toBe(false);
    expect(getButton(screen.getByRole('button', { name: 'Step forward' })).disabled).toBe(
      false,
    );

    // At middle cursorIndex === 2: all transport buttons enabled and wired.
    const midHarness = createToolbarHarness({
      moves: SHORT_MOVES,
      cursorIndex: 2,
      status: 'paused',
      isSolving: false,
    });
    rerender(<SimulationToolbar {...midHarness.props} />);

    fireEvent.click(screen.getByRole('button', { name: 'Reset to scramble' }));
    expect(midHarness.onResetToScramble).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Step back' }));
    expect(midHarness.onStepBackward).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId('play-pause-button'));
    expect(midHarness.onTogglePlayback).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Step forward' }));
    expect(midHarness.onStepForward).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: '10x' }));
    expect(midHarness.onSpeedChange).toHaveBeenCalledWith(10);

    const fourthPill = getMoveButtons()[3];
    if (fourthPill === undefined) {
      throw new Error('Expected fourth move pill.');
    }
    fireEvent.click(fourthPill);
    expect(midHarness.onScrubTo).toHaveBeenCalledWith(4);

    // At end cursorIndex === moves.length: Step Forward disabled; Play stays enabled for replay.
    const endHarness = createToolbarHarness({
      moves: SHORT_MOVES,
      cursorIndex: SHORT_MOVES.length,
      status: 'idle',
      isSolving: false,
    });
    rerender(<SimulationToolbar {...endHarness.props} />);
    expect(getButton(screen.getByRole('button', { name: 'Reset to scramble' })).disabled).toBe(
      false,
    );
    expect(getButton(screen.getByRole('button', { name: 'Step back' })).disabled).toBe(false);
    expect(getButton(screen.getByTestId('play-pause-button')).disabled).toBe(false);
    expect(getButton(screen.getByRole('button', { name: 'Step forward' })).disabled).toBe(
      true,
    );

    // While isSolving === true: toolbar locked and EVERY control disabled.
    const solvingHarness = createToolbarHarness({
      moves: SHORT_MOVES,
      cursorIndex: 2,
      status: 'paused',
      isSolving: true,
    });
    rerender(<SimulationToolbar {...solvingHarness.props} />);

    const toolbar = screen.getByTestId('simulation-toolbar');
    expect(toolbar.getAttribute('data-locked')).toBe('true');
    expect(toolbar.getAttribute('aria-busy')).toBe('true');

    const transport = within(toolbar).getByRole('group', { name: 'Playback transport' });
    for (const btn of within(transport).getAllByRole('button')) {
      expect(getButton(btn).disabled).toBe(true);
    }

    const speedSlider = getInput(within(toolbar).getByRole('slider', { name: 'Playback speed' }));
    expect(speedSlider.disabled).toBe(true);
    const speedGroup = within(toolbar).getByRole('group', { name: 'Speed presets' });
    for (const chip of within(speedGroup).getAllByRole('button')) {
      expect(getButton(chip).disabled).toBe(true);
    }

    expect(getButton(screen.getByTestId('move-strip-scroll-left')).disabled).toBe(true);
    expect(getButton(screen.getByTestId('move-strip-scroll-right')).disabled).toBe(true);
    for (const pill of getMoveButtons()) {
      expect(pill.disabled).toBe(true);
    }

    fireEvent.click(screen.getByRole('button', { name: 'Reset to scramble' }));
    fireEvent.click(screen.getByRole('button', { name: 'Step back' }));
    fireEvent.click(screen.getByTestId('play-pause-button'));
    fireEvent.click(screen.getByRole('button', { name: 'Step forward' }));
    const firstPill = getMoveButtons()[0];
    if (firstPill !== undefined) {
      fireEvent.click(firstPill);
    }
    expect(solvingHarness.onResetToScramble).not.toHaveBeenCalled();
    expect(solvingHarness.onStepBackward).not.toHaveBeenCalled();
    expect(solvingHarness.onTogglePlayback).not.toHaveBeenCalled();
    expect(solvingHarness.onStepForward).not.toHaveBeenCalled();
    expect(solvingHarness.onScrubTo).not.toHaveBeenCalled();
  });
});

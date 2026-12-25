// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  applyMove,
  applyMoves,
  createSolvedCube,
  FACES,
  SOLVED_FACELETS,
  toFacelets,
  validateFacelets,
} from '../src/core';
import type { Face, FaceletString, Move, Rng, SolveProgress, SolveResult, SolverMode } from '../src/core';
import { createPlaybackController, PlaybackController } from '../src/playback';
import { createAbortError, SolverOrchestrator } from '../src/solvers';
import type {
  OptimalCapabilities,
  SolveOptions,
  SolverAdapter,
} from '../src/solvers/types';
import {
  attachKeyboardShortcuts,
  DEV_KEY_TO_FACE,
  FACE_TO_DEV_KEY,
  FACE_TO_PLAIN_KEY,
  isEditableTarget,
  PLAIN_KEY_TO_FACE,
  resolveKeyboardAction,
} from '../src/ui/keyboard';
import type { KeyboardAction, KeyboardContext } from '../src/ui/keyboard';
import type { CustomInputResult } from '../src/ui/useStudioState';
import {
  OPTIMAL_SOFT_TIMEOUT_MS,
  STORAGE_KEY_DEV_MODE,
  STORAGE_KEY_THEME,
  STORAGE_KEY_TOUR_DONE,
  THEME_SURFACE_COLORS,
  useStudioState,
} from '../src/ui/useStudioState';

type MediaChangeListener = (event: MediaQueryListEvent) => void;

interface MockMediaQueryController {
  setMatches: (query: string, matches: boolean) => void;
  restore: () => void;
}

function installMockMatchMedia(initialMatches?: Readonly<Record<string, boolean>>): MockMediaQueryController {
  const originalDescriptor = Object.getOwnPropertyDescriptor(window, 'matchMedia');
  const queryMatches = new Map<string, boolean>(Object.entries(initialMatches ?? {}));
  const queryListeners = new Map<string, Set<MediaChangeListener>>();

  const getListeners = (query: string): Set<MediaChangeListener> => {
    let set = queryListeners.get(query);
    if (set === undefined) {
      set = new Set<MediaChangeListener>();
      queryListeners.set(query, set);
    }
    return set;
  };

  const mockMatchMedia = (query: string) => {
    return {
      get matches(): boolean {
        return queryMatches.get(query) ?? false;
      },
      media: query,
      onchange: null,
      addEventListener: (type: string, listener: EventListenerOrEventListenerObject | null): void => {
        if (type !== 'change' || listener === null) {
          return;
        }
        if (typeof listener === 'function') {
          getListeners(query).add(listener);
        }
      },
      removeEventListener: (type: string, listener: EventListenerOrEventListenerObject | null): void => {
        if (type !== 'change' || listener === null) {
          return;
        }
        if (typeof listener === 'function') {
          getListeners(query).delete(listener);
        }
      },
      dispatchEvent: (): boolean => true,
    };
  };

  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: mockMatchMedia,
  });

  return {
    setMatches(query: string, matches: boolean): void {
      queryMatches.set(query, matches);
      const event = { matches, media: query } as MediaQueryListEvent;
      for (const listener of getListeners(query)) {
        listener(event);
      }
    },
    restore(): void {
      if (originalDescriptor !== undefined) {
        Object.defineProperty(window, 'matchMedia', originalDescriptor);
      } else {
        Reflect.deleteProperty(window, 'matchMedia');
      }
    },
  };
}

function createSeededRng(seed: number): Rng {
  let state = seed >>> 0;
  return (): number => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

interface DeferredSolveCall {
  readonly mode: SolverMode;
  readonly facelets: FaceletString;
  readonly options: SolveOptions;
  readonly resolve: (result: SolveResult) => void;
  readonly reject: (reason: unknown) => void;
}

interface FakeOrchestratorHarness {
  readonly orchestrator: SolverOrchestrator;
  readonly fastCalls: DeferredSolveCall[];
  readonly optimalCalls: DeferredSolveCall[];
  readonly disposeCount: () => number;
}

const SUPPORTED_OPTIMAL_CAPS: OptimalCapabilities = {
  supported: true,
  crossOriginIsolated: true,
  sharedArrayBufferAvailable: true,
  defaultTier: 'cube48opt1',
  hardwareConcurrency: 4,
};

const UNSUPPORTED_OPTIMAL_CAPS: OptimalCapabilities = {
  supported: false,
  reason: 'CROSS_ORIGIN_ISOLATION_REQUIRED',
  crossOriginIsolated: false,
  sharedArrayBufferAvailable: false,
  defaultTier: 'cube48opt1',
  hardwareConcurrency: 4,
};

function createFakeOrchestrator(
  capabilities: OptimalCapabilities = SUPPORTED_OPTIMAL_CAPS,
): FakeOrchestratorHarness {
  const fastCalls: DeferredSolveCall[] = [];
  const optimalCalls: DeferredSolveCall[] = [];
  let disposed = 0;

  const makeAdapter = (mode: SolverMode, calls: DeferredSolveCall[]): SolverAdapter => ({
    mode,
    init: (): Promise<void> => Promise.resolve(),
    solve: (facelets: FaceletString, options: SolveOptions): Promise<SolveResult> =>
      new Promise<SolveResult>((resolvePromise, rejectPromise) => {
        calls.push({
          mode,
          facelets,
          options,
          resolve: resolvePromise,
          reject: rejectPromise,
        });
      }),
    dispose: (): void => {
      disposed += 1;
    },
  });

  const orchestrator = new SolverOrchestrator({
    fastAdapter: makeAdapter('fast', fastCalls),
    optimalAdapter: makeAdapter('optimal', optimalCalls),
    capabilities,
  });

  return {
    orchestrator,
    fastCalls,
    optimalCalls,
    disposeCount: () => disposed,
  };
}

function ensureThemeColorMeta(): HTMLMetaElement {
  const existing = document.head.querySelector('meta[name="theme-color"]');
  if (existing instanceof HTMLMetaElement) {
    existing.setAttribute('content', '#111318');
    return existing;
  }
  const meta = document.createElement('meta');
  meta.setAttribute('name', 'theme-color');
  meta.setAttribute('content', '#111318');
  document.head.appendChild(meta);
  return meta;
}

function extractBraceBlock(source: string, headerPattern: RegExp): string | null {
  const match = headerPattern.exec(source);
  if (match === null) {
    return null;
  }
  const openIndex = source.indexOf('{', match.index + match[0].length - 1);
  if (openIndex === -1) {
    return null;
  }
  let depth = 0;
  for (let i = openIndex; i < source.length; i += 1) {
    const ch = source[i];
    if (ch === '{') {
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        return source.slice(openIndex + 1, i);
      }
    }
  }
  return null;
}

function removeBraceBlock(source: string, headerPattern: RegExp): string {
  const match = headerPattern.exec(source);
  if (match === null) {
    return source;
  }
  const openIndex = source.indexOf('{', match.index + match[0].length - 1);
  if (openIndex === -1) {
    return source;
  }
  let depth = 0;
  for (let i = openIndex; i < source.length; i += 1) {
    const ch = source[i];
    if (ch === '{') {
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        return source.slice(0, match.index) + source.slice(i + 1);
      }
    }
  }
  return source;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function hasCssDeclaration(block: string, prop: string, expectedValue: string): boolean {
  const pattern = new RegExp(
    `${escapeRegex(prop)}\\s*:\\s*${escapeRegex(expectedValue)}\\s*;`,
    'i',
  );
  return pattern.test(block);
}

const LIGHT_SEMANTIC_TOKENS: ReadonlyArray<readonly [string, string]> = [
  ['--color-surface', '#EEF1F7'],
  ['--color-surface-container-lowest', '#FFFFFF'],
  ['--color-surface-container-low', '#E6EBF4'],
  ['--color-surface-container', '#DFE5F0'],
  ['--color-surface-container-high', '#D5DCEA'],
  ['--color-surface-container-highest', '#CAD3E3'],
  ['--color-on-surface', '#161A23'],
  ['--color-on-surface-variant', '#444B5C'],
  ['--color-outline', '#5D667A'],
  ['--color-outline-variant', '#C2CAD9'],
  ['--color-track-well', '#E6EBF4'],
  ['--color-primary', '#38509C'],
  ['--color-on-primary', '#FFFFFF'],
  ['--color-primary-container', '#D8E2FF'],
  ['--color-on-primary-container', '#0E2157'],
  ['--color-secondary', '#515A72'],
  ['--color-on-secondary', '#FFFFFF'],
  ['--color-secondary-container', '#D7DFEF'],
  ['--color-on-secondary-container', '#141C31'],
  ['--color-tertiary', '#6E4B7A'],
  ['--color-on-tertiary', '#FFFFFF'],
  ['--color-tertiary-container', '#F4D9FA'],
  ['--color-on-tertiary-container', '#290F34'],
  ['--color-error', '#B3261E'],
  ['--color-on-error', '#FFFFFF'],
  ['--color-error-container', '#FCDAD7'],
  ['--color-on-error-container', '#410E0B'],
  ['--color-warning', '#7C5300'],
  ['--color-on-warning', '#FFFFFF'],
  ['--color-warning-container', '#FFE2AA'],
  ['--color-on-warning-container', '#2B1B00'],
  ['--color-success', '#146C43'],
  ['--color-on-success', '#FFFFFF'],
  ['--color-success-container', '#C2F2D6'],
  ['--color-on-success-container', '#042916'],
];

const DARK_SEMANTIC_TOKENS: ReadonlyArray<readonly [string, string]> = [
  ['--color-surface', '#111318'],
  ['--color-surface-container-lowest', '#0C0E13'],
  ['--color-surface-container-low', '#171A21'],
  ['--color-surface-container', '#1C2029'],
  ['--color-surface-container-high', '#252A36'],
  ['--color-surface-container-highest', '#303646'],
  ['--color-on-surface', '#E4E6EE'],
  ['--color-on-surface-variant', '#B8BECB'],
  ['--color-outline', '#8A90A0'],
  ['--color-outline-variant', '#3E4454'],
  ['--color-track-well', '#0C0E13'],
  ['--color-primary', '#B4C5FF'],
  ['--color-on-primary', '#13265A'],
  ['--color-primary-container', '#2C3E75'],
  ['--color-on-primary-container', '#DCE4FF'],
  ['--color-secondary', '#C2C7DC'],
  ['--color-on-secondary', '#2B3042'],
  ['--color-secondary-container', '#3B4256'],
  ['--color-on-secondary-container', '#DFE3F8'],
  ['--color-tertiary', '#DEC0E8'],
  ['--color-on-tertiary', '#40264B'],
  ['--color-tertiary-container', '#573C63'],
  ['--color-on-tertiary-container', '#FAD9FF'],
  ['--color-error', '#FFB4AB'],
  ['--color-on-error', '#690005'],
  ['--color-error-container', '#8C1D18'],
  ['--color-on-error-container', '#FFDAD6'],
  ['--color-warning', '#F6C873'],
  ['--color-on-warning', '#422C00'],
  ['--color-warning-container', '#5C4008'],
  ['--color-on-warning-container', '#FFE0A8'],
  ['--color-success', '#7EDBA8'],
  ['--color-on-success', '#003820'],
  ['--color-success-container', '#0E5132'],
  ['--color-on-success-container', '#B8F5D0'],
];

const WCA_SWATCH_TOKENS: ReadonlyArray<readonly [string, string]> = [
  ['--color-wca-u', '#F6F7F9'],
  ['--color-wca-d', '#FFD500'],
  ['--color-wca-r', '#C41E3A'],
  ['--color-wca-l', '#FF5800'],
  ['--color-wca-f', '#009E60'],
  ['--color-wca-b', '#0051BA'],
  ['--color-cubie-body', '#181A1F'],
];

const SHAPE_RADIUS_TOKENS: ReadonlyArray<readonly [string, string]> = [
  ['--radius-dock', '1.75rem'],
  ['--radius-toolbar', '1.75rem'],
  ['--radius-card', '1.25rem'],
  ['--radius-squircle', '1rem'],
  ['--radius-connected', '0.875rem'],
  ['--radius-pill-step', '0.75rem'],
  ['--radius-split-inner', '0.5rem'],
  ['--radius-full', '9999px'],
];

const PLAIN_CTX: KeyboardContext = { devMode: false, modalOpen: false, tourOpen: false };
const DEV_CTX: KeyboardContext = { devMode: true, modalOpen: false, tourOpen: false };

describe('keyboard.ts shortcuts engine', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('KB-01: maps Plain-English WASD+QE keys (and Shift primes) while ignoring Dev-only Singmaster keys', () => {
    expect(PLAIN_KEY_TO_FACE).toEqual({
      w: 'U',
      s: 'D',
      a: 'L',
      d: 'R',
      e: 'F',
      q: 'B',
    });
    expect(FACE_TO_PLAIN_KEY).toEqual({
      U: 'W',
      D: 'S',
      L: 'A',
      R: 'D',
      F: 'E',
      B: 'Q',
    });

    const plainMappings: ReadonlyArray<readonly [string, Face]> = [
      ['w', 'U'],
      ['s', 'D'],
      ['a', 'L'],
      ['d', 'R'],
      ['e', 'F'],
      ['q', 'B'],
    ];

    for (const [key, face] of plainMappings) {
      expect(resolveKeyboardAction({ key }, PLAIN_CTX)).toEqual({
        type: 'turn',
        face,
        move: face,
        reversed: false,
      });
      expect(resolveKeyboardAction({ key: key.toUpperCase() }, PLAIN_CTX)).toEqual({
        type: 'turn',
        face,
        move: face,
        reversed: false,
      });
      expect(resolveKeyboardAction({ key, shiftKey: true }, PLAIN_CTX)).toEqual({
        type: 'turn',
        face,
        move: `${face}'`,
        reversed: true,
      });
      expect(resolveKeyboardAction({ key: key.toUpperCase(), shiftKey: true }, PLAIN_CTX)).toEqual({
        type: 'turn',
        face,
        move: `${face}'`,
        reversed: true,
      });
    }

    // In Plain mode, D maps to R (not D), and U/R/F/L/B do not trigger turns.
    expect(resolveKeyboardAction({ key: 'd' }, PLAIN_CTX)).toEqual({
      type: 'turn',
      face: 'R',
      move: 'R',
      reversed: false,
    });
    for (const devOnlyKey of ['u', 'U', 'r', 'R', 'f', 'F', 'l', 'L', 'b', 'B', 'x', 'm']) {
      expect(resolveKeyboardAction({ key: devOnlyKey }, PLAIN_CTX)).toBeNull();
    }
  });

  it('KB-02: maps Dev Mode Singmaster UDLRFB keys (and Shift primes) while ignoring Plain-only keys', () => {
    expect(DEV_KEY_TO_FACE).toEqual({
      u: 'U',
      d: 'D',
      l: 'L',
      r: 'R',
      f: 'F',
      b: 'B',
    });
    expect(FACE_TO_DEV_KEY).toEqual({
      U: 'U',
      D: 'D',
      L: 'L',
      R: 'R',
      F: 'F',
      B: 'B',
    });

    for (const face of FACES) {
      const lower = face.toLowerCase();
      expect(resolveKeyboardAction({ key: lower }, DEV_CTX)).toEqual({
        type: 'turn',
        face,
        move: face,
        reversed: false,
      });
      expect(resolveKeyboardAction({ key: face }, DEV_CTX)).toEqual({
        type: 'turn',
        face,
        move: face,
        reversed: false,
      });
      expect(resolveKeyboardAction({ key: lower, shiftKey: true }, DEV_CTX)).toEqual({
        type: 'turn',
        face,
        move: `${face}'`,
        reversed: true,
      });
      expect(resolveKeyboardAction({ key: face, shiftKey: true }, DEV_CTX)).toEqual({
        type: 'turn',
        face,
        move: `${face}'`,
        reversed: true,
      });
    }

    for (const plainOnlyKey of ['w', 'W', 'a', 'A', 's', 'S', 'q', 'Q', 'e', 'E']) {
      expect(resolveKeyboardAction({ key: plainOnlyKey }, DEV_CTX)).toBeNull();
    }
  });

  it('KB-03: maps Space, ArrowLeft, ArrowRight, and Escape in both Plain and Dev modes', () => {
    for (const ctx of [PLAIN_CTX, DEV_CTX]) {
      expect(resolveKeyboardAction({ key: ' ' }, ctx)).toEqual({ type: 'toggle-playback' });
      expect(resolveKeyboardAction({ key: 'Unidentified', code: 'Space' }, ctx)).toEqual({
        type: 'toggle-playback',
      });
      expect(resolveKeyboardAction({ key: 'ArrowLeft' }, ctx)).toEqual({ type: 'step-backward' });
      expect(resolveKeyboardAction({ key: 'ArrowRight' }, ctx)).toEqual({ type: 'step-forward' });
      expect(resolveKeyboardAction({ key: 'Escape' }, ctx)).toEqual({ type: 'escape' });
    }
  });

  it('KB-04: guards editable targets, contenteditable ancestors, modifiers, repeat, defaultPrevented, and overlays', () => {
    const input = document.createElement('input');
    const textarea = document.createElement('textarea');
    const select = document.createElement('select');
    const plainDiv = document.createElement('div');
    const plainButton = document.createElement('button');

    const editableEmpty = document.createElement('div');
    editableEmpty.setAttribute('contenteditable', '');
    const nestedInEditableEmpty = document.createElement('span');
    editableEmpty.appendChild(nestedInEditableEmpty);

    const editableTrue = document.createElement('div');
    editableTrue.setAttribute('contenteditable', 'true');
    const nestedInEditableTrue = document.createElement('p');
    editableTrue.appendChild(nestedInEditableTrue);

    const editablePlaintext = document.createElement('div');
    editablePlaintext.setAttribute('contenteditable', 'plaintext-only');

    const editableFalseInsideTrue = document.createElement('div');
    editableFalseInsideTrue.setAttribute('contenteditable', 'false');
    const buttonInsideEditableFalse = document.createElement('button');
    editableFalseInsideTrue.appendChild(buttonInsideEditableFalse);
    editableTrue.appendChild(editableFalseInsideTrue);

    const textInsideInput = document.createTextNode('R');
    input.appendChild(textInsideInput);
    const textInsideDiv = document.createTextNode('label');
    plainDiv.appendChild(textInsideDiv);

    document.body.append(input, textarea, select, plainDiv, plainButton, editableEmpty, editableTrue, editablePlaintext);

    expect(isEditableTarget(null)).toBe(false);
    expect(isEditableTarget(undefined)).toBe(false);
    expect(isEditableTarget(window)).toBe(false);
    expect(isEditableTarget(document)).toBe(false);
    expect(isEditableTarget(plainDiv)).toBe(false);
    expect(isEditableTarget(plainButton)).toBe(false);
    expect(isEditableTarget(textInsideDiv)).toBe(false);
    expect(isEditableTarget(buttonInsideEditableFalse)).toBe(false);

    expect(isEditableTarget(input)).toBe(true);
    expect(isEditableTarget(textarea)).toBe(true);
    expect(isEditableTarget(select)).toBe(true);
    expect(isEditableTarget(textInsideInput)).toBe(true);
    expect(isEditableTarget(editableEmpty)).toBe(true);
    expect(isEditableTarget(nestedInEditableEmpty)).toBe(true);
    expect(isEditableTarget(editableTrue)).toBe(true);
    expect(isEditableTarget(nestedInEditableTrue)).toBe(true);
    expect(isEditableTarget(editablePlaintext)).toBe(true);

    const editableTargets: readonly EventTarget[] = [
      input,
      textarea,
      select,
      nestedInEditableEmpty,
      nestedInEditableTrue,
      editablePlaintext,
    ];

    for (const target of editableTargets) {
      expect(resolveKeyboardAction({ key: 'w', target }, PLAIN_CTX)).toBeNull();
      expect(resolveKeyboardAction({ key: 'r', target }, DEV_CTX)).toBeNull();
      expect(resolveKeyboardAction({ key: ' ', target }, PLAIN_CTX)).toBeNull();
      expect(resolveKeyboardAction({ key: 'ArrowLeft', target }, PLAIN_CTX)).toBeNull();
      expect(resolveKeyboardAction({ key: 'ArrowRight', target }, PLAIN_CTX)).toBeNull();
      // Escape remains active so users can dismiss overlays even from inputs.
      expect(resolveKeyboardAction({ key: 'Escape', target }, PLAIN_CTX)).toEqual({ type: 'escape' });
    }

    // Modifier keys, repeat, and defaultPrevented suppress all actions.
    const suppressedEvents = [
      { key: 'w', ctrlKey: true },
      { key: 'w', metaKey: true },
      { key: 'w', altKey: true },
      { key: 'w', repeat: true },
      { key: 'w', defaultPrevented: true },
      { key: 'Escape', ctrlKey: true },
      { key: 'Escape', metaKey: true },
      { key: 'Escape', altKey: true },
      { key: 'Escape', repeat: true },
      { key: 'Escape', defaultPrevented: true },
    ];
    for (const event of suppressedEvents) {
      expect(resolveKeyboardAction(event, PLAIN_CTX)).toBeNull();
    }

    // Modal and tour overlays suppress turns/playback while allowing Escape.
    const overlayContexts: readonly KeyboardContext[] = [
      { devMode: false, modalOpen: true, tourOpen: false },
      { devMode: true, modalOpen: true, tourOpen: false },
      { devMode: false, modalOpen: false, tourOpen: true },
      { devMode: true, modalOpen: false, tourOpen: true },
    ];
    for (const ctx of overlayContexts) {
      expect(resolveKeyboardAction({ key: 'w' }, ctx)).toBeNull();
      expect(resolveKeyboardAction({ key: 'r' }, ctx)).toBeNull();
      expect(resolveKeyboardAction({ key: ' ' }, ctx)).toBeNull();
      expect(resolveKeyboardAction({ key: 'ArrowLeft' }, ctx)).toBeNull();
      expect(resolveKeyboardAction({ key: 'ArrowRight' }, ctx)).toBeNull();
      expect(resolveKeyboardAction({ key: 'Escape' }, ctx)).toEqual({ type: 'escape' });
    }
  });

  it('KB-05: attachKeyboardShortcuts dispatches matching events, calls preventDefault, ignores guarded events, and cleans up', () => {
    const actions: KeyboardAction[] = [];
    let ctx: KeyboardContext = PLAIN_CTX;

    const detach = attachKeyboardShortcuts(
      window,
      () => ctx,
      (action) => {
        actions.push(action);
      },
    );

    const matchingEvent = new KeyboardEvent('keydown', { key: 'w', cancelable: true });
    window.dispatchEvent(matchingEvent);
    expect(matchingEvent.defaultPrevented).toBe(true);
    expect(actions).toEqual([{ type: 'turn', face: 'U', move: 'U', reversed: false }]);

    const guardedModEvent = new KeyboardEvent('keydown', {
      key: 'w',
      ctrlKey: true,
      cancelable: true,
    });
    window.dispatchEvent(guardedModEvent);
    expect(guardedModEvent.defaultPrevented).toBe(false);
    expect(actions).toHaveLength(1);

    const input = document.createElement('input');
    document.body.appendChild(input);
    const inputEvent = new KeyboardEvent('keydown', {
      key: 'w',
      bubbles: true,
      cancelable: true,
    });
    input.dispatchEvent(inputEvent);
    expect(inputEvent.defaultPrevented).toBe(false);
    expect(actions).toHaveLength(1);

    ctx = DEV_CTX;
    const devEvent = new KeyboardEvent('keydown', {
      key: 'R',
      shiftKey: true,
      cancelable: true,
    });
    window.dispatchEvent(devEvent);
    expect(devEvent.defaultPrevented).toBe(true);
    expect(actions).toHaveLength(2);
    expect(actions[1]).toEqual({ type: 'turn', face: 'R', move: "R'", reversed: true });

    detach();

    const afterDetachEvent = new KeyboardEvent('keydown', { key: 'r', cancelable: true });
    window.dispatchEvent(afterDetachEvent);
    expect(afterDetachEvent.defaultPrevented).toBe(false);
    expect(actions).toHaveLength(2);
  });
});

describe('useStudioState hook', () => {
  let mediaController: MockMediaQueryController;
  let themeMeta: HTMLMetaElement;

  beforeEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute('data-theme');
    document.documentElement.style.colorScheme = '';
    themeMeta = ensureThemeColorMeta();
    mediaController = installMockMatchMedia({
      '(prefers-color-scheme: light)': false,
      '(prefers-reduced-motion: reduce)': false,
    });
  });

  afterEach(() => {
    cleanup();
    mediaController.restore();
    themeMeta.remove();
    localStorage.clear();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('ST-01: defaults, DOM theme sync, localStorage persistence, and hydration across remount', () => {
    const harness = createFakeOrchestrator();
    const { result, unmount } = renderHook(() =>
      useStudioState({
        enableKeyboardShortcuts: false,
        solverOrchestrator: harness.orchestrator,
      }),
    );

    expect(result.current.devMode).toBe(false);
    expect(result.current.tourOpen).toBe(true);
    expect(result.current.tourStep).toBe(0);
    expect(result.current.theme).toBe('dark');
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(document.documentElement.style.colorScheme).toBe('dark');
    expect(themeMeta.getAttribute('content')).toBe(THEME_SURFACE_COLORS.dark);

    act(() => {
      result.current.toggleTheme();
    });
    expect(result.current.theme).toBe('light');
    expect(localStorage.getItem(STORAGE_KEY_THEME)).toBe('light');
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(document.documentElement.style.colorScheme).toBe('light');
    expect(themeMeta.getAttribute('content')).toBe(THEME_SURFACE_COLORS.light);

    act(() => {
      result.current.toggleDevMode();
    });
    expect(result.current.devMode).toBe(true);
    expect(localStorage.getItem(STORAGE_KEY_DEV_MODE)).toBe('true');

    act(() => {
      result.current.nextTourStep();
    });
    expect(result.current.tourStep).toBe(1);
    act(() => {
      result.current.nextTourStep();
    });
    expect(result.current.tourStep).toBe(2);
    act(() => {
      result.current.prevTourStep();
    });
    expect(result.current.tourStep).toBe(1);
    act(() => {
      result.current.dismissTour();
    });
    expect(result.current.tourOpen).toBe(false);
    expect(localStorage.getItem(STORAGE_KEY_TOUR_DONE)).toBe('true');

    unmount();

    // Injected orchestrator must never be disposed by hook unmount.
    expect(harness.disposeCount()).toBe(0);

    // Remount hydrates persisted theme, devMode, and tour dismissal.
    const remount = renderHook(() =>
      useStudioState({
        enableKeyboardShortcuts: false,
        solverOrchestrator: harness.orchestrator,
      }),
    );
    expect(remount.result.current.theme).toBe('light');
    expect(remount.result.current.devMode).toBe(true);
    expect(remount.result.current.tourOpen).toBe(false);

    act(() => {
      remount.result.current.replayTour();
    });
    expect(remount.result.current.tourOpen).toBe(true);
    expect(remount.result.current.tourStep).toBe(0);

    remount.unmount();

    // Falls back to prefers-color-scheme: light when turn20_theme is unset.
    localStorage.clear();
    mediaController.setMatches('(prefers-color-scheme: light)', true);
    const lightFallback = renderHook(() =>
      useStudioState({
        enableKeyboardShortcuts: false,
        solverOrchestrator: harness.orchestrator,
      }),
    );
    expect(lightFallback.result.current.theme).toBe('light');
    expect(lightFallback.result.current.devMode).toBe(false);
    expect(lightFallback.result.current.tourOpen).toBe(true);
  });

  it('ST-02: syncs PlaybackController via useSyncExternalStore and handles scramble, preset, and custom input', () => {
    const controller = createPlaybackController({
      speedMultiplier: Number.POSITIVE_INFINITY,
    });
    const applyScrambleSpy = vi.spyOn(controller, 'applyScramble');
    const harness = createFakeOrchestrator();

    const { result } = renderHook(() =>
      useStudioState({
        playbackController: controller,
        solverOrchestrator: harness.orchestrator,
        rng: createSeededRng(20261224),
        enableKeyboardShortcuts: false,
      }),
    );

    expect(result.current.playback.isSolved).toBe(true);
    expect(result.current.playback.facelets).toBe(SOLVED_FACELETS);

    act(() => {
      result.current.applyManualMove('R');
    });
    expect(result.current.playback.isSolved).toBe(false);
    expect(result.current.playback.facelets).toBe(
      toFacelets(applyMove(createSolvedCube(), 'R')),
    );

    act(() => {
      result.current.resetToSolved();
    });
    expect(result.current.playback.isSolved).toBe(true);

    act(() => {
      result.current.scrambleRandom();
    });
    expect(result.current.playback.isSolved).toBe(false);
    expect(validateFacelets(result.current.playback.facelets).valid).toBe(true);

    applyScrambleSpy.mockClear();
    act(() => {
      result.current.scrambleEasy();
    });
    expect(result.current.playback.isSolved).toBe(false);
    expect(validateFacelets(result.current.playback.facelets).valid).toBe(true);
    expect(applyScrambleSpy).toHaveBeenCalledTimes(1);
    const easyMoves = applyScrambleSpy.mock.calls[0]?.[0];
    expect(easyMoves).toBeDefined();
    expect(easyMoves?.length).toBeGreaterThanOrEqual(6);
    expect(easyMoves?.length).toBeLessThanOrEqual(8);

    act(() => {
      result.current.loadClassicPreset('superflip');
    });
    expect(result.current.playback.isSolved).toBe(false);
    expect(validateFacelets(result.current.playback.facelets).valid).toBe(true);
    expect(result.current.banner?.kind).toBe('pattern-loaded');
    if (result.current.banner?.kind === 'pattern-loaded') {
      expect(result.current.banner.presetId).toBe('superflip');
    }

    const expectedAfterNotation = toFacelets(
      applyMoves(createSolvedCube(), ['R', 'U', "R'", "U'"]),
    );
    const runCustomInput = (raw: string): CustomInputResult => {
      let out: CustomInputResult | undefined;
      act(() => {
        out = result.current.applyCustomInput(raw);
      });
      if (out === undefined) {
        throw new Error('Expected applyCustomInput to return a result');
      }
      return out;
    };

    expect(runCustomInput("R U R' U'")).toEqual({ ok: true });
    expect(result.current.playback.facelets).toBe(expectedAfterNotation);

    const lastValidFacelets = result.current.playback.facelets;

    expect(runCustomInput('   ').ok).toBe(false);
    expect(result.current.playback.facelets).toBe(lastValidFacelets);

    const invalidSyntaxRes = runCustomInput('R Z2 U');
    expect(invalidSyntaxRes.ok).toBe(false);
    if (!invalidSyntaxRes.ok) {
      expect(invalidSyntaxRes.code).toBe('INVALID_MOVE_TOKEN');
    }
    expect(result.current.playback.facelets).toBe(lastValidFacelets);

    // Valid 54-char facelet string succeeds.
    const validTarget = toFacelets(applyMoves(createSolvedCube(), ['F', 'D2']));
    expect(runCustomInput(validTarget)).toEqual({ ok: true });
    expect(result.current.playback.facelets).toBe(validTarget);

    // Invalid 54-char parity facelet string (swap two edge stickers) preserves last valid state.
    const brokenParity = `${validTarget.slice(0, 1)}${validTarget[19] ?? 'F'}${validTarget.slice(2, 19)}${validTarget[1] ?? 'U'}${validTarget.slice(20)}`;
    expect(brokenParity).toHaveLength(54);
    expect(validateFacelets(brokenParity).valid).toBe(false);
    expect(runCustomInput(brokenParity).ok).toBe(false);
    expect(result.current.playback.facelets).toBe(validTarget);
  });

  it('ST-03: passes FaceletString-only to SolverOrchestrator, streams progress, triggers solved banner, warns after optimalSoftTimeoutMs, and cancels cleanly', async () => {
    vi.useFakeTimers();

    const controller = new PlaybackController({
      speedMultiplier: Number.POSITIVE_INFINITY,
    });
    const harness = createFakeOrchestrator(SUPPORTED_OPTIMAL_CAPS);

    const { result } = renderHook(() =>
      useStudioState({
        playbackController: controller,
        solverOrchestrator: harness.orchestrator,
        optimalSoftTimeoutMs: OPTIMAL_SOFT_TIMEOUT_MS,
        enableKeyboardShortcuts: false,
      }),
    );

    const scrambleMoves: readonly Move[] = ['R', 'U'];
    const scrambledFacelets = toFacelets(applyMoves(createSolvedCube(), scrambleMoves));
    act(() => {
      controller.applyScramble(scrambleMoves, { animate: false, fromSolved: true });
    });

    let fastSolvePromise: Promise<SolveResult | null> = Promise.resolve(null);
    act(() => {
      fastSolvePromise = result.current.startSolve('fast');
    });

    expect(result.current.isSolving).toBe(true);
    expect(result.current.activeSolveMode).toBe('fast');
    expect(harness.fastCalls).toHaveLength(1);
    const fastCall = harness.fastCalls[0];
    expect(fastCall).toBeDefined();
    expect(fastCall?.facelets).toBe(scrambledFacelets);
    expect(fastCall?.facelets).toHaveLength(54);

    const progressUpdate: SolveProgress = {
      phase: 'searching',
      subPhase: 'phase1',
      currentDepth: 2,
      nodesExplored: 42,
      elapsedMs: 12,
    };
    act(() => {
      fastCall?.options.onProgress?.(progressUpdate);
    });
    expect(result.current.solveProgress).toEqual(progressUpdate);

    const fastSolution: SolveResult = {
      mode: 'fast',
      moves: ["U'", "R'"],
      moveCount: 2,
      solveTimeMs: 18,
      isProvablyOptimal: false,
    };
    await act(async () => {
      fastCall?.resolve(fastSolution);
      await fastSolvePromise;
    });

    expect(result.current.isSolving).toBe(false);
    expect(result.current.activeSolveMode).toBeNull();
    expect(result.current.playback.solution).toEqual(["U'", "R'"]);
    expect(result.current.playback.cursorIndex).toBe(0);
    expect(result.current.banner).toMatchObject({
      kind: 'solution-ready',
      mode: 'fast',
      moveCount: 2,
      solveTimeMs: 18,
      isProvablyOptimal: false,
    });

    act(() => {
      result.current.play();
    });
    expect(result.current.playback.isSolved).toBe(true);
    expect(result.current.playback.cursorIndex).toBe(2);
    expect(result.current.banner).toMatchObject({
      kind: 'solved',
      mode: 'fast',
      moveCount: 2,
    });

    // Optimal solve soft timeout warning (> 8000 ms) and hard cancel.
    act(() => {
      controller.applyScramble(['R'], { animate: false, fromSolved: true });
      result.current.setSolverMode('optimal');
    });
    expect(result.current.solverMode).toBe('optimal');

    let optimalSolvePromise: Promise<SolveResult | null> = Promise.resolve(null);
    act(() => {
      optimalSolvePromise = result.current.startSolve('optimal');
    });
    expect(result.current.isSolving).toBe(true);
    expect(result.current.activeSolveMode).toBe('optimal');
    expect(result.current.optimalSlowWarning).toBe(false);
    expect(harness.optimalCalls).toHaveLength(1);
    const optimalCall = harness.optimalCalls[0];
    expect(optimalCall?.facelets).toBe(toFacelets(applyMove(createSolvedCube(), 'R')));

    act(() => {
      vi.advanceTimersByTime(OPTIMAL_SOFT_TIMEOUT_MS - 1);
    });
    expect(result.current.optimalSlowWarning).toBe(false);

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(result.current.optimalSlowWarning).toBe(true);
    expect(result.current.isSolving).toBe(true);

    await act(async () => {
      result.current.cancelSolve();
      expect(optimalCall?.options.signal.aborted).toBe(true);
      optimalCall?.reject(createAbortError());
      await optimalSolvePromise;
    });

    expect(result.current.isSolving).toBe(false);
    expect(result.current.optimalSlowWarning).toBe(false);
    expect(result.current.banner).toMatchObject({
      kind: 'cancelled',
      mode: 'optimal',
    });
  });

  it('ST-04: guards COOP/COEP degraded optimal capabilities while keeping fast solver functional', async () => {
    const controller = new PlaybackController({
      speedMultiplier: Number.POSITIVE_INFINITY,
    });
    const harness = createFakeOrchestrator(UNSUPPORTED_OPTIMAL_CAPS);

    const { result } = renderHook(() =>
      useStudioState({
        playbackController: controller,
        solverOrchestrator: harness.orchestrator,
        enableKeyboardShortcuts: false,
      }),
    );

    expect(result.current.capabilities.optimal.supported).toBe(false);
    expect(result.current.capabilities.optimal.reason).toBe('CROSS_ORIGIN_ISOLATION_REQUIRED');
    expect(result.current.banner).toMatchObject({
      kind: 'coop-degraded',
      reason: 'CROSS_ORIGIN_ISOLATION_REQUIRED',
    });

    act(() => {
      result.current.dismissBanner();
      result.current.setSolverMode('optimal');
    });
    expect(result.current.solverMode).toBe('fast');
    expect(result.current.banner?.kind).toBe('coop-degraded');

    act(() => {
      result.current.dismissBanner();
      controller.applyScramble(['F'], { animate: false, fromSolved: true });
    });

    let blockedResult: SolveResult | null = null;
    await act(async () => {
      blockedResult = await result.current.startSolve('optimal');
    });
    expect(blockedResult).toBeNull();
    expect(harness.optimalCalls).toHaveLength(0);
    expect(result.current.solverMode).toBe('fast');
    expect(result.current.banner?.kind).toBe('coop-degraded');

    // Fast mode stays fully functional.
    let fastPromise: Promise<SolveResult | null> = Promise.resolve(null);
    act(() => {
      fastPromise = result.current.startSolve('fast');
    });
    expect(harness.fastCalls).toHaveLength(1);
    const fastCall = harness.fastCalls[0];
    await act(async () => {
      fastCall?.resolve({
        mode: 'fast',
        moves: ["F'"],
        moveCount: 1,
        solveTimeMs: 5,
        isProvablyOptimal: false,
      });
      await fastPromise;
    });
    expect(result.current.banner).toMatchObject({
      kind: 'solution-ready',
      mode: 'fast',
      moveCount: 1,
    });
  });

  it('ST-05: enforces Escape priority, overlay turn suppression, Plain vs Dev key turns, and prefers-reduced-motion sync', async () => {
    const controller = new PlaybackController({
      speedMultiplier: Number.POSITIVE_INFINITY,
    });
    const harness = createFakeOrchestrator(SUPPORTED_OPTIMAL_CAPS);

    const { result } = renderHook(() =>
      useStudioState({
        playbackController: controller,
        solverOrchestrator: harness.orchestrator,
        enableKeyboardShortcuts: true,
      }),
    );

    // Initially tourOpen is true: keyboard turns must be suppressed.
    expect(result.current.tourOpen).toBe(true);
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'w', cancelable: true }));
    });
    expect(result.current.playback.isSolved).toBe(true);

    // Stack overlays: customDialogOpen -> tourOpen -> scrambleMenuOpen -> isSolving -> banner.
    act(() => {
      result.current.setCustomDialogOpen(true);
      result.current.setScrambleMenuOpen(true);
      result.current.setBanner({
        kind: 'validation-error',
        message: 'Sample error',
      });
    });

    // Escape #1 closes customDialogOpen.
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
    });
    expect(result.current.customDialogOpen).toBe(false);
    expect(result.current.tourOpen).toBe(true);
    expect(result.current.scrambleMenuOpen).toBe(true);
    expect(result.current.banner?.kind).toBe('validation-error');

    // Escape #2 closes tourOpen.
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
    });
    expect(result.current.tourOpen).toBe(false);
    expect(result.current.scrambleMenuOpen).toBe(true);
    expect(result.current.banner?.kind).toBe('validation-error');

    // With tour closed, Plain-English 'w' applies 'U'.
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'w', cancelable: true }));
    });
    expect(result.current.playback.facelets).toBe(
      toFacelets(applyMove(createSolvedCube(), 'U')),
    );

    // Re-opening customDialogOpen suppresses turns again.
    const faceletsBeforeDialog = result.current.playback.facelets;
    act(() => {
      result.current.setCustomDialogOpen(true);
    });
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'w', cancelable: true }));
    });
    expect(result.current.playback.facelets).toBe(faceletsBeforeDialog);
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
    });
    expect(result.current.customDialogOpen).toBe(false);

    // Dev Mode 'r' applies 'R'.
    act(() => {
      result.current.toggleDevMode();
      result.current.resetToSolved();
    });
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'r', cancelable: true }));
    });
    expect(result.current.playback.facelets).toBe(
      toFacelets(applyMove(createSolvedCube(), 'R')),
    );

    // Start a solve while scrambleMenuOpen and banner are active.
    let solvePromise: Promise<SolveResult | null> = Promise.resolve(null);
    act(() => {
      result.current.setScrambleMenuOpen(true);
      result.current.setBanner({
        kind: 'validation-error',
        message: 'Pre-solve notice',
      });
      solvePromise = result.current.startSolve('fast');
    });
    expect(result.current.isSolving).toBe(true);
    // Starting a solve force-closes transient menus immediately.
    expect(result.current.scrambleMenuOpen).toBe(false);
    const activeCall = harness.fastCalls[0];

    // Escape #3 cancels active solve directly (never swallowed by stale menu state).
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
      expect(activeCall?.options.signal.aborted).toBe(true);
      activeCall?.reject(createAbortError());
      await solvePromise;
    });
    expect(result.current.isSolving).toBe(false);
    expect(result.current.banner?.kind).toBe('cancelled');

    // Escape #4 dismisses banner.
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
    });
    expect(result.current.banner).toBeNull();

    // prefers-reduced-motion media query change syncs to PlaybackController.
    expect(controller.getSnapshot().reducedMotion).toBe(false);
    act(() => {
      mediaController.setMatches('(prefers-reduced-motion: reduce)', true);
    });
    expect(controller.getSnapshot().reducedMotion).toBe(true);
    act(() => {
      mediaController.setMatches('(prefers-reduced-motion: reduce)', false);
    });
    expect(controller.getSnapshot().reducedMotion).toBe(false);
  });
});

describe('CSS-01: src/index.css and index.html invariants', () => {
  const repoRoot = resolve(import.meta.dirname, '..');
  const css = readFileSync(resolve(repoRoot, 'src/index.css'), 'utf8');
  const html = readFileSync(resolve(repoRoot, 'index.html'), 'utf8');

  it('uses CSS-first Tailwind v4 and declares all 35 Light & 35 Dark M3 Expressive tokens, swatches, radii, and motion', () => {
    expect(css).toMatch(/@import\s+["']tailwindcss["']\s*;/);
    expect(css).toContain('@custom-variant dark (&:where([data-theme="dark"], [data-theme="dark"] *));');
    expect(css).not.toMatch(/@tailwind\s+(base|components|utilities)\b/);

    const themeBlock = extractBraceBlock(css, /@theme\s*\{/);
    expect(themeBlock).not.toBeNull();

    const darkBlock = extractBraceBlock(css, /\[data-theme=["']dark["']\]\s*\{/);
    expect(darkBlock).not.toBeNull();

    const rootAndThemeWithoutDark = removeBraceBlock(css, /\[data-theme=["']dark["']\]\s*\{/);
    expect(rootAndThemeWithoutDark).toMatch(/color-scheme\s*:\s*light\s*;/i);
    expect(darkBlock ?? '').toMatch(/color-scheme\s*:\s*dark\s*;/i);

    for (const [token, hex] of LIGHT_SEMANTIC_TOKENS) {
      expect(
        hasCssDeclaration(rootAndThemeWithoutDark, token, hex),
        `Missing light token ${token}: ${hex}`,
      ).toBe(true);
    }

    for (const [token, hex] of DARK_SEMANTIC_TOKENS) {
      expect(
        hasCssDeclaration(darkBlock ?? '', token, hex),
        `Missing dark token ${token}: ${hex}`,
      ).toBe(true);
    }

    for (const [token, hex] of WCA_SWATCH_TOKENS) {
      expect(
        hasCssDeclaration(themeBlock ?? '', token, hex) || hasCssDeclaration(css, token, hex),
        `Missing WCA/cubie swatch ${token}: ${hex}`,
      ).toBe(true);
    }

    for (const [token, value] of SHAPE_RADIUS_TOKENS) {
      expect(
        hasCssDeclaration(themeBlock ?? '', token, value),
        `Missing shape radius token ${token}: ${value}`,
      ).toBe(true);
    }

    // Typography tokens
    expect(themeBlock ?? '').toMatch(/--font-sans\s*:[^;]*Plus Jakarta Sans/);
    expect(themeBlock ?? '').toMatch(/--font-mono\s*:[^;]*JetBrains Mono/);

    // Motion tokens & keyframes
    expect(css).toContain('--ease-spatial-fast');
    expect(css).toContain('--ease-spatial-default');
    expect(css).toContain('--ease-effects');
    expect(css).toContain('--animate-expressive-spin');
    expect(css).toMatch(/@keyframes\s+m3-spin\b/);
    expect(css).toMatch(/@keyframes\s+m3-wave-phase-det\b/);
    expect(css).toMatch(/@keyframes\s+m3-wave-phase-indet\b/);
    expect(css).toMatch(/@keyframes\s+m3-indeterminate-seg1\b/);
    expect(css).toMatch(/@keyframes\s+m3-indeterminate-seg2\b/);
    expect(css).toMatch(/@keyframes\s+m3-morph-spin\b/);
    expect(css).not.toContain('repeating-linear-gradient');
    expect(css).not.toContain('wavy-progress-bar');
  });

  it('defines zero-scrollbar move strip, 48px hit targets, safe-zone banner offsets, and reduced motion rules', () => {
    const moveStripBlock = extractBraceBlock(css, /\.move-strip\s*\{/);
    expect(moveStripBlock).not.toBeNull();
    expect(moveStripBlock ?? '').toMatch(/overflow-x\s*:\s*auto/);
    expect(moveStripBlock ?? '').toMatch(/scrollbar-width\s*:\s*none/);
    expect(moveStripBlock ?? '').toMatch(/-ms-overflow-style\s*:\s*none/);
    expect(css).toMatch(/\.move-strip::-webkit-scrollbar\s*\{[^}]*display\s*:\s*none/);

    expect(css).toContain('.move-strip-viewport');
    expect(css).toMatch(/data-fade-left/);
    expect(css).toMatch(/data-fade-right/);
    expect(css).toContain('mask-image');
    expect(css).toContain('-webkit-mask-image');

    expect(css).toContain('.hit-target-48');
    expect(css).toMatch(/min-width\s*:\s*48px/);
    expect(css).toMatch(/min-height\s*:\s*48px/);

    expect(hasCssDeclaration(css, '--header-safe-top', '84px')).toBe(true);
    expect(hasCssDeclaration(css, '--stage-right-inset', '368px')).toBe(true);
    const mobileBlock = extractBraceBlock(css, /@media\s*\(\s*max-width\s*:\s*767px\s*\)\s*\{/);
    expect(mobileBlock).not.toBeNull();
    expect(hasCssDeclaration(mobileBlock ?? '', '--header-safe-top', '72px')).toBe(true);
    expect(hasCssDeclaration(mobileBlock ?? '', '--stage-right-inset', '0px')).toBe(true);
    const shortLandscapeBlock = extractBraceBlock(
      css,
      /@media\s*\(\s*max-height\s*:\s*500px\s*\)\s*\{/,
    );
    expect(shortLandscapeBlock).not.toBeNull();
    expect(hasCssDeclaration(shortLandscapeBlock ?? '', '--header-safe-top', '64px')).toBe(
      true,
    );

    const bannerWrapBlock = extractBraceBlock(css, /\.status-banner-wrap\s*\{/);
    expect(bannerWrapBlock).not.toBeNull();
    expect(bannerWrapBlock ?? '').toContain('var(--header-safe-top)');
    expect(bannerWrapBlock ?? '').toContain('env(safe-area-inset-top)');

    expect(css).toContain('.track-well');
    expect(css).toContain('.split-btn-left');
    expect(css).toContain('.split-btn-right');
    expect(css).toContain('.m3-wave-phase-det');
    expect(css).toContain('.m3-wave-phase-indet');
    expect(css).not.toContain('repeating-linear-gradient');

    const reducedMotionBlock = extractBraceBlock(
      css,
      /@media\s*\(\s*prefers-reduced-motion\s*:\s*reduce\s*\)\s*\{/,
    );
    expect(reducedMotionBlock).not.toBeNull();
    expect(reducedMotionBlock ?? '').toMatch(/animation-duration\s*:\s*0\.01ms/i);
    expect(reducedMotionBlock ?? '').toMatch(/transition-duration\s*:\s*0\.01ms/i);
    expect(reducedMotionBlock ?? '').toMatch(/scroll-behavior\s*:\s*auto/i);
    expect(reducedMotionBlock ?? '').toContain('.m3-wave-phase-det');
    expect(reducedMotionBlock ?? '').toContain('.m3-wave-phase-indet');
    expect(reducedMotionBlock ?? '').toContain('.m3-morph-spin');
  });

  it('configures index.html with COEP-safe Google Fonts, theme-color, viewport-fit=cover, and synchronous anti-FOUC script', () => {
    const doc = new window.DOMParser().parseFromString(html, 'text/html');
    expect(doc.documentElement.getAttribute('lang')).toBe('en');
    expect(doc.documentElement.getAttribute('data-theme')).toBe('dark');

    const viewportMeta = doc.head.querySelector('meta[name="viewport"]');
    expect(viewportMeta?.getAttribute('content')).toContain('viewport-fit=cover');

    const colorSchemeMeta = doc.head.querySelector('meta[name="color-scheme"]');
    expect(colorSchemeMeta?.getAttribute('content')).toBe('dark light');

    const themeColorMeta = doc.head.querySelector('meta[name="theme-color"]');
    expect(themeColorMeta?.getAttribute('content')?.toUpperCase()).toBe('#111318');

    const gstaticPreconnect = doc.head.querySelector('link[rel="preconnect"][href="https://fonts.gstatic.com"]');
    expect(gstaticPreconnect?.getAttribute('crossorigin')).toBe('anonymous');

    const fontStylesheet = doc.head.querySelector('link[rel="stylesheet"][href*="fonts.googleapis.com"]');
    expect(fontStylesheet).not.toBeNull();
    const fontHref = fontStylesheet?.getAttribute('href') ?? '';
    expect(fontHref).toContain('Plus+Jakarta+Sans');
    expect(fontHref).toContain('JetBrains+Mono');
    expect(fontStylesheet?.getAttribute('crossorigin')).toBe('anonymous');

    const inlineScripts = Array.from(doc.head.querySelectorAll('script')).filter(
      (script) => !script.hasAttribute('src'),
    );
    expect(inlineScripts.length).toBeGreaterThanOrEqual(1);
    const antiFouc = inlineScripts.find((script) =>
      script.textContent.includes('turn20_theme'),
    );
    expect(antiFouc).toBeDefined();
    expect(antiFouc?.hasAttribute('async')).toBe(false);
    expect(antiFouc?.hasAttribute('defer')).toBe(false);
    expect(antiFouc?.getAttribute('type')).not.toBe('module');

    const scriptBody = antiFouc?.textContent ?? '';
    expect(scriptBody).toContain('try');
    expect(scriptBody).toContain('catch');
    expect(scriptBody).toContain('prefers-color-scheme: light');
    expect(scriptBody).toContain('dataset.theme');
    expect(scriptBody).toContain('colorScheme');
    expect(scriptBody).toMatch(/#111318/i);
    expect(scriptBody).toMatch(/#EEF1F7/i);
  });
});

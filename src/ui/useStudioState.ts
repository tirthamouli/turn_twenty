import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  createClassicPresetCube,
  generateEasyScramble,
  generateRandomStateCube,
  isSolved,
  NotationError,
  parseMoves,
  SOLVED_FACELETS,
  toFacelets,
  validateFacelets,
} from '../core';
import type {
  ClassicPresetId,
  Move,
  NotationErrorCode,
  Rng,
  SolveProgress,
  SolveResult,
  SolverMode,
  ValidationErrorCode,
  ValidationResult,
} from '../core';
import { PlaybackController } from '../playback';
import type { PlaybackSnapshot, PlaybackStatus } from '../playback';
import {
  checkOptimalCapabilities,
  createIndexedDbTableCache,
  CUBE48OPT_PINNED_TABLES,
  isAbortError,
  SolverOrchestrator,
} from '../solvers';
import type { OptimalUnsupportedReason, SolverCapabilities, WasmTier } from '../solvers/types';
import { attachKeyboardShortcuts } from './keyboard';
import type { KeyboardAction, KeyboardContext } from './keyboard';

export const STORAGE_KEY_DEV_MODE = 'turn20_dev_mode';
export const STORAGE_KEY_TOUR_DONE = 'turn20_tour_done';
export const STORAGE_KEY_THEME = 'turn20_theme';
export const OPTIMAL_SOFT_TIMEOUT_MS = 8000;

export type ThemeMode = 'dark' | 'light';
export type TourStep = 0 | 1 | 2;
export type PlaybackFocusState =
  | 'idle'
  | 'loaded-paused'
  | 'playing-focused'
  | 'playing-expanded';

interface FocusModeSlice {
  readonly state: PlaybackFocusState;
  readonly announcement: string;
}

const FOCUS_ENTER_ANNOUNCEMENT =
  'Focus mode active. Controls minimized; press Escape or tap Controls to expand.';
const FOCUS_EXIT_ANNOUNCEMENT = 'Playback controls expanded.';

function isCompactFocusViewport(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(max-width: 767px), (max-height: 500px)').matches
  );
}

function transitionFocusSlice(
  prev: FocusModeSlice,
  nextState: PlaybackFocusState,
): FocusModeSlice {
  if (prev.state === nextState) {
    return prev;
  }
  if (nextState === 'playing-focused') {
    return { state: nextState, announcement: FOCUS_ENTER_ANNOUNCEMENT };
  }
  if (
    prev.state === 'playing-focused' &&
    (nextState === 'playing-expanded' || nextState === 'loaded-paused')
  ) {
    return { state: nextState, announcement: FOCUS_EXIT_ANNOUNCEMENT };
  }
  return { state: nextState, announcement: '' };
}

export const THEME_SURFACE_COLORS: Readonly<Record<ThemeMode, string>> = {
  dark: '#111318',
  light: '#EEF1F7',
};

export type StudioBanner =
  | {
      readonly kind: 'solution-ready';
      readonly mode: SolverMode;
      readonly moveCount: number;
      readonly solveTimeMs: number;
      readonly isProvablyOptimal: boolean;
      readonly message: string;
    }
  | {
      readonly kind: 'solved';
      readonly mode: SolverMode;
      readonly moveCount: number;
      readonly message: string;
    }
  | {
      readonly kind: 'validation-error';
      readonly message: string;
      readonly code?: ValidationErrorCode | NotationErrorCode;
      readonly isSimulated?: boolean;
    }
  | {
      readonly kind: 'pattern-loaded';
      readonly presetId: ClassicPresetId;
      readonly presetName: string;
      readonly moveCount: number;
      readonly message: string;
    }
  | {
      readonly kind: 'coop-degraded';
      readonly reason?: OptimalUnsupportedReason;
      readonly message: string;
    }
  | {
      readonly kind: 'cancelled';
      readonly mode: SolverMode;
      readonly message: string;
    };

export type CustomInputResult =
  | { readonly ok: true }
  | {
      readonly ok: false;
      readonly error: string;
      readonly code?: ValidationErrorCode | NotationErrorCode;
    };

export interface UseStudioStateOptions {
  readonly playbackController?: PlaybackController;
  readonly solverOrchestrator?: SolverOrchestrator;
  readonly rng?: Rng;
  readonly optimalSoftTimeoutMs?: number;
  readonly enableKeyboardShortcuts?: boolean;
  readonly initialDockOpen?: boolean;
}

export interface StudioState {
  readonly playbackController: PlaybackController;
  readonly playback: PlaybackSnapshot;
  readonly theme: ThemeMode;
  readonly devMode: boolean;
  readonly tourOpen: boolean;
  readonly tourStep: TourStep;
  readonly customDialogOpen: boolean;
  readonly scrambleMenuOpen: boolean;
  readonly headerMoreOpen: boolean;
  readonly mobileSpeedOpen: boolean;
  readonly dockOpen: boolean;
  readonly solverMode: SolverMode;
  readonly wasmTier: WasmTier;
  readonly capabilities: SolverCapabilities;
  readonly isSolving: boolean;
  readonly solveStartedAtMs: number | null;
  readonly activeSolveMode: SolverMode | null;
  readonly solveProgress: SolveProgress | null;
  readonly optimalSlowWarning: boolean;
  readonly optimalTableCached: boolean;
  readonly banner: StudioBanner | null;
  readonly focusState: PlaybackFocusState;
  readonly focusAnnouncement: string;
  readonly enterFocusMode: () => void;
  readonly expandFocusControls: () => void;
  readonly toggleFocusMode: () => void;
  readonly setTheme: (theme: ThemeMode) => void;
  readonly toggleTheme: () => void;
  readonly setDevMode: (enabled: boolean) => void;
  readonly toggleDevMode: () => void;
  readonly setTourStep: (step: TourStep) => void;
  readonly nextTourStep: () => void;
  readonly prevTourStep: () => void;
  readonly dismissTour: () => void;
  readonly replayTour: () => void;
  readonly setCustomDialogOpen: (open: boolean) => void;
  readonly setScrambleMenuOpen: (open: boolean) => void;
  readonly setHeaderMoreOpen: (open: boolean) => void;
  readonly setMobileSpeedOpen: (open: boolean) => void;
  readonly setDockOpen: (open: boolean) => void;
  readonly toggleDock: () => void;
  readonly setSolverMode: (mode: SolverMode) => void;
  readonly setWasmTier: (tier: WasmTier) => void;
  readonly dismissBanner: () => void;
  readonly setBanner: (banner: StudioBanner | null) => void;
  readonly applyManualMove: (move: Move) => void;
  readonly scrambleRandom: () => void;
  readonly scrambleEasy: (length?: number) => void;
  readonly loadClassicPreset: (presetId: ClassicPresetId) => void;
  readonly applyCustomInput: (rawInput: string) => CustomInputResult;
  readonly validateAndInspectFacelets: (facelets: string) => ValidationResult;
  readonly resetToSolved: () => void;
  readonly startSolve: (modeOverride?: SolverMode) => Promise<SolveResult | null>;
  readonly cancelSolve: () => void;
  readonly selectComparisonMode: (mode: SolverMode) => boolean;
  readonly play: () => void;
  readonly pause: () => void;
  readonly togglePlayback: () => void;
  readonly stepForward: () => boolean;
  readonly stepBackward: () => boolean;
  readonly scrubTo: (index: number) => void;
  readonly resetToScramble: () => void;
  readonly setSpeed: (multiplier: number) => void;
}

function readStorage(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Ignore storage access errors in restricted browsing contexts.
  }
}

function readInitialTheme(): ThemeMode {
  const stored = readStorage(STORAGE_KEY_THEME);
  if (stored === 'dark' || stored === 'light') {
    return stored;
  }
  if (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-color-scheme: light)').matches
  ) {
    return 'light';
  }
  return 'dark';
}

function readInitialDevMode(): boolean {
  return readStorage(STORAGE_KEY_DEV_MODE) === 'true';
}

function readInitialTourOpen(): boolean {
  return readStorage(STORAGE_KEY_TOUR_DONE) !== 'true';
}

function isOverlayDockViewport(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(max-width: 1279px)').matches
  );
}

function formatTurnLabel(count: number): string {
  return count === 1 ? 'turn' : 'turns';
}

function buildCoopDegradedBanner(reason?: OptimalUnsupportedReason): StudioBanner {
  const message =
    reason === 'CROSS_ORIGIN_ISOLATION_REQUIRED'
      ? 'Shortest path solver needs cross-origin isolation (COOP/COEP headers). Quick solve remains fully available.'
      : 'Shortest path solver is unavailable in this browser environment. Quick solve remains fully available.';
  return {
    kind: 'coop-degraded',
    ...(reason !== undefined ? { reason } : {}),
    message,
  };
}

function buildSolutionReadyBanner(result: SolveResult): StudioBanner {
  const turns = formatTurnLabel(result.moveCount);
  const message =
    result.mode === 'optimal'
      ? `Found shortest solution in ${String(result.moveCount)} ${turns}.`
      : `Solution ready in ${String(result.moveCount)} ${turns}.`;
  return {
    kind: 'solution-ready',
    mode: result.mode,
    moveCount: result.moveCount,
    solveTimeMs: result.solveTimeMs,
    isProvablyOptimal: result.isProvablyOptimal,
    message,
  };
}

function isSolutionComplete(snapshot: PlaybackSnapshot): boolean {
  return (
    snapshot.solution.length > 0 &&
    snapshot.cursorIndex === snapshot.solution.length &&
    snapshot.isSolved &&
    snapshot.activeAnimation === null &&
    snapshot.status === 'idle'
  );
}

export function useStudioState(options?: UseStudioStateOptions): StudioState {
  const injectedOrchestrator = options?.solverOrchestrator;
  const rng = options?.rng;
  const optimalSoftTimeoutMs = options?.optimalSoftTimeoutMs ?? OPTIMAL_SOFT_TIMEOUT_MS;
  const enableKeyboardShortcuts = options?.enableKeyboardShortcuts ?? true;
  const explicitInitialDockOpen = options?.initialDockOpen;

  const [defaultController] = useState<PlaybackController>(
    () => options?.playbackController ?? new PlaybackController(),
  );
  const playbackController = options?.playbackController ?? defaultController;

  const [capabilities] = useState<SolverCapabilities>(() => {
    if (options?.solverOrchestrator !== undefined) {
      return options.solverOrchestrator.getCapabilities();
    }
    return {
      fast: { supported: true },
      optimal: checkOptimalCapabilities(),
    };
  });

  const [theme, setThemeState] = useState<ThemeMode>(readInitialTheme);
  const [devMode, setDevModeState] = useState<boolean>(readInitialDevMode);
  const [tourOpen, setTourOpen] = useState<boolean>(readInitialTourOpen);
  const [tourStep, setTourStepState] = useState<TourStep>(0);
  const [customDialogOpen, setCustomDialogOpenState] = useState<boolean>(false);
  const [scrambleMenuOpen, setScrambleMenuOpen] = useState<boolean>(false);
  const [headerMoreOpen, setHeaderMoreOpen] = useState<boolean>(false);
  const [mobileSpeedOpen, setMobileSpeedOpen] = useState<boolean>(false);
  const [dockOpen, setDockOpenState] = useState<boolean>(
    () => explicitInitialDockOpen ?? !isOverlayDockViewport(),
  );
  const [focusSlice, setFocusSlice] = useState<FocusModeSlice>(() => {
    const initial = playbackController.getSnapshot();
    const initialState: PlaybackFocusState =
      initial.status === 'playing'
        ? isCompactFocusViewport()
          ? 'playing-focused'
          : 'playing-expanded'
        : initial.solution.length > 0
          ? 'loaded-paused'
          : 'idle';
    return { state: initialState, announcement: '' };
  });
  const [solverMode, setSolverModeState] = useState<SolverMode>('fast');
  const [wasmTier, setWasmTierState] = useState<WasmTier>(
    () => capabilities.optimal.defaultTier,
  );
  const [isSolving, setIsSolving] = useState<boolean>(false);
  const [solveStartedAtMs, setSolveStartedAtMs] = useState<number | null>(null);
  const [activeSolveMode, setActiveSolveMode] = useState<SolverMode | null>(null);
  const [solveProgress, setSolveProgress] = useState<SolveProgress | null>(null);
  const [optimalSlowWarning, setOptimalSlowWarning] = useState<boolean>(false);
  const [optimalTableCached, setOptimalTableCached] = useState<boolean>(
    () => options?.solverOrchestrator?.isOptimalTableCached() ?? false,
  );
  const [banner, setBanner] = useState<StudioBanner | null>(() => {
    if (!capabilities.optimal.supported) {
      return buildCoopDegradedBanner(capabilities.optimal.reason);
    }
    return null;
  });

  const ownedOrchestratorRef = useRef<SolverOrchestrator | null>(null);
  const requestIdRef = useRef<number>(0);
  const isSolvingRef = useRef<boolean>(false);
  const activeSolveModeRef = useRef<SolverMode | null>(null);
  const wasmTierRef = useRef<WasmTier>(wasmTier);
  const softTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prevAtSolutionEndRef = useRef<boolean>(false);
  const prevPlaybackStatusRef = useRef<PlaybackStatus>(
    playbackController.getSnapshot().status,
  );

  const getOrchestrator = useCallback((): SolverOrchestrator => {
    if (injectedOrchestrator !== undefined) {
      return injectedOrchestrator;
    }
    if (ownedOrchestratorRef.current === null) {
      ownedOrchestratorRef.current = new SolverOrchestrator();
    }
    return ownedOrchestratorRef.current;
  }, [injectedOrchestrator]);

  const clearSoftTimeout = useCallback((): void => {
    if (softTimeoutRef.current !== null) {
      clearTimeout(softTimeoutRef.current);
      softTimeoutRef.current = null;
    }
  }, []);

  // Clean up timers and owned orchestrator on unmount (never dispose injected orchestrator).
  useEffect(() => {
    return (): void => {
      requestIdRef.current += 1;
      isSolvingRef.current = false;
      activeSolveModeRef.current = null;
      if (softTimeoutRef.current !== null) {
        clearTimeout(softTimeoutRef.current);
        softTimeoutRef.current = null;
      }
      if (ownedOrchestratorRef.current !== null) {
        ownedOrchestratorRef.current.dispose();
        ownedOrchestratorRef.current = null;
      }
    };
  }, []);

  // Probe IndexedDB asynchronously on mount and tier switch when not using an injected orchestrator.
  useEffect(() => {
    if (injectedOrchestrator !== undefined || !capabilities.optimal.supported) {
      return;
    }
    let cancelled = false;
    const spec = CUBE48OPT_PINNED_TABLES[wasmTier];
    void createIndexedDbTableCache()
      .has(spec.tableName, spec.byteLength)
      .then((cached) => {
        if (!cancelled) {
          setOptimalTableCached(cached);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setOptimalTableCached(false);
        }
      });
    return (): void => {
      cancelled = true;
    };
  }, [wasmTier, capabilities.optimal.supported, injectedOrchestrator]);

  // Sync theme attribute, colorScheme, and theme-color meta tag.
  useEffect(() => {
    if (typeof document === 'undefined') {
      return;
    }
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme;
    const meta = document.head.querySelector('meta[name="theme-color"]');
    if (meta instanceof HTMLMetaElement) {
      meta.setAttribute('content', THEME_SURFACE_COLORS[theme]);
    }
  }, [theme]);

  // Sync prefers-reduced-motion media query to PlaybackController.
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const mediaQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    playbackController.setReducedMotion(mediaQuery.matches);
    const onChange = (event: MediaQueryListEvent): void => {
      playbackController.setReducedMotion(event.matches);
    };
    mediaQuery.addEventListener('change', onChange);
    return (): void => {
      mediaQuery.removeEventListener('change', onChange);
    };
  }, [playbackController]);

  // Reactive PlaybackController snapshot via React 19 useSyncExternalStore.
  const playback = useSyncExternalStore(
    playbackController.subscribe,
    playbackController.getSnapshot,
    playbackController.getSnapshot,
  );

  const closeTransientMenus = useCallback((): void => {
    setScrambleMenuOpen(false);
    setHeaderMoreOpen(false);
    setMobileSpeedOpen(false);
  }, []);

  const dismissStalePlayBanner = useCallback((): void => {
    setBanner((prev) =>
      prev?.kind === 'solution-ready' || prev?.kind === 'pattern-loaded' ? null : prev,
    );
  }, []);

  // Detect playback status transitions for focus mode, transient menus, and solution completion banner.
  useEffect(() => {
    const initialSnapshot = playbackController.getSnapshot();
    prevAtSolutionEndRef.current = isSolutionComplete(initialSnapshot);
    prevPlaybackStatusRef.current = initialSnapshot.status;
    return playbackController.subscribe((snapshot) => {
      const prevStatus = prevPlaybackStatusRef.current;
      prevPlaybackStatusRef.current = snapshot.status;
      if (prevStatus !== 'playing' && snapshot.status === 'playing') {
        const nextFocus: PlaybackFocusState = isCompactFocusViewport()
          ? 'playing-focused'
          : 'playing-expanded';
        setFocusSlice((prev) => transitionFocusSlice(prev, nextFocus));
        closeTransientMenus();
        dismissStalePlayBanner();
      } else if (prevStatus === 'playing' && snapshot.status !== 'playing') {
        const nextFocus: PlaybackFocusState =
          snapshot.solution.length > 0 ? 'loaded-paused' : 'idle';
        setFocusSlice((prev) => transitionFocusSlice(prev, nextFocus));
      } else if (snapshot.status !== 'playing') {
        const nextFocus: PlaybackFocusState =
          snapshot.solution.length > 0 ? 'loaded-paused' : 'idle';
        setFocusSlice((prev) => transitionFocusSlice(prev, nextFocus));
      }
      if (snapshot.solution.length === 0) {
        setMobileSpeedOpen(false);
      }

      const atEnd = isSolutionComplete(snapshot);
      const wasAtEnd = prevAtSolutionEndRef.current;
      prevAtSolutionEndRef.current = atEnd;
      if (atEnd && !wasAtEnd) {
        const mode: SolverMode = snapshot.activeSolverMode ?? 'fast';
        const moveCount = snapshot.solution.length;
        const turns = formatTurnLabel(moveCount);
        setBanner({
          kind: 'solved',
          mode,
          moveCount,
          message:
            mode === 'optimal'
              ? `Solved in ${String(moveCount)} ${turns} · Shortest Path`
              : `Solved in ${String(moveCount)} ${turns} · Quick Path`,
        });
      }
    });
  }, [closeTransientMenus, dismissStalePlayBanner, playbackController]);

  const setTheme = useCallback((nextTheme: ThemeMode): void => {
    setThemeState(nextTheme);
    writeStorage(STORAGE_KEY_THEME, nextTheme);
  }, []);

  const toggleTheme = useCallback((): void => {
    const next: ThemeMode = theme === 'dark' ? 'light' : 'dark';
    setThemeState(next);
    writeStorage(STORAGE_KEY_THEME, next);
  }, [theme]);

  const setDevMode = useCallback((enabled: boolean): void => {
    setDevModeState(enabled);
    writeStorage(STORAGE_KEY_DEV_MODE, enabled ? 'true' : 'false');
  }, []);

  const toggleDevMode = useCallback((): void => {
    const next = !devMode;
    setDevModeState(next);
    writeStorage(STORAGE_KEY_DEV_MODE, next ? 'true' : 'false');
  }, [devMode]);

  const setTourStep = useCallback((step: TourStep): void => {
    setTourStepState(step);
  }, []);

  const nextTourStep = useCallback((): void => {
    setTourStepState((prev) => {
      if (prev === 0) {
        return 1;
      }
      return 2;
    });
  }, []);

  const prevTourStep = useCallback((): void => {
    setTourStepState((prev) => {
      if (prev === 2) {
        return 1;
      }
      return 0;
    });
  }, []);

  const dismissTour = useCallback((): void => {
    setTourOpen(false);
    writeStorage(STORAGE_KEY_TOUR_DONE, 'true');
  }, []);

  const enterFocusMode = useCallback((): void => {
    if (playbackController.getSnapshot().status !== 'playing') {
      return;
    }
    setFocusSlice((prev) => transitionFocusSlice(prev, 'playing-focused'));
  }, [playbackController]);

  const expandFocusControls = useCallback((): void => {
    setFocusSlice((prev) =>
      prev.state === 'playing-focused'
        ? transitionFocusSlice(prev, 'playing-expanded')
        : prev,
    );
  }, []);

  const toggleFocusMode = useCallback((): void => {
    if (playbackController.getSnapshot().status !== 'playing') {
      return;
    }
    setFocusSlice((prev) =>
      transitionFocusSlice(
        prev,
        prev.state === 'playing-focused' ? 'playing-expanded' : 'playing-focused',
      ),
    );
  }, [playbackController]);

  const setCustomDialogOpen = useCallback(
    (open: boolean): void => {
      setCustomDialogOpenState(open);
      if (open) {
        closeTransientMenus();
        expandFocusControls();
      }
    },
    [closeTransientMenus, expandFocusControls],
  );

  const setDockOpen = useCallback(
    (open: boolean): void => {
      setDockOpenState(open);
      if (open) {
        closeTransientMenus();
        expandFocusControls();
      }
    },
    [closeTransientMenus, expandFocusControls],
  );

  const replayTour = useCallback((): void => {
    setTourStepState(0);
    setTourOpen(true);
    closeTransientMenus();
    expandFocusControls();
  }, [closeTransientMenus, expandFocusControls]);

  const toggleDock = useCallback((): void => {
    const next = !dockOpen;
    setDockOpenState(next);
    if (next) {
      closeTransientMenus();
      expandFocusControls();
    }
  }, [closeTransientMenus, dockOpen, expandFocusControls]);

  const setSolverMode = useCallback(
    (mode: SolverMode): void => {
      if (mode === 'optimal' && !capabilities.optimal.supported) {
        setSolverModeState('fast');
        setBanner(buildCoopDegradedBanner(capabilities.optimal.reason));
        return;
      }
      setSolverModeState(mode);
    },
    [capabilities.optimal.reason, capabilities.optimal.supported],
  );

  const setWasmTier = useCallback((tier: WasmTier): void => {
    wasmTierRef.current = tier;
    setWasmTierState(tier);
  }, []);

  const dismissBanner = useCallback((): void => {
    setBanner(null);
  }, []);

  const invalidateActiveSolve = useCallback((): void => {
    const hadActiveSolve = isSolvingRef.current;
    const prevActiveMode = activeSolveModeRef.current;
    requestIdRef.current += 1;
    isSolvingRef.current = false;
    activeSolveModeRef.current = null;
    clearSoftTimeout();
    if (hadActiveSolve) {
      const orchestrator = getOrchestrator();
      orchestrator.cancelActiveSolve();
      if (prevActiveMode === 'optimal') {
        const cacheState = orchestrator.getOptimalTableCacheState(wasmTierRef.current);
        if (cacheState !== null) {
          setOptimalTableCached(cacheState);
        }
      }
      setIsSolving(false);
      setSolveStartedAtMs(null);
      setActiveSolveMode(null);
      setSolveProgress(null);
      setOptimalSlowWarning(false);
    }
  }, [clearSoftTimeout, getOrchestrator]);

  const applyManualMove = useCallback(
    (move: Move): void => {
      closeTransientMenus();
      invalidateActiveSolve();
      playbackController.enqueueMove(move);
    },
    [closeTransientMenus, invalidateActiveSolve, playbackController],
  );

  const scrambleRandom = useCallback((): void => {
    let cube = generateRandomStateCube(rng);
    for (let attempt = 0; attempt < 7 && isSolved(cube); attempt += 1) {
      cube = generateRandomStateCube(rng);
    }
    closeTransientMenus();
    invalidateActiveSolve();
    playbackController.setScramble(toFacelets(cube));
    setBanner(null);
  }, [closeTransientMenus, invalidateActiveSolve, playbackController, rng]);

  const scrambleEasy = useCallback(
    (length?: number): void => {
      const easy = generateEasyScramble(length, rng);
      closeTransientMenus();
      invalidateActiveSolve();
      playbackController.applyScramble(easy.moves, {
        animate: false,
        fromSolved: true,
      });
      setBanner(null);
    },
    [closeTransientMenus, invalidateActiveSolve, playbackController, rng],
  );

  const loadClassicPreset = useCallback(
    (presetId: ClassicPresetId): void => {
      const presetCube = createClassicPresetCube(presetId);
      closeTransientMenus();
      invalidateActiveSolve();
      playbackController.applyScramble(presetCube.moves, {
        animate: false,
        fromSolved: true,
      });
      const turns = formatTurnLabel(presetCube.moves.length);
      setBanner({
        kind: 'pattern-loaded',
        presetId,
        presetName: presetCube.preset.name,
        moveCount: presetCube.moves.length,
        message: `Loaded ${presetCube.preset.name} pattern (${String(presetCube.moves.length)} ${turns}).`,
      });
    },
    [closeTransientMenus, invalidateActiveSolve, playbackController],
  );

  const applyCustomInput = useCallback(
    (rawInput: string): CustomInputResult => {
      const trimmed = rawInput.trim();
      if (trimmed.length === 0) {
        return {
          ok: false,
          error: 'Enter moves or a 54-character facelet string.',
        };
      }

      if (trimmed.length === 54 && !/\s/.test(trimmed)) {
        const validation = validateFacelets(trimmed);
        if (!validation.valid) {
          return {
            ok: false,
            error:
              validation.error ??
              "This cube layout can't be solved without taking stickers off.",
            ...(validation.code !== undefined ? { code: validation.code } : {}),
          };
        }
        closeTransientMenus();
        invalidateActiveSolve();
        playbackController.setScramble(trimmed);
        setBanner(null);
        return { ok: true };
      }

      try {
        const moves = parseMoves(trimmed);
        closeTransientMenus();
        invalidateActiveSolve();
        playbackController.applyScramble(moves, {
          animate: false,
          fromSolved: true,
        });
        setBanner(null);
        return { ok: true };
      } catch (err: unknown) {
        if (err instanceof NotationError) {
          return {
            ok: false,
            error: err.message,
            code: err.code,
          };
        }
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Unable to parse custom input.',
        };
      }
    },
    [closeTransientMenus, invalidateActiveSolve, playbackController],
  );

  const validateAndInspectFacelets = useCallback(
    (facelets: string): ValidationResult => validateFacelets(facelets),
    [],
  );

  const resetToSolved = useCallback((): void => {
    closeTransientMenus();
    invalidateActiveSolve();
    playbackController.resetToSolved();
    setBanner(null);
  }, [closeTransientMenus, invalidateActiveSolve, playbackController]);

  const cancelSolve = useCallback((): void => {
    const cancelledMode = activeSolveModeRef.current;
    if (!isSolvingRef.current || cancelledMode === null) {
      return;
    }
    invalidateActiveSolve();
    setBanner({
      kind: 'cancelled',
      mode: cancelledMode,
      message:
        cancelledMode === 'optimal'
          ? 'Shortest path search cancelled.'
          : 'Quick solve cancelled.',
    });
  }, [invalidateActiveSolve]);

  const startSolve = useCallback(
    async (modeOverride?: SolverMode): Promise<SolveResult | null> => {
      const targetMode = modeOverride ?? solverMode;
      if (targetMode === 'optimal' && !capabilities.optimal.supported) {
        setSolverModeState('fast');
        setBanner(buildCoopDegradedBanner(capabilities.optimal.reason));
        return null;
      }

      const snapshot = playbackController.getSnapshot();
      // When a solution is already loaded, re-solve the scrambleSnapshot so loadSolution
      // and comparisonCache remain bound to the same scramble regardless of cursorIndex.
      const targetFacelets =
        snapshot.solution.length > 0 ? snapshot.scrambleSnapshot : snapshot.facelets;
      if (targetFacelets === SOLVED_FACELETS) {
        return null;
      }

      setSolverModeState(targetMode);
      closeTransientMenus();

      const requestId = requestIdRef.current + 1;
      requestIdRef.current = requestId;
      clearSoftTimeout();

      isSolvingRef.current = true;
      activeSolveModeRef.current = targetMode;
      setIsSolving(true);
      setSolveStartedAtMs(performance.now());
      setActiveSolveMode(targetMode);
      setSolveProgress(null);
      setOptimalSlowWarning(false);

      if (targetMode === 'optimal') {
        softTimeoutRef.current = setTimeout(() => {
          if (requestIdRef.current === requestId && isSolvingRef.current) {
            setOptimalSlowWarning(true);
          }
        }, optimalSoftTimeoutMs);
      }

      const solveTier = wasmTier;
      const orchestrator = getOrchestrator();
      try {
        // Strict anti-cheat boundary: pass ONLY the 54-char FaceletString.
        const result = await orchestrator.solve(targetMode, targetFacelets, {
          ...(targetMode === 'optimal' ? { wasmTier: solveTier } : {}),
          onProgress: (progress) => {
            if (requestIdRef.current !== requestId) {
              return;
            }
            if (targetMode === 'optimal' && wasmTierRef.current === solveTier) {
              const cacheState = orchestrator.getOptimalTableCacheState(solveTier);
              if (cacheState !== null) {
                setOptimalTableCached(cacheState);
              }
            }
            setSolveProgress(progress);
          },
        });

        if (requestIdRef.current !== requestId) {
          return null;
        }

        clearSoftTimeout();
        isSolvingRef.current = false;
        activeSolveModeRef.current = null;
        setIsSolving(false);
        setSolveStartedAtMs(null);
        setActiveSolveMode(null);
        setSolveProgress(null);
        setOptimalSlowWarning(false);
        if (targetMode === 'optimal' && wasmTierRef.current === solveTier) {
          const cacheState = orchestrator.getOptimalTableCacheState(solveTier);
          if (cacheState !== null) {
            setOptimalTableCached(cacheState);
          }
        }

        const currentSnap = playbackController.getSnapshot();
        const currentTarget =
          currentSnap.solution.length > 0
            ? currentSnap.scrambleSnapshot
            : currentSnap.facelets;
        const hasPendingCubeMutation =
          currentSnap.activeAnimation !== null &&
          (currentSnap.activeAnimation.source === 'manual' ||
            currentSnap.activeAnimation.source === 'scramble');
        if (currentTarget !== targetFacelets || hasPendingCubeMutation) {
          return null;
        }

        playbackController.loadSolution(result, { autoPlay: false });
        if (targetMode === 'optimal' && wasmTierRef.current === solveTier) {
          const postLoadCacheState = orchestrator.getOptimalTableCacheState(solveTier);
          if (postLoadCacheState !== null) {
            setOptimalTableCached(postLoadCacheState);
          }
        }
        setBanner(buildSolutionReadyBanner(result));
        return result;
      } catch (err: unknown) {
        if (requestIdRef.current !== requestId) {
          return null;
        }

        clearSoftTimeout();
        isSolvingRef.current = false;
        activeSolveModeRef.current = null;
        setIsSolving(false);
        setSolveStartedAtMs(null);
        setActiveSolveMode(null);
        setSolveProgress(null);
        setOptimalSlowWarning(false);
        if (targetMode === 'optimal' && wasmTierRef.current === solveTier) {
          const cacheState = orchestrator.getOptimalTableCacheState(solveTier);
          if (cacheState !== null) {
            setOptimalTableCached(cacheState);
          }
        }

        if (isAbortError(err)) {
          setBanner({
            kind: 'cancelled',
            mode: targetMode,
            message:
              targetMode === 'optimal'
                ? 'Shortest path search cancelled.'
                : 'Quick solve cancelled.',
          });
          return null;
        }

        setBanner({
          kind: 'validation-error',
          message:
            err instanceof Error ? err.message : 'Unable to solve the current cube state.',
        });
        return null;
      }
    },
    [
      capabilities.optimal.reason,
      capabilities.optimal.supported,
      clearSoftTimeout,
      closeTransientMenus,
      getOrchestrator,
      optimalSoftTimeoutMs,
      playbackController,
      solverMode,
      wasmTier,
    ],
  );

  const selectComparisonMode = useCallback(
    (mode: SolverMode): boolean => {
      const loaded = playbackController.selectSolverResult(mode, { autoPlay: false });
      if (loaded) {
        closeTransientMenus();
        setSolverModeState(mode);
      }
      return loaded;
    },
    [closeTransientMenus, playbackController],
  );

  const play = useCallback((): void => {
    playbackController.play();
    if (playbackController.getSnapshot().status === 'playing') {
      closeTransientMenus();
      dismissStalePlayBanner();
    }
  }, [closeTransientMenus, dismissStalePlayBanner, playbackController]);

  const pause = useCallback((): void => {
    playbackController.pause();
  }, [playbackController]);

  const togglePlayback = useCallback((): void => {
    if (playbackController.getSnapshot().status === 'playing') {
      playbackController.pause();
    } else {
      playbackController.play();
      if (playbackController.getSnapshot().status === 'playing') {
        closeTransientMenus();
        dismissStalePlayBanner();
      }
    }
  }, [closeTransientMenus, dismissStalePlayBanner, playbackController]);

  const stepForward = useCallback(
    (): boolean => playbackController.stepForward(),
    [playbackController],
  );

  const stepBackward = useCallback(
    (): boolean => playbackController.stepBackward(),
    [playbackController],
  );

  const scrubTo = useCallback(
    (index: number): void => {
      playbackController.scrubTo(index);
    },
    [playbackController],
  );

  const resetToScramble = useCallback((): void => {
    playbackController.resetToScramble();
  }, [playbackController]);

  const setSpeed = useCallback(
    (multiplier: number): void => {
      playbackController.setSpeed(multiplier);
    },
    [playbackController],
  );

  // Sync keyboard context and action handler into refs via effects (React 19 strict ref discipline).
  const keyboardContextRef = useRef<KeyboardContext>({
    devMode,
    modalOpen: customDialogOpen,
    tourOpen,
  });

  useEffect(() => {
    keyboardContextRef.current = {
      devMode,
      modalOpen: customDialogOpen,
      tourOpen,
    };
  }, [customDialogOpen, devMode, tourOpen]);

  const keyboardHandlerRef = useRef<(action: KeyboardAction) => void>(() => {});

  useEffect(() => {
    keyboardHandlerRef.current = (action: KeyboardAction): void => {
      switch (action.type) {
        case 'escape':
          if (customDialogOpen) {
            setCustomDialogOpen(false);
          } else if (tourOpen) {
            dismissTour();
          } else if (isSolvingRef.current) {
            cancelSolve();
          } else if (focusSlice.state === 'playing-focused') {
            expandFocusControls();
          } else if (scrambleMenuOpen) {
            setScrambleMenuOpen(false);
          } else if (headerMoreOpen) {
            setHeaderMoreOpen(false);
          } else if (mobileSpeedOpen) {
            setMobileSpeedOpen(false);
          } else if (dockOpen && isOverlayDockViewport()) {
            setDockOpen(false);
          } else if (banner !== null) {
            setBanner(null);
          }
          return;
        case 'turn':
          if (!isSolvingRef.current) {
            applyManualMove(action.move);
          }
          return;
        case 'toggle-playback':
          if (!isSolvingRef.current) {
            togglePlayback();
          }
          return;
        case 'step-backward':
          if (!isSolvingRef.current) {
            stepBackward();
          }
          return;
        case 'step-forward':
          if (!isSolvingRef.current) {
            stepForward();
          }
          return;
        default: {
          const _exhaustive: never = action;
          throw new Error(`Unhandled keyboard action: ${String(_exhaustive)}`);
        }
      }
    };
  }, [
    applyManualMove,
    banner,
    cancelSolve,
    customDialogOpen,
    dismissTour,
    dockOpen,
    expandFocusControls,
    focusSlice.state,
    headerMoreOpen,
    mobileSpeedOpen,
    scrambleMenuOpen,
    setCustomDialogOpen,
    setDockOpen,
    stepBackward,
    stepForward,
    togglePlayback,
    tourOpen,
  ]);

  useEffect(() => {
    if (!enableKeyboardShortcuts || typeof window === 'undefined') {
      return;
    }
    return attachKeyboardShortcuts(
      window,
      () => keyboardContextRef.current,
      (action) => {
        keyboardHandlerRef.current(action);
      },
    );
  }, [enableKeyboardShortcuts]);

  return {
    playbackController,
    playback,
    theme,
    devMode,
    tourOpen,
    tourStep,
    customDialogOpen,
    scrambleMenuOpen,
    headerMoreOpen,
    mobileSpeedOpen,
    dockOpen,
    solverMode,
    wasmTier,
    capabilities,
    isSolving,
    solveStartedAtMs,
    activeSolveMode,
    solveProgress,
    optimalSlowWarning,
    optimalTableCached,
    banner,
    focusState: focusSlice.state,
    focusAnnouncement: focusSlice.announcement,
    enterFocusMode,
    expandFocusControls,
    toggleFocusMode,
    setTheme,
    toggleTheme,
    setDevMode,
    toggleDevMode,
    setTourStep,
    nextTourStep,
    prevTourStep,
    dismissTour,
    replayTour,
    setCustomDialogOpen,
    setScrambleMenuOpen,
    setHeaderMoreOpen,
    setMobileSpeedOpen,
    setDockOpen,
    toggleDock,
    setSolverMode,
    setWasmTier,
    dismissBanner,
    setBanner,
    applyManualMove,
    scrambleRandom,
    scrambleEasy,
    loadClassicPreset,
    applyCustomInput,
    validateAndInspectFacelets,
    resetToSolved,
    startSolve,
    cancelSolve,
    selectComparisonMode,
    play,
    pause,
    togglePlayback,
    stepForward,
    stepBackward,
    scrubTo,
    resetToScramble,
    setSpeed,
  };
}

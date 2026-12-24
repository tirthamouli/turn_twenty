import { describe, expect, expectTypeOf, it, vi } from 'vitest';
import {
  ALL_MOVES,
  applyMove,
  applyMoves,
  cloneCube,
  createSolvedCube,
  cubiesEqual,
  FaceletError,
  fromFacelets,
  invertMove,
  invertMoves,
  isSolved,
  NotationError,
  SOLVED_FACELETS,
  toFacelets,
} from '../src/core';
import type {
  CubieState,
  FaceletString,
  Move,
  SolveResult,
  SolverMode,
  ValidationErrorCode,
} from '../src/core';
import {
  BASE_QUARTER_TURN_MS,
  createPlaybackController,
  DEFAULT_SPEED_MULTIPLIER,
  DOUBLE_TURN_MULTIPLIER,
  evaluateEasing,
  getMoveDurationMs,
  getQuarterTurnDurationMs,
  isDoubleTurn,
  isInstantSpeed,
  isLinearEasing,
  LINEAR_EASING_THRESHOLD,
  MAX_FINITE_SPEED_MULTIPLIER,
  MIN_SPEED_MULTIPLIER,
  normalizeSpeedMultiplier,
  PlaybackController,
  rescaleActiveAnimationDuration,
  SPEED_PRESETS,
} from '../src/playback';
import type {
  ActiveAnimation,
  ApplyScrambleOptions,
  LoadSolutionOptions,
  MoveSource,
  PlaybackControllerOptions,
  PlaybackListener,
  PlaybackSnapshot,
  PlaybackState,
  PlaybackStatus,
  QueuedMove,
  RescaledAnimationTiming,
  SpeedPreset,
} from '../src/playback';

const DOUBLE_MOVES: readonly Move[] = ['U2', 'D2', 'L2', 'R2', 'F2', 'B2'];
const QUARTER_MOVES: readonly Move[] = ALL_MOVES.filter(
  (move) => !DOUBLE_MOVES.includes(move),
);

function unsafeMove(token: string): Move {
  return token as Move;
}

function assertDefined<T>(value: T | null | undefined, label: string): T {
  if (value === null || value === undefined) {
    throw new Error(`Expected ${label} to be defined`);
  }
  return value;
}

function expectPositiveZero(value: number): void {
  expect(Object.is(value, 0)).toBe(true);
}

function expectFaceletErrorCode(fn: () => void, expectedCode: ValidationErrorCode): void {
  let caught: unknown;
  try {
    fn();
  } catch (err: unknown) {
    caught = err;
  }
  expect(caught).toBeInstanceOf(FaceletError);
  if (!(caught instanceof FaceletError)) {
    throw new Error('Expected FaceletError');
  }
  expect(caught.code).toBe(expectedCode);
}

function createTwistedCornerCube(): CubieState {
  const twisted = cloneCube(createSolvedCube());
  twisted.co[0] = 1;
  return twisted;
}

function makeSolveResult(
  mode: SolverMode,
  moves: readonly Move[],
  solveTimeMs = 12,
): SolveResult {
  return {
    mode,
    moves,
    moveCount: moves.length,
    solveTimeMs,
    isProvablyOptimal: mode === 'optimal',
  };
}

// A 5-move scramble with both quarter and double turns so tests exercise both durations.
const SAMPLE_SCRAMBLE_MOVES: readonly Move[] = ['R', 'U', 'F2', "L'", 'D'];
const SAMPLE_OPTIMAL_SOLUTION: readonly Move[] = invertMoves(SAMPLE_SCRAMBLE_MOVES);
// Distinct valid solution (prefix R R' cancels to identity, then optimal inverse = 7 moves).
const SAMPLE_FAST_SOLUTION: readonly Move[] = ['R', "R'", ...SAMPLE_OPTIMAL_SOLUTION];

describe('T1: Speed Mapping, Double Turns, Easing & Reduced Motion (src/playback/speed.ts)', () => {
  it('exposes canonical speed constants and preset table matching duration helpers', () => {
    expect(BASE_QUARTER_TURN_MS).toBe(300);
    expect(DOUBLE_TURN_MULTIPLIER).toBe(1.35);
    expect(MIN_SPEED_MULTIPLIER).toBe(0.25);
    expect(MAX_FINITE_SPEED_MULTIPLIER).toBe(10);
    expect(LINEAR_EASING_THRESHOLD).toBe(5);
    expect(DEFAULT_SPEED_MULTIPLIER).toBe(1);

    expect(SPEED_PRESETS).toHaveLength(6);
    expect(SPEED_PRESETS).toEqual([
      { label: '0.25x', multiplier: 0.25, quarterTurnMs: 1200, doubleTurnMs: 1620 },
      { label: '1x', multiplier: 1, quarterTurnMs: 300, doubleTurnMs: 405 },
      { label: '2x', multiplier: 2, quarterTurnMs: 150, doubleTurnMs: 202.5 },
      { label: '5x', multiplier: 5, quarterTurnMs: 60, doubleTurnMs: 81 },
      { label: '10x', multiplier: 10, quarterTurnMs: 30, doubleTurnMs: 40.5 },
      {
        label: 'Instant',
        multiplier: Number.POSITIVE_INFINITY,
        quarterTurnMs: 0,
        doubleTurnMs: 0,
      },
    ]);

    for (const preset of SPEED_PRESETS) {
      expectTypeOf(preset).toExtend<SpeedPreset>();
      const quarter = getQuarterTurnDurationMs(preset.multiplier);
      const quarterFromMove = getMoveDurationMs('R', preset.multiplier);
      const doubleFromMove = getMoveDurationMs('R2', preset.multiplier);

      expect(quarter).toBe(preset.quarterTurnMs);
      expect(quarterFromMove).toBe(preset.quarterTurnMs);
      expect(doubleFromMove).toBe(preset.doubleTurnMs);

      if (preset.quarterTurnMs === 0) {
        expectPositiveZero(quarter);
        expectPositiveZero(quarterFromMove);
        expectPositiveZero(doubleFromMove);
      }
    }
  });

  it('computes exact quarter-turn durations across all presets and all 12 quarter moves', () => {
    expect(QUARTER_MOVES).toHaveLength(12);
    const expectedBySpeed: readonly (readonly [number, number])[] = [
      [0.25, 1200],
      [1, 300],
      [2, 150],
      [5, 60],
      [10, 30],
      [Number.POSITIVE_INFINITY, 0],
    ];

    for (const [speed, expectedMs] of expectedBySpeed) {
      const base = getQuarterTurnDurationMs(speed);
      expect(base).toBe(expectedMs);
      if (expectedMs === 0) {
        expectPositiveZero(base);
      }

      for (const move of QUARTER_MOVES) {
        expect(isDoubleTurn(move)).toBe(false);
        const duration = getMoveDurationMs(move, speed);
        expect(duration).toBe(expectedMs);
        if (expectedMs === 0) {
          expectPositiveZero(duration);
        }
      }
    }
  });

  it('applies exact 1.35x double-turn multiplier (never 2.0x) to all 6 double moves', () => {
    expect(DOUBLE_MOVES).toHaveLength(6);
    const expectedBySpeed: readonly (readonly [number, number])[] = [
      [0.25, 1620],
      [1, 405],
      [2, 202.5],
      [5, 81],
      [10, 40.5],
      [Number.POSITIVE_INFINITY, 0],
    ];

    for (const move of DOUBLE_MOVES) {
      expect(isDoubleTurn(move)).toBe(true);
      expect(getMoveDurationMs(move, 1)).toBe(405);
      expect(getMoveDurationMs(move, 1)).not.toBe(600);

      for (const [speed, expectedMs] of expectedBySpeed) {
        const duration = getMoveDurationMs(move, speed);
        expect(duration).toBe(expectedMs);
        if (expectedMs === 0) {
          expectPositiveZero(duration);
        }
      }
    }
  });

  it('switches to linear easing strictly above 5x (5 -> false, 5.01 -> true)', () => {
    expect(isLinearEasing(0.25)).toBe(false);
    expect(isLinearEasing(1)).toBe(false);
    expect(isLinearEasing(2)).toBe(false);
    expect(isLinearEasing(4.99)).toBe(false);
    expect(isLinearEasing(5)).toBe(false);

    expect(isLinearEasing(5.01)).toBe(true);
    expect(isLinearEasing(10)).toBe(true);
    expect(isLinearEasing(Number.POSITIVE_INFINITY)).toBe(true);
  });

  it('forces exact positive 0ms under reducedMotion=true for all finite speeds and move types', () => {
    const speeds: readonly number[] = [0.25, 1, 2, 5, 10, Number.POSITIVE_INFINITY];
    for (const speed of speeds) {
      expect(isInstantSpeed(speed, true)).toBe(true);
      expectPositiveZero(getQuarterTurnDurationMs(speed, true));
      for (const move of ALL_MOVES) {
        expectPositiveZero(getMoveDurationMs(move, speed, true));
      }
    }

    expect(isInstantSpeed(1, false)).toBe(false);
    expect(isInstantSpeed(10, false)).toBe(false);
    expect(isInstantSpeed(Number.POSITIVE_INFINITY, false)).toBe(true);
  });

  it('handles continuous speeds, clamps out-of-range finite positive speeds, and rejects invalid inputs', () => {
    expect(normalizeSpeedMultiplier(0.5)).toBe(0.5);
    expect(getQuarterTurnDurationMs(0.5)).toBe(600);
    expect(getQuarterTurnDurationMs(3)).toBe(100);
    expect(getQuarterTurnDurationMs(4)).toBe(75);
    expect(getMoveDurationMs('U2', 3)).toBeCloseTo(135, 10);

    // Clamping finite positive speeds to [0.25, 10]
    expect(normalizeSpeedMultiplier(0.01)).toBe(0.25);
    expect(normalizeSpeedMultiplier(0.1)).toBe(0.25);
    expect(getQuarterTurnDurationMs(0.05)).toBe(1200);

    expect(normalizeSpeedMultiplier(10.5)).toBe(10);
    expect(normalizeSpeedMultiplier(999)).toBe(10);
    expect(getQuarterTurnDurationMs(50)).toBe(30);
    expect(normalizeSpeedMultiplier(Number.POSITIVE_INFINITY)).toBe(Number.POSITIVE_INFINITY);

    // Invalid speeds throw RangeError across all speed functions
    const invalidSpeeds: readonly number[] = [
      0,
      -0,
      -0.25,
      -1,
      Number.NEGATIVE_INFINITY,
      Number.NaN,
    ];
    for (const bad of invalidSpeeds) {
      expect(() => normalizeSpeedMultiplier(bad)).toThrow(RangeError);
      expect(() => isInstantSpeed(bad)).toThrow(RangeError);
      expect(() => isInstantSpeed(bad, true)).toThrow(RangeError);
      expect(() => isLinearEasing(bad)).toThrow(RangeError);
      expect(() => getQuarterTurnDurationMs(bad)).toThrow(RangeError);
      expect(() => getQuarterTurnDurationMs(bad, true)).toThrow(RangeError);
      expect(() => getMoveDurationMs('R', bad)).toThrow(RangeError);
    }

    // Invalid move tokens throw NotationError
    const invalidMoves: readonly string[] = ['', 'X', 'R3', 'r', 'u', 'U2 ', 'M', 'Fw'];
    for (const bad of invalidMoves) {
      expect(() => isDoubleTurn(unsafeMove(bad))).toThrow(NotationError);
      expect(() => getMoveDurationMs(unsafeMove(bad), 1)).toThrow(NotationError);
    }
  });

  it('evaluates linear and cubic ease-in-out curves with clamped endpoints and monotonicity', () => {
    // Endpoints & midpoint
    expectPositiveZero(evaluateEasing(0, true));
    expectPositiveZero(evaluateEasing(0, false));
    expectPositiveZero(evaluateEasing(-0, true));
    expectPositiveZero(evaluateEasing(-0, false));
    expectPositiveZero(evaluateEasing(-0.5, true));
    expectPositiveZero(evaluateEasing(-0.5, false));

    expect(evaluateEasing(0.5, true)).toBe(0.5);
    expect(evaluateEasing(0.5, false)).toBe(0.5);
    expect(evaluateEasing(1, true)).toBe(1);
    expect(evaluateEasing(1, false)).toBe(1);
    expect(evaluateEasing(1.5, true)).toBe(1);
    expect(evaluateEasing(1.5, false)).toBe(1);

    // Linear vs ease-in-out cubic at t = 0.25 and t = 0.75
    expect(evaluateEasing(0.25, true)).toBe(0.25);
    expect(evaluateEasing(0.75, true)).toBe(0.75);
    expect(evaluateEasing(0.25, false)).toBeCloseTo(0.0625, 10);
    expect(evaluateEasing(0.75, false)).toBeCloseTo(0.9375, 10);
    expect(evaluateEasing(0.25, false)).toBeLessThan(evaluateEasing(0.25, true));
    expect(evaluateEasing(0.75, false)).toBeGreaterThan(evaluateEasing(0.75, true));

    // Monotonicity across [0, 1]
    let prevLinear = -1;
    let prevCubic = -1;
    for (let i = 0; i <= 20; i += 1) {
      const t = i / 20;
      const lin = evaluateEasing(t, true);
      const cub = evaluateEasing(t, false);
      expect(lin).toBeGreaterThanOrEqual(prevLinear);
      expect(cub).toBeGreaterThanOrEqual(prevCubic);
      prevLinear = lin;
      prevCubic = cub;
    }
  });

  it('rescales active animation timing proportionally across speed changes and 0ms transitions', () => {
    const spedUp = rescaleActiveAnimationDuration(150, 300, 150);
    expectTypeOf(spedUp).toExtend<RescaledAnimationTiming>();
    expect(spedUp).toEqual({ elapsedMs: 75, durationMs: 150, remainingMs: 75 });

    const slowedDown = rescaleActiveAnimationDuration(75, 150, 1200);
    expect(slowedDown).toEqual({ elapsedMs: 600, durationMs: 1200, remainingMs: 600 });

    const instant = rescaleActiveAnimationDuration(150, 300, 0);
    expectPositiveZero(instant.elapsedMs);
    expectPositiveZero(instant.durationMs);
    expectPositiveZero(instant.remainingMs);

    const negativeNew = rescaleActiveAnimationDuration(100, 300, -10);
    expectPositiveZero(negativeNew.elapsedMs);
    expectPositiveZero(negativeNew.durationMs);
    expectPositiveZero(negativeNew.remainingMs);

    const fromZeroElapsed = rescaleActiveAnimationDuration(-0, 300, 150);
    expectPositiveZero(fromZeroElapsed.elapsedMs);
    expect(fromZeroElapsed.durationMs).toBe(150);
    expect(fromZeroElapsed.remainingMs).toBe(150);

    const clampedOver = rescaleActiveAnimationDuration(500, 300, 150);
    expect(clampedOver.elapsedMs).toBe(150);
    expect(clampedOver.durationMs).toBe(150);
    expectPositiveZero(clampedOver.remainingMs);

    const fromZeroOld = rescaleActiveAnimationDuration(0, 0, 150);
    expect(fromZeroOld.elapsedMs).toBe(150);
    expect(fromZeroOld.durationMs).toBe(150);
    expectPositiveZero(fromZeroOld.remainingMs);
  });
});

describe('T2: Serialized Animation Queue & Manual Move Execution', () => {
  it('initializes with default solved state and supports createPlaybackController options', () => {
    const options: PlaybackControllerOptions = {
      speedMultiplier: 2,
      reducedMotion: false,
    };
    const controller = createPlaybackController(options);
    expect(controller).toBeInstanceOf(PlaybackController);

    const snap = controller.getSnapshot();
    expectTypeOf(snap).toExtend<PlaybackSnapshot>();
    expectTypeOf(snap).toExtend<PlaybackState>();
    expect(snap.facelets).toBe(SOLVED_FACELETS);
    expect(snap.scrambleSnapshot).toBe(SOLVED_FACELETS);
    expect(snap.isSolved).toBe(true);
    expect(snap.status).toBe('idle');
    expect(snap.speedMultiplier).toBe(2);
    expect(snap.reducedMotion).toBe(false);
    expect(snap.solution).toEqual([]);
    expect(snap.cursorIndex).toBe(0);
    expect(snap.activeSolverMode).toBeNull();
    expect(snap.comparisonCache).toEqual({});
    expect(snap.activeAnimation).toBeNull();
    expect(snap.queue).toEqual([]);
    expect(snap.rehydrateVersion).toBe(0);

    expect(() => createPlaybackController({ speedMultiplier: 0 })).toThrow(RangeError);
    expect(() => createPlaybackController({ speedMultiplier: -2 })).toThrow(RangeError);
    expect(() => createPlaybackController({ speedMultiplier: Number.NaN })).toThrow(RangeError);
  });

  it('serializes 10 rapid manual moves strictly 1 activeAnimation at a time with monotonic IDs', () => {
    const controller = new PlaybackController();
    const rapidMoves: readonly Move[] = ['R', 'R', 'U', 'R', 'R', 'F2', "L'", 'D', 'B2', "U'"];

    for (const move of rapidMoves) {
      controller.enqueueMove(move);
    }

    const initial = controller.getSnapshot();
    const firstActive = assertDefined(initial.activeAnimation, 'first activeAnimation');
    expect(firstActive.move).toBe('R');
    expect(firstActive.source).toBe('manual');
    expect(firstActive.solutionIndex).toBeNull();
    expect(firstActive.durationMs).toBe(300);
    expectPositiveZero(firstActive.elapsedMs);
    expectPositiveZero(firstActive.progress);
    expectPositiveZero(firstActive.easedProgress);
    expect(firstActive.linearEasing).toBe(false);

    // 1 active + 9 queued = 10 total; cubeState has not committed move 0 yet
    expect(initial.queue).toHaveLength(9);
    expect(initial.isSolved).toBe(true);
    expect(cubiesEqual(initial.cubeState, createSolvedCube())).toBe(true);

    const seenIds: number[] = [];
    const committed: Move[] = [];

    for (let i = 0; i < rapidMoves.length; i += 1) {
      const beforeSnap = controller.getSnapshot();
      const active = assertDefined(beforeSnap.activeAnimation, `activeAnimation at step ${String(i)}`);
      expectTypeOf(active).toExtend<ActiveAnimation>();
      expect(active.move).toBe(rapidMoves[i]);
      expect(beforeSnap.queue).toHaveLength(rapidMoves.length - 1 - i);
      seenIds.push(active.id);

      const completedMove = controller.completeActiveAnimation();
      expect(completedMove).toBe(rapidMoves[i]);
      if (completedMove !== null) {
        committed.push(completedMove);
      }

      const afterSnap = controller.getSnapshot();
      const expectedCube = applyMoves(createSolvedCube(), rapidMoves.slice(0, i + 1));
      expect(cubiesEqual(afterSnap.cubeState, expectedCube)).toBe(true);
      expect(afterSnap.facelets).toBe(toFacelets(expectedCube));
      expect(afterSnap.scrambleSnapshot).toBe(toFacelets(expectedCube));
    }

    // All IDs strictly monotonically increasing positive integers (including repeated R, R)
    expect(seenIds).toHaveLength(10);
    for (let i = 0; i < seenIds.length; i += 1) {
      const current = assertDefined(seenIds[i], `seenIds[${String(i)}]`);
      expect(Number.isInteger(current)).toBe(true);
      expect(current).toBeGreaterThan(0);
      if (i > 0) {
        const previous = assertDefined(seenIds[i - 1], `seenIds[${String(i - 1)}]`);
        expect(current).toBeGreaterThan(previous);
      }
    }

    expect(committed).toEqual(rapidMoves);
    const doneSnap = controller.getSnapshot();
    expect(doneSnap.activeAnimation).toBeNull();
    expect(doneSnap.queue).toEqual([]);
    expect(controller.completeActiveAnimation()).toBeNull();
    expect(cubiesEqual(doneSnap.cubeState, applyMoves(createSolvedCube(), rapidMoves))).toBe(true);
  });

  it('tracks partial advance(deltaMs) progress without premature commit and carries residual delta', () => {
    const controller = new PlaybackController({ speedMultiplier: 1 });
    controller.enqueueMoves(['R', 'U', 'F2']);

    // Partial advance: halfway through R (300ms)
    expect(controller.advance(150)).toEqual([]);
    const midR = controller.getSnapshot();
    const activeMidR = assertDefined(midR.activeAnimation, 'mid-R activeAnimation');
    expect(activeMidR.move).toBe('R');
    expect(activeMidR.elapsedMs).toBe(150);
    expect(activeMidR.progress).toBe(0.5);
    expect(activeMidR.easedProgress).toBe(0.5);
    expect(midR.isSolved).toBe(true);

    // Exact boundary finishes R and starts U at elapsedMs = 0
    expect(controller.advance(150)).toEqual(['R']);
    const afterR = controller.getSnapshot();
    expect(cubiesEqual(afterR.cubeState, applyMove(createSolvedCube(), 'R'))).toBe(true);
    const activeU = assertDefined(afterR.activeAnimation, 'U activeAnimation');
    expect(activeU.move).toBe('U');
    expectPositiveZero(activeU.elapsedMs);
    expect(activeU.durationMs).toBe(300);

    // Residual delta carry-over: 400ms finishes U (300ms) and advances F2 (405ms) by 100ms
    expect(controller.advance(400)).toEqual(['U']);
    const midF2 = controller.getSnapshot();
    expect(cubiesEqual(midF2.cubeState, applyMoves(createSolvedCube(), ['R', 'U']))).toBe(true);
    const activeF2 = assertDefined(midF2.activeAnimation, 'F2 activeAnimation');
    expect(activeF2.move).toBe('F2');
    expect(activeF2.durationMs).toBe(405);
    expect(activeF2.elapsedMs).toBeCloseTo(100, 10);
    expect(activeF2.progress).toBeCloseTo(100 / 405, 10);

    // Remaining 305ms completes F2
    expect(controller.advance(305)).toEqual(['F2']);
    const finalSnap = controller.getSnapshot();
    expect(finalSnap.activeAnimation).toBeNull();
    expect(finalSnap.queue).toEqual([]);
    expect(cubiesEqual(finalSnap.cubeState, applyMoves(createSolvedCube(), ['R', 'U', 'F2']))).toBe(
      true,
    );

    // Zero delta or idle advance returns [] and does not notify
    const listener = vi.fn<PlaybackListener>();
    controller.subscribe(listener);
    expect(controller.advance(0)).toEqual([]);
    expect(controller.advance(50)).toEqual([]);
    expect(listener).not.toHaveBeenCalled();
  });

  it('commits enqueued moves synchronously at Instant speed and under reducedMotion', () => {
    const moves: readonly Move[] = ['R', 'U', "R'", "U'", 'F2', 'L'];
    const expectedCube = applyMoves(createSolvedCube(), moves);

    const instantController = new PlaybackController({
      speedMultiplier: Number.POSITIVE_INFINITY,
    });
    const prevInstantVersion = instantController.getSnapshot().rehydrateVersion;
    instantController.enqueueMoves(moves);
    const instantSnap = instantController.getSnapshot();
    expect(instantSnap.activeAnimation).toBeNull();
    expect(instantSnap.queue).toEqual([]);
    expect(instantSnap.rehydrateVersion).toBeGreaterThan(prevInstantVersion);
    expect(cubiesEqual(instantSnap.cubeState, expectedCube)).toBe(true);
    expect(instantSnap.scrambleSnapshot).toBe(toFacelets(expectedCube));

    const reducedController = new PlaybackController({
      speedMultiplier: 1,
      reducedMotion: true,
    });
    const prevReducedVersion = reducedController.getSnapshot().rehydrateVersion;
    reducedController.enqueueMoves(moves);
    const reducedSnap = reducedController.getSnapshot();
    expect(reducedSnap.activeAnimation).toBeNull();
    expect(reducedSnap.queue).toEqual([]);
    expect(reducedSnap.rehydrateVersion).toBeGreaterThan(prevReducedVersion);
    expect(cubiesEqual(reducedSnap.cubeState, expectedCube)).toBe(true);
    expect(reducedSnap.scrambleSnapshot).toBe(toFacelets(expectedCube));
  });

  it('throws NotationError atomically on invalid manual moves and RangeError on invalid deltaMs', () => {
    const controller = new PlaybackController();
    controller.applyScramble(SAMPLE_SCRAMBLE_MOVES);
    controller.loadSolution(makeSolveResult('optimal', SAMPLE_OPTIMAL_SOLUTION));

    const beforeSnap = controller.getSnapshot();
    const listener = vi.fn<PlaybackListener>();
    controller.subscribe(listener);

    expect(() => {
      controller.enqueueMove(unsafeMove('X'));
    }).toThrow(NotationError);

    expect(() => {
      controller.enqueueMoves(['R', unsafeMove('R3'), 'U']);
    }).toThrow(NotationError);

    // State and solution/cache untouched; no notification emitted
    expect(controller.getSnapshot()).toBe(beforeSnap);
    expect(listener).not.toHaveBeenCalled();

    // Empty enqueueMoves is a no-op
    controller.enqueueMoves([]);
    expect(controller.getSnapshot()).toBe(beforeSnap);
    expect(listener).not.toHaveBeenCalled();

    // Invalid deltaMs values throw RangeError
    const invalidDeltas: readonly number[] = [
      -1,
      -0.001,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
    ];
    for (const badDelta of invalidDeltas) {
      expect(() => controller.advance(badDelta)).toThrow(RangeError);
    }
  });
});

describe('T3: Live Mid-Turn Speed Adjustment & Reduced Motion Toggle', () => {
  it('rescales mid-turn speedup (1x -> 2x) preserving id, move, and exact progress ratio', () => {
    const controller = new PlaybackController({ speedMultiplier: 1 });
    controller.enqueueMove('R');
    controller.advance(150);

    const before = assertDefined(controller.getSnapshot().activeAnimation, 'before setSpeed(2)');
    expect(before.durationMs).toBe(300);
    expect(before.elapsedMs).toBe(150);
    expect(before.progress).toBe(0.5);

    controller.setSpeed(2);

    const after = assertDefined(controller.getSnapshot().activeAnimation, 'after setSpeed(2)');
    expect(after.id).toBe(before.id);
    expect(after.move).toBe('R');
    expect(after.durationMs).toBe(150);
    expect(after.elapsedMs).toBe(75);
    expect(after.progress).toBe(0.5);
    expect(after.linearEasing).toBe(false);

    // Advancing the remaining 75ms completes the turn cleanly
    expect(controller.advance(75)).toEqual(['R']);
    expect(controller.getSnapshot().activeAnimation).toBeNull();
    expect(
      cubiesEqual(controller.getSnapshot().cubeState, applyMove(createSolvedCube(), 'R')),
    ).toBe(true);
  });

  it('rescales slowdown (2x -> 0.25x) and threshold crossing (2x -> 10x) without aborting', () => {
    // Slowdown: 2x -> 0.25x
    const slowCtrl = new PlaybackController({ speedMultiplier: 2 });
    slowCtrl.enqueueMove('U');
    slowCtrl.advance(75); // 50% of 150ms
    const beforeSlow = assertDefined(slowCtrl.getSnapshot().activeAnimation, 'before slowdown');

    slowCtrl.setSpeed(0.25);
    const afterSlow = assertDefined(slowCtrl.getSnapshot().activeAnimation, 'after slowdown');
    expect(afterSlow.id).toBe(beforeSlow.id);
    expect(afterSlow.move).toBe('U');
    expect(afterSlow.durationMs).toBe(1200);
    expect(afterSlow.elapsedMs).toBe(600);
    expect(afterSlow.progress).toBe(0.5);
    expect(afterSlow.linearEasing).toBe(false);

    expect(slowCtrl.advance(300)).toEqual([]);
    expect(assertDefined(slowCtrl.getSnapshot().activeAnimation, '75% U').progress).toBe(0.75);
    expect(slowCtrl.advance(300)).toEqual(['U']);
    expect(slowCtrl.getSnapshot().activeAnimation).toBeNull();

    // Crossing >5x linear threshold: 2x -> 10x at t = 0.25
    const fastCtrl = new PlaybackController({ speedMultiplier: 2 });
    fastCtrl.enqueueMove('F');
    fastCtrl.advance(37.5); // 25% of 150ms
    const beforeCross = assertDefined(fastCtrl.getSnapshot().activeAnimation, 'before crossing');
    expect(beforeCross.linearEasing).toBe(false);
    expect(beforeCross.easedProgress).toBeCloseTo(0.0625, 10);

    fastCtrl.setSpeed(10);
    const afterCross = assertDefined(fastCtrl.getSnapshot().activeAnimation, 'after crossing');
    expect(afterCross.id).toBe(beforeCross.id);
    expect(afterCross.move).toBe('F');
    expect(afterCross.durationMs).toBe(30);
    expect(afterCross.elapsedMs).toBeCloseTo(7.5, 10);
    expect(afterCross.progress).toBeCloseTo(0.25, 10);
    expect(afterCross.linearEasing).toBe(true);
    expect(afterCross.easedProgress).toBeCloseTo(0.25, 10);

    expect(fastCtrl.advance(22.5)).toEqual(['F']);
    expect(fastCtrl.getSnapshot().activeAnimation).toBeNull();
  });

  it('preserves 1.35x double-turn scaling during mid-flight speed adjustment', () => {
    const controller = new PlaybackController({ speedMultiplier: 1 });
    controller.enqueueMove('R2');
    controller.advance(202.5); // 50% of 405ms
    const before = assertDefined(controller.getSnapshot().activeAnimation, 'mid R2');
    expect(before.durationMs).toBe(405);

    controller.setSpeed(5);
    const after = assertDefined(controller.getSnapshot().activeAnimation, 'rescaled R2');
    expect(after.id).toBe(before.id);
    expect(after.move).toBe('R2');
    expect(after.durationMs).toBe(81);
    expect(after.elapsedMs).toBeCloseTo(40.5, 10);
    expect(after.progress).toBeCloseTo(0.5, 10);

    expect(controller.advance(40.5)).toEqual(['R2']);
    expect(
      cubiesEqual(controller.getSnapshot().cubeState, applyMove(createSolvedCube(), 'R2')),
    ).toBe(true);
  });

  it('drains active and queued/playing moves cleanly when switching to Instant or reducedMotion mid-turn', () => {
    // 1. Manual queue -> setSpeed(Infinity) mid-turn
    const manualCtrl = new PlaybackController({ speedMultiplier: 1 });
    manualCtrl.enqueueMoves(['R', 'U', 'F']);
    manualCtrl.advance(100);
    const prevManualVer = manualCtrl.getSnapshot().rehydrateVersion;

    manualCtrl.setSpeed(Number.POSITIVE_INFINITY);
    const manualDone = manualCtrl.getSnapshot();
    expect(manualDone.activeAnimation).toBeNull();
    expect(manualDone.queue).toEqual([]);
    expect(manualDone.rehydrateVersion).toBeGreaterThan(prevManualVer);
    expect(
      cubiesEqual(manualDone.cubeState, applyMoves(createSolvedCube(), ['R', 'U', 'F'])),
    ).toBe(true);

    // 2. Playing solution -> setSpeed(Infinity) mid-turn
    const playInstantCtrl = new PlaybackController({ speedMultiplier: 1 });
    playInstantCtrl.applyScramble(SAMPLE_SCRAMBLE_MOVES);
    playInstantCtrl.loadSolution(makeSolveResult('optimal', SAMPLE_OPTIMAL_SOLUTION));
    playInstantCtrl.play();
    playInstantCtrl.advance(100);
    const prevPlayVer = playInstantCtrl.getSnapshot().rehydrateVersion;

    playInstantCtrl.setSpeed(Number.POSITIVE_INFINITY);
    const playInstantDone = playInstantCtrl.getSnapshot();
    expect(playInstantDone.activeAnimation).toBeNull();
    expect(playInstantDone.queue).toEqual([]);
    expect(playInstantDone.status).toBe('idle');
    expect(playInstantDone.cursorIndex).toBe(SAMPLE_OPTIMAL_SOLUTION.length);
    expect(playInstantDone.isSolved).toBe(true);
    expect(playInstantDone.rehydrateVersion).toBeGreaterThan(prevPlayVer);

    // 3a. Manual queue -> setReducedMotion(true) mid-turn
    const reducedManualCtrl = new PlaybackController({ speedMultiplier: 1 });
    reducedManualCtrl.enqueueMoves(['R', 'U', 'F']);
    reducedManualCtrl.advance(100);
    const prevReducedManualVer = reducedManualCtrl.getSnapshot().rehydrateVersion;

    reducedManualCtrl.setReducedMotion(true);
    const reducedManualDone = reducedManualCtrl.getSnapshot();
    expect(reducedManualDone.reducedMotion).toBe(true);
    expect(reducedManualDone.activeAnimation).toBeNull();
    expect(reducedManualDone.queue).toEqual([]);
    expect(reducedManualDone.rehydrateVersion).toBeGreaterThan(prevReducedManualVer);
    expect(
      cubiesEqual(reducedManualDone.cubeState, applyMoves(createSolvedCube(), ['R', 'U', 'F'])),
    ).toBe(true);

    // 3b. Playing solution -> setReducedMotion(true) mid-turn
    const reducedCtrl = new PlaybackController({ speedMultiplier: 1 });
    reducedCtrl.applyScramble(SAMPLE_SCRAMBLE_MOVES);
    reducedCtrl.loadSolution(makeSolveResult('optimal', SAMPLE_OPTIMAL_SOLUTION));
    reducedCtrl.play();
    reducedCtrl.advance(120);
    const prevReducedVer = reducedCtrl.getSnapshot().rehydrateVersion;

    reducedCtrl.setReducedMotion(true);
    const reducedDone = reducedCtrl.getSnapshot();
    expect(reducedDone.reducedMotion).toBe(true);
    expect(reducedDone.activeAnimation).toBeNull();
    expect(reducedDone.queue).toEqual([]);
    expect(reducedDone.status).toBe('idle');
    expect(reducedDone.cursorIndex).toBe(SAMPLE_OPTIMAL_SOLUTION.length);
    expect(reducedDone.isSolved).toBe(true);
    expect(reducedDone.rehydrateVersion).toBeGreaterThan(prevReducedVer);

    // Redundant setReducedMotion(true) does not notify
    const listener = vi.fn<PlaybackListener>();
    reducedCtrl.subscribe(listener);
    reducedCtrl.setReducedMotion(true);
    expect(listener).not.toHaveBeenCalled();

    // Invalid setSpeed throws RangeError
    expect(() => {
      reducedCtrl.setSpeed(0);
    }).toThrow(RangeError);
    expect(() => {
      reducedCtrl.setSpeed(-1);
    }).toThrow(RangeError);
    expect(() => {
      reducedCtrl.setSpeed(Number.NaN);
    }).toThrow(RangeError);
  });
});

describe('T4: Solution Playback FSM (loadSolution, play, pause, stepForward, stepBackward)', () => {
  it('loads a solution aligned to scrambleSnapshot, plays to solved, and handles autoPlay & defensive cloning', () => {
    const controller = new PlaybackController({ speedMultiplier: 1 });
    controller.applyScramble(SAMPLE_SCRAMBLE_MOVES);
    const scrambleFacelets = controller.getSnapshot().scrambleSnapshot;

    const mutableMoves: Move[] = [...SAMPLE_OPTIMAL_SOLUTION];
    const result = makeSolveResult('optimal', mutableMoves);
    const loadOpts: LoadSolutionOptions = { autoPlay: false };
    controller.loadSolution(result, loadOpts);

    // Mutating caller array must not affect loaded solution
    mutableMoves[0] = 'B2';

    const loaded = controller.getSnapshot();
    expect(loaded.cursorIndex).toBe(0);
    expect(loaded.status).toBe('idle');
    expect(loaded.activeSolverMode).toBe('optimal');
    expect(loaded.solution).toEqual(SAMPLE_OPTIMAL_SOLUTION);
    expect(loaded.facelets).toBe(scrambleFacelets);
    expect(loaded.comparisonCache.optimal?.moves).toEqual(SAMPLE_OPTIMAL_SOLUTION);
    expect(loaded.activeAnimation).toBeNull();

    // Play through all moves sequentially to solved
    controller.play();
    expect(controller.getSnapshot().status).toBe('playing');

    const scrambleCube = fromFacelets(scrambleFacelets);
    for (let i = 0; i < SAMPLE_OPTIMAL_SOLUTION.length; i += 1) {
      const active = assertDefined(
        controller.getSnapshot().activeAnimation,
        `solution move ${String(i)}`,
      );
      expect(active.move).toBe(SAMPLE_OPTIMAL_SOLUTION[i]);
      expect(active.source).toBe('solution-forward');
      expect(active.solutionIndex).toBe(i);

      controller.completeActiveAnimation();
      const afterStep = controller.getSnapshot();
      expect(afterStep.cursorIndex).toBe(i + 1);
      const expectedCube = applyMoves(scrambleCube, SAMPLE_OPTIMAL_SOLUTION.slice(0, i + 1));
      expect(cubiesEqual(afterStep.cubeState, expectedCube)).toBe(true);
    }

    const finished = controller.getSnapshot();
    expect(finished.status).toBe('idle');
    expect(finished.cursorIndex).toBe(SAMPLE_OPTIMAL_SOLUTION.length);
    expect(finished.isSolved).toBe(true);
    expect(finished.activeAnimation).toBeNull();
    expect(finished.queue).toEqual([]);

    // autoPlay: true starts playing immediately
    controller.loadSolution(makeSolveResult('fast', SAMPLE_FAST_SOLUTION), { autoPlay: true });
    const autoSnap = controller.getSnapshot();
    expect(autoSnap.status).toBe('playing');
    expect(autoSnap.activeAnimation?.move).toBe(SAMPLE_FAST_SOLUTION[0]);

    // autoPlay: true at Instant speed snaps directly to solved
    const instantAutoCtrl = new PlaybackController({
      speedMultiplier: Number.POSITIVE_INFINITY,
    });
    instantAutoCtrl.applyScramble(SAMPLE_SCRAMBLE_MOVES);
    instantAutoCtrl.loadSolution(makeSolveResult('optimal', SAMPLE_OPTIMAL_SOLUTION), {
      autoPlay: true,
    });
    const instantAutoSnap = instantAutoCtrl.getSnapshot();
    expect(instantAutoSnap.status).toBe('idle');
    expect(instantAutoSnap.cursorIndex).toBe(SAMPLE_OPTIMAL_SOLUTION.length);
    expect(instantAutoSnap.isSolved).toBe(true);
    expect(instantAutoSnap.activeAnimation).toBeNull();

    // Invalid solution moves rejected atomically
    const snapshotBeforeBad = controller.getSnapshot();
    expect(() => {
      controller.loadSolution(makeSolveResult('fast', ['R', unsafeMove('Z')]));
    }).toThrow(NotationError);
    expect(controller.getSnapshot()).toBe(snapshotBeforeBad);
  });

  it('pauses without aborting an in-flight turn, halts on grid, and resumes cleanly via play()', () => {
    const controller = new PlaybackController({ speedMultiplier: 1 });
    controller.applyScramble(SAMPLE_SCRAMBLE_MOVES);
    controller.loadSolution(makeSolveResult('optimal', SAMPLE_OPTIMAL_SOLUTION));

    // pause() while idle is a no-op
    const idleListener = vi.fn<PlaybackListener>();
    controller.subscribe(idleListener);
    controller.pause();
    expect(idleListener).not.toHaveBeenCalled();

    controller.play();
    controller.advance(150); // Halfway through move 0 ("D'")
    const beforePause = assertDefined(controller.getSnapshot().activeAnimation, 'active before pause');

    controller.pause();
    const pausedMid = controller.getSnapshot();
    expect(pausedMid.status).toBe('paused');
    const stillActive = assertDefined(pausedMid.activeAnimation, 'active preserved after pause');
    expect(stillActive.id).toBe(beforePause.id);
    expect(stillActive.move).toBe(SAMPLE_OPTIMAL_SOLUTION[0]);
    expect(stillActive.progress).toBe(0.5);

    // Finishing the in-flight turn commits cursorIndex = 1 and halts cleanly on grid
    const firstSolMove = assertDefined(SAMPLE_OPTIMAL_SOLUTION[0], 'SAMPLE_OPTIMAL_SOLUTION[0]');
    expect(controller.advance(150)).toEqual([firstSolMove]);
    const halted = controller.getSnapshot();
    expect(halted.status).toBe('paused');
    expect(halted.cursorIndex).toBe(1);
    expect(halted.activeAnimation).toBeNull();
    expect(halted.queue).toEqual([]);
    const expectedAt1 = applyMoves(
      fromFacelets(halted.scrambleSnapshot),
      SAMPLE_OPTIMAL_SOLUTION.slice(0, 1),
    );
    expect(cubiesEqual(halted.cubeState, expectedAt1)).toBe(true);

    // Resuming play() continues seamlessly from cursorIndex = 1
    controller.play();
    const resumed = controller.getSnapshot();
    expect(resumed.status).toBe('playing');
    const resumedActive = assertDefined(resumed.activeAnimation, 'resumed activeAnimation');
    expect(resumedActive.move).toBe(SAMPLE_OPTIMAL_SOLUTION[1]);
    expect(resumedActive.solutionIndex).toBe(1);

    // Drain remaining moves to completion
    while (controller.getSnapshot().activeAnimation !== null) {
      controller.completeActiveAnimation();
    }
    expect(controller.getSnapshot().status).toBe('idle');
    expect(controller.getSnapshot().cursorIndex).toBe(SAMPLE_OPTIMAL_SOLUTION.length);
    expect(controller.getSnapshot().isSolved).toBe(true);
  });

  it('replays from cursorIndex=0 when play() is invoked at end and snaps directly at Instant speed', () => {
    const controller = new PlaybackController({ speedMultiplier: 1 });

    // play() with no solution is a no-op
    const listener = vi.fn<PlaybackListener>();
    controller.subscribe(listener);
    controller.play();
    expect(controller.getSnapshot().status).toBe('idle');
    expect(listener).not.toHaveBeenCalled();

    controller.applyScramble(SAMPLE_SCRAMBLE_MOVES);
    const scrambleFacelets = controller.getSnapshot().scrambleSnapshot;
    controller.loadSolution(makeSolveResult('optimal', SAMPLE_OPTIMAL_SOLUTION));

    // Jump to end first
    controller.scrubTo(SAMPLE_OPTIMAL_SOLUTION.length);
    expect(controller.getSnapshot().isSolved).toBe(true);
    const verBeforeReplay = controller.getSnapshot().rehydrateVersion;

    // play() from end rewinds to scrambleSnapshot and starts move 0
    controller.play();
    const replaying = controller.getSnapshot();
    expect(replaying.status).toBe('playing');
    expect(replaying.cursorIndex).toBe(0);
    expect(replaying.facelets).toBe(scrambleFacelets);
    expect(replaying.rehydrateVersion).toBeGreaterThan(verBeforeReplay);
    expect(replaying.activeAnimation?.move).toBe(SAMPLE_OPTIMAL_SOLUTION[0]);

    // Instant play() snaps directly to solution.length and status = 'idle'
    const instantCtrl = new PlaybackController({
      speedMultiplier: Number.POSITIVE_INFINITY,
    });
    instantCtrl.applyScramble(SAMPLE_SCRAMBLE_MOVES);
    instantCtrl.loadSolution(makeSolveResult('optimal', SAMPLE_OPTIMAL_SOLUTION));
    const verBeforeInstant = instantCtrl.getSnapshot().rehydrateVersion;

    instantCtrl.play();
    const afterInstantPlay = instantCtrl.getSnapshot();
    expect(afterInstantPlay.status).toBe('idle');
    expect(afterInstantPlay.cursorIndex).toBe(SAMPLE_OPTIMAL_SOLUTION.length);
    expect(afterInstantPlay.isSolved).toBe(true);
    expect(afterInstantPlay.activeAnimation).toBeNull();
    expect(afterInstantPlay.rehydrateVersion).toBeGreaterThan(verBeforeInstant);
  });

  it('supports stepForward() and stepBackward() with boundary checks, move inversion, and rapid serialization', () => {
    const controller = new PlaybackController({ speedMultiplier: 1 });

    // No solution loaded -> both return false
    expect(controller.stepForward()).toBe(false);
    expect(controller.stepBackward()).toBe(false);

    controller.applyScramble(SAMPLE_SCRAMBLE_MOVES);
    const scrambleCube = fromFacelets(controller.getSnapshot().scrambleSnapshot);
    controller.loadSolution(makeSolveResult('optimal', SAMPLE_OPTIMAL_SOLUTION));

    // At cursorIndex = 0, stepBackward returns false
    expect(controller.stepBackward()).toBe(false);

    // Single stepForward
    expect(controller.stepForward()).toBe(true);
    const fwdActive = assertDefined(controller.getSnapshot().activeAnimation, 'stepForward active');
    expect(fwdActive.move).toBe(SAMPLE_OPTIMAL_SOLUTION[0]);
    expect(fwdActive.source).toBe('solution-forward');
    expect(fwdActive.solutionIndex).toBe(0);
    controller.completeActiveAnimation();
    expect(controller.getSnapshot().cursorIndex).toBe(1);
    expect(
      cubiesEqual(
        controller.getSnapshot().cubeState,
        applyMoves(scrambleCube, SAMPLE_OPTIMAL_SOLUTION.slice(0, 1)),
      ),
    ).toBe(true);

    // Single stepBackward inverts solution[0] and restores scrambleSnapshot
    expect(controller.stepBackward()).toBe(true);
    const backActive = assertDefined(controller.getSnapshot().activeAnimation, 'stepBackward active');
    const move0 = assertDefined(SAMPLE_OPTIMAL_SOLUTION[0], 'solution[0]');
    expect(backActive.move).toBe(invertMove(move0));
    expect(backActive.source).toBe('solution-backward');
    expect(backActive.solutionIndex).toBe(0);
    controller.completeActiveAnimation();
    expect(controller.getSnapshot().cursorIndex).toBe(0);
    expect(cubiesEqual(controller.getSnapshot().cubeState, scrambleCube)).toBe(true);

    // Calling stepForward / stepBackward while playing pauses playback
    controller.play();
    expect(controller.getSnapshot().status).toBe('playing');
    expect(controller.stepForward()).toBe(true);
    expect(controller.getSnapshot().status).toBe('paused');
    controller.resetToScramble();

    // Rapid chained stepForward + stepBackward serialize without overlap and enforce plannedCursor bounds
    expect(controller.stepForward()).toBe(true); // planned -> 1
    expect(controller.stepForward()).toBe(true); // planned -> 2
    expect(controller.stepForward()).toBe(true); // planned -> 3
    expect(controller.stepBackward()).toBe(true); // planned -> 2
    expect(controller.stepBackward()).toBe(true); // planned -> 1
    expect(controller.stepForward()).toBe(true); // planned -> 2
    expect(controller.stepForward()).toBe(true); // planned -> 3
    expect(controller.stepForward()).toBe(true); // planned -> 4
    expect(controller.stepForward()).toBe(true); // planned -> 5 (end)
    expect(controller.stepForward()).toBe(false); // at planned end -> false!

    // Strictly 1 active + 8 queued
    expect(controller.getSnapshot().activeAnimation).not.toBeNull();
    expect(controller.getSnapshot().queue).toHaveLength(8);

    const expectedCursors: readonly number[] = [1, 2, 3, 2, 1, 2, 3, 4, 5];
    for (const expectedCursor of expectedCursors) {
      controller.completeActiveAnimation();
      const snap = controller.getSnapshot();
      expect(snap.cursorIndex).toBe(expectedCursor);
      const expectedCube = applyMoves(
        scrambleCube,
        SAMPLE_OPTIMAL_SOLUTION.slice(0, expectedCursor),
      );
      expect(cubiesEqual(snap.cubeState, expectedCube)).toBe(true);
    }

    expect(controller.getSnapshot().activeAnimation).toBeNull();
    expect(controller.getSnapshot().isSolved).toBe(true);
    expect(controller.stepForward()).toBe(false);

    // Instant speed stepForward / stepBackward commits synchronously
    const instantCtrl = new PlaybackController({
      speedMultiplier: Number.POSITIVE_INFINITY,
    });
    instantCtrl.applyScramble(SAMPLE_SCRAMBLE_MOVES);
    instantCtrl.loadSolution(makeSolveResult('optimal', SAMPLE_OPTIMAL_SOLUTION));
    expect(instantCtrl.stepForward()).toBe(true);
    expect(instantCtrl.getSnapshot().activeAnimation).toBeNull();
    expect(instantCtrl.getSnapshot().cursorIndex).toBe(1);
    expect(instantCtrl.stepBackward()).toBe(true);
    expect(instantCtrl.getSnapshot().activeAnimation).toBeNull();
    expect(instantCtrl.getSnapshot().cursorIndex).toBe(0);
    expect(instantCtrl.stepBackward()).toBe(false);
  });
});

describe('T5: Deterministic Scrubbing & Reset Semantics', () => {
  it('deterministically computes cubeState on scrubTo(k), cancels in-flight motion, and clamps bounds', () => {
    const controller = new PlaybackController({ speedMultiplier: 1 });
    controller.applyScramble(SAMPLE_SCRAMBLE_MOVES);
    const scrambleFacelets = controller.getSnapshot().scrambleSnapshot;
    const scrambleCube = fromFacelets(scrambleFacelets);

    controller.loadSolution(makeSolveResult('optimal', SAMPLE_OPTIMAL_SOLUTION));
    controller.play();
    controller.advance(100); // Active animation in flight
    controller.stepForward(); // Also has queued move

    const scrubOrder: readonly number[] = [3, 1, 5, 0, 2, 4, 2.9];
    for (const rawIndex of scrubOrder) {
      const prevVersion = controller.getSnapshot().rehydrateVersion;
      controller.scrubTo(rawIndex);

      const expectedIndex = Math.max(
        0,
        Math.min(SAMPLE_OPTIMAL_SOLUTION.length, Math.trunc(rawIndex)),
      );
      const snap = controller.getSnapshot();
      expect(snap.activeAnimation).toBeNull();
      expect(snap.queue).toEqual([]);
      expect(snap.status).toBe('idle');
      expect(snap.cursorIndex).toBe(expectedIndex);
      expect(snap.rehydrateVersion).toBeGreaterThan(prevVersion);
      expect(snap.scrambleSnapshot).toBe(scrambleFacelets);
      expect(snap.solution).toEqual(SAMPLE_OPTIMAL_SOLUTION);
      expect(snap.activeSolverMode).toBe('optimal');
      expect(snap.comparisonCache.optimal?.moves).toEqual(SAMPLE_OPTIMAL_SOLUTION);

      const expectedCube = applyMoves(
        scrambleCube,
        SAMPLE_OPTIMAL_SOLUTION.slice(0, expectedIndex),
      );
      expect(cubiesEqual(snap.cubeState, expectedCube)).toBe(true);
      expect(snap.isSolved).toBe(isSolved(expectedCube));
    }

    // Out-of-range finite numbers clamp cleanly
    controller.scrubTo(-5);
    expect(controller.getSnapshot().cursorIndex).toBe(0);
    expect(cubiesEqual(controller.getSnapshot().cubeState, scrambleCube)).toBe(true);

    controller.scrubTo(999);
    expect(controller.getSnapshot().cursorIndex).toBe(SAMPLE_OPTIMAL_SOLUTION.length);
    expect(controller.getSnapshot().isSolved).toBe(true);

    // Non-finite numbers throw RangeError
    expect(() => {
      controller.scrubTo(Number.NaN);
    }).toThrow(RangeError);
    expect(() => {
      controller.scrubTo(Number.POSITIVE_INFINITY);
    }).toThrow(RangeError);
    expect(() => {
      controller.scrubTo(Number.NEGATIVE_INFINITY);
    }).toThrow(RangeError);
  });

  it('resetToScramble preserves solution and comparisonCache while resetToSolved clears everything', () => {
    const controller = new PlaybackController({ speedMultiplier: 1 });
    controller.applyScramble(SAMPLE_SCRAMBLE_MOVES);
    const scrambleFacelets = controller.getSnapshot().scrambleSnapshot;

    controller.loadSolution(makeSolveResult('fast', SAMPLE_FAST_SOLUTION));
    controller.cacheSolveResult(makeSolveResult('optimal', SAMPLE_OPTIMAL_SOLUTION));
    controller.play();
    controller.advance(450); // Advances past move 0 and into move 1

    const verBeforeResetScramble = controller.getSnapshot().rehydrateVersion;
    controller.resetToScramble();
    const afterResetScramble = controller.getSnapshot();
    expect(afterResetScramble.activeAnimation).toBeNull();
    expect(afterResetScramble.queue).toEqual([]);
    expect(afterResetScramble.status).toBe('idle');
    expect(afterResetScramble.cursorIndex).toBe(0);
    expect(afterResetScramble.facelets).toBe(scrambleFacelets);
    expect(afterResetScramble.scrambleSnapshot).toBe(scrambleFacelets);
    expect(afterResetScramble.solution).toEqual(SAMPLE_FAST_SOLUTION);
    expect(afterResetScramble.activeSolverMode).toBe('fast');
    expect(afterResetScramble.comparisonCache.fast?.moves).toEqual(SAMPLE_FAST_SOLUTION);
    expect(afterResetScramble.comparisonCache.optimal?.moves).toEqual(SAMPLE_OPTIMAL_SOLUTION);
    expect(afterResetScramble.rehydrateVersion).toBeGreaterThan(verBeforeResetScramble);

    // resetToSolved clears cube, scrambleSnapshot, solution, activeSolverMode, and comparisonCache
    controller.play();
    controller.advance(100);
    const verBeforeResetSolved = controller.getSnapshot().rehydrateVersion;
    controller.resetToSolved();
    const afterResetSolved = controller.getSnapshot();
    expect(afterResetSolved.activeAnimation).toBeNull();
    expect(afterResetSolved.queue).toEqual([]);
    expect(afterResetSolved.status).toBe('idle');
    expect(afterResetSolved.cursorIndex).toBe(0);
    expect(afterResetSolved.isSolved).toBe(true);
    expect(afterResetSolved.facelets).toBe(SOLVED_FACELETS);
    expect(afterResetSolved.scrambleSnapshot).toBe(SOLVED_FACELETS);
    expect(afterResetSolved.solution).toEqual([]);
    expect(afterResetSolved.activeSolverMode).toBeNull();
    expect(afterResetSolved.comparisonCache).toEqual({});
    expect(afterResetSolved.rehydrateVersion).toBeGreaterThan(verBeforeResetSolved);
  });
});

describe('T6: Same-Scramble Comparison Cache & Stale Entry Invalidation', () => {
  it('stores both fast and optimal results for the same scramble and switches cleanly via selectSolverResult', () => {
    const controller = new PlaybackController({ speedMultiplier: 1 });
    controller.applyScramble(SAMPLE_SCRAMBLE_MOVES);
    const scrambleFacelets = controller.getSnapshot().scrambleSnapshot;

    // Uncached mode returns false without notifying
    const uncachedListener = vi.fn<PlaybackListener>();
    controller.subscribe(uncachedListener);
    expect(controller.selectSolverResult('optimal')).toBe(false);
    expect(uncachedListener).not.toHaveBeenCalled();

    // Load fast, advance partially, then cache optimal without disturbing playback
    const fastResult = makeSolveResult('fast', SAMPLE_FAST_SOLUTION, 8);
    const optimalResult = makeSolveResult('optimal', SAMPLE_OPTIMAL_SOLUTION, 45);
    controller.loadSolution(fastResult);
    controller.scrubTo(2);
    expect(controller.getSnapshot().cursorIndex).toBe(2);

    const mutableOptimalMoves: Move[] = [...SAMPLE_OPTIMAL_SOLUTION];
    controller.cacheSolveResult(makeSolveResult('optimal', mutableOptimalMoves, 45));
    mutableOptimalMoves[0] = 'B2';

    const afterCache = controller.getSnapshot();
    expect(afterCache.activeSolverMode).toBe('fast');
    expect(afterCache.cursorIndex).toBe(2);
    expect(afterCache.solution).toEqual(SAMPLE_FAST_SOLUTION);
    expect(afterCache.comparisonCache.fast?.moveCount).toBe(SAMPLE_FAST_SOLUTION.length);
    expect(afterCache.comparisonCache.optimal?.moves).toEqual(SAMPLE_OPTIMAL_SOLUTION);

    // Invalid moves in cacheSolveResult throw NotationError
    expect(() => {
      controller.cacheSolveResult(makeSolveResult('optimal', [unsafeMove('BAD')]));
    }).toThrow(NotationError);

    // Switch to optimal -> resets cursorIndex = 0 and cubeState = scrambleSnapshot, keeps both cached
    expect(controller.selectSolverResult('optimal')).toBe(true);
    const onOptimal = controller.getSnapshot();
    expect(onOptimal.activeSolverMode).toBe('optimal');
    expect(onOptimal.cursorIndex).toBe(0);
    expect(onOptimal.facelets).toBe(scrambleFacelets);
    expect(onOptimal.solution).toEqual(optimalResult.moves);
    expect(onOptimal.comparisonCache.fast?.moves).toEqual(SAMPLE_FAST_SOLUTION);
    expect(onOptimal.comparisonCache.optimal?.moves).toEqual(SAMPLE_OPTIMAL_SOLUTION);

    // Switch back to fast with autoPlay: true
    expect(controller.selectSolverResult('fast', { autoPlay: true })).toBe(true);
    const onFast = controller.getSnapshot();
    expect(onFast.activeSolverMode).toBe('fast');
    expect(onFast.status).toBe('playing');
    expect(onFast.activeAnimation?.move).toBe(SAMPLE_FAST_SOLUTION[0]);
    expect(onFast.comparisonCache.fast?.moves).toEqual(SAMPLE_FAST_SOLUTION);
    expect(onFast.comparisonCache.optimal?.moves).toEqual(SAMPLE_OPTIMAL_SOLUTION);
  });

  it('invalidates stale comparisonCache and solution on setScramble, applyScramble, manual moves, and resetToSolved', () => {
    const altScrambleMoves: readonly Move[] = ['U', 'R2', "F'"];
    const altCube = applyMoves(createSolvedCube(), altScrambleMoves);
    const altFacelets = toFacelets(altCube);

    function createSeededController(): PlaybackController {
      const ctrl = new PlaybackController({ speedMultiplier: 1 });
      ctrl.applyScramble(SAMPLE_SCRAMBLE_MOVES);
      ctrl.loadSolution(makeSolveResult('fast', SAMPLE_FAST_SOLUTION));
      ctrl.cacheSolveResult(makeSolveResult('optimal', SAMPLE_OPTIMAL_SOLUTION));
      expect(ctrl.getSnapshot().comparisonCache.fast).toBeDefined();
      expect(ctrl.getSnapshot().comparisonCache.optimal).toBeDefined();
      return ctrl;
    }

    function expectCacheCleared(ctrl: PlaybackController): void {
      const snap = ctrl.getSnapshot();
      expect(snap.solution).toEqual([]);
      expect(snap.cursorIndex).toBe(0);
      expect(snap.activeSolverMode).toBeNull();
      expect(snap.comparisonCache).toEqual({});
      expect(snap.status).toBe('idle');
    }

    // 1. setScramble(FaceletString)
    const c1 = createSeededController();
    c1.setScramble(altFacelets);
    expectCacheCleared(c1);
    expect(c1.getSnapshot().scrambleSnapshot).toBe(altFacelets);
    expect(c1.getSnapshot().facelets).toBe(altFacelets);

    // 2. setScramble(CubieState) (and defensive clone)
    const c2 = createSeededController();
    const clonedAlt = cloneCube(altCube);
    c2.setScramble(clonedAlt);
    clonedAlt.co[0] = 2; // External mutation must not corrupt controller state
    expectCacheCleared(c2);
    expect(c2.getSnapshot().scrambleSnapshot).toBe(altFacelets);
    expect(cubiesEqual(c2.getSnapshot().cubeState, altCube)).toBe(true);

    // 3a. applyScramble instant (default animate: false, fromSolved: true)
    const c3a = createSeededController();
    const instantOpts: ApplyScrambleOptions = { animate: false, fromSolved: true };
    c3a.applyScramble(altScrambleMoves, instantOpts);
    expectCacheCleared(c3a);
    expect(c3a.getSnapshot().activeAnimation).toBeNull();
    expect(c3a.getSnapshot().scrambleSnapshot).toBe(altFacelets);

    // 3b. applyScramble animated with source: 'scramble', updating scrambleSnapshot per move
    const c3b = createSeededController();
    c3b.applyScramble(altScrambleMoves, { animate: true, fromSolved: true });
    expectCacheCleared(c3b);
    const animStart = c3b.getSnapshot();
    expect(animStart.scrambleSnapshot).toBe(SOLVED_FACELETS);
    const firstScrambleAnim = assertDefined(animStart.activeAnimation, 'animated scramble move 0');
    expect(firstScrambleAnim.move).toBe('U');
    expect(firstScrambleAnim.source).toBe('scramble');
    expect(firstScrambleAnim.solutionIndex).toBeNull();
    expect(animStart.queue).toHaveLength(2);

    while (c3b.getSnapshot().activeAnimation !== null) {
      c3b.completeActiveAnimation();
    }
    expect(c3b.getSnapshot().scrambleSnapshot).toBe(altFacelets);
    expect(c3b.getSnapshot().facelets).toBe(altFacelets);

    // 3c. applyScramble with fromSolved: false applies on top of current state
    const c3c = createSeededController();
    const beforeStacked = cloneCube(c3c.getSnapshot().cubeState);
    c3c.applyScramble(['U'], { animate: false, fromSolved: false });
    expectCacheCleared(c3c);
    expect(cubiesEqual(c3c.getSnapshot().cubeState, applyMove(beforeStacked, 'U'))).toBe(true);

    // 4a. enqueueMove while solution move is in flight clears solution/cache & pending solution queue without aborting active turn
    const c4a = createSeededController();
    c4a.play();
    c4a.stepForward(); // Enqueues a pending solution-forward move too
    const inFlightId = assertDefined(c4a.getSnapshot().activeAnimation, 'in-flight solution move').id;
    c4a.enqueueMove('R');
    expectCacheCleared(c4a);
    const midManual = c4a.getSnapshot();
    // Preserves in-flight animation, drops pending solution queue items, keeps new manual move queued
    expect(midManual.activeAnimation?.id).toBe(inFlightId);
    expect(midManual.queue).toHaveLength(1);
    expect(midManual.queue[0]?.move).toBe('R');
    expect(midManual.queue[0]?.source).toBe('manual');
    while (c4a.getSnapshot().activeAnimation !== null) {
      c4a.completeActiveAnimation();
    }
    expect(c4a.getSnapshot().scrambleSnapshot).toBe(c4a.getSnapshot().facelets);

    // 4b. enqueueMoves while idle clears solution/cache
    const c4b = createSeededController();
    c4b.enqueueMoves(['U', 'R']);
    expectCacheCleared(c4b);

    // 5. resetToSolved
    const c5 = createSeededController();
    c5.resetToSolved();
    expectCacheCleared(c5);
    expect(c5.getSnapshot().isSolved).toBe(true);
  });

  it('rejects invalid/unsolvable FaceletStrings and CubieStates with FaceletError and invalid scramble moves with NotationError', () => {
    const twistedCube = createTwistedCornerCube();
    const twistedFacelets: FaceletString = toFacelets(twistedCube);

    // Constructor rejects invalid/unsolvable initialFacelets
    expectFaceletErrorCode(() => {
      new PlaybackController({ initialFacelets: 'UUUU' });
    }, 'INVALID_LENGTH');
    expectFaceletErrorCode(() => {
      new PlaybackController({ initialFacelets: twistedFacelets });
    }, 'CORNER_TWIST_PARITY');

    // setScramble rejects invalid string & unsolvable CubieState without mutating state
    const controller = new PlaybackController();
    controller.applyScramble(SAMPLE_SCRAMBLE_MOVES);
    controller.loadSolution(makeSolveResult('optimal', SAMPLE_OPTIMAL_SOLUTION));
    const beforeSnap = controller.getSnapshot();

    expectFaceletErrorCode(() => {
      controller.setScramble('INVALID_SHORT');
    }, 'INVALID_LENGTH');
    expectFaceletErrorCode(() => {
      controller.setScramble(twistedFacelets);
    }, 'CORNER_TWIST_PARITY');
    expectFaceletErrorCode(() => {
      controller.setScramble(twistedCube);
    }, 'CORNER_TWIST_PARITY');

    // applyScramble rejects invalid moves atomically
    expect(() => {
      controller.applyScramble(['R', unsafeMove('INVALID')]);
    }).toThrow(NotationError);

    expect(controller.getSnapshot()).toBe(beforeSnap);
  });
});

describe('T7: Reactive Subscription & Referential Snapshot Stability', () => {
  it('delivers snapshots to multiple listeners, supports idempotent unsubscribe and self-unsubscribing during dispatch', () => {
    const controller = new PlaybackController();
    const snapshotsA: PlaybackSnapshot[] = [];
    const snapshotsB: PlaybackSnapshot[] = [];

    let unsubA: () => void = () => undefined;
    unsubA = controller.subscribe((snap) => {
      snapshotsA.push(snap);
      // Self-unsubscribe during first notification
      unsubA();
    });
    const unsubB = controller.subscribe((snap) => {
      snapshotsB.push(snap);
    });

    controller.enqueueMove('R');
    expect(snapshotsA).toHaveLength(1);
    expect(snapshotsB).toHaveLength(1);
    expect(snapshotsA[0]).toBe(controller.getSnapshot());
    expect(snapshotsB[0]).toBe(controller.getSnapshot());

    // Calling unsubscribe multiple times is idempotent and does not break other listeners
    unsubA();
    unsubA();

    controller.completeActiveAnimation();
    expect(snapshotsA).toHaveLength(1);
    expect(snapshotsB).toHaveLength(2);
    expect(snapshotsB[1]).toBe(controller.getSnapshot());

    unsubB();
    unsubB();
    controller.resetToSolved();
    expect(snapshotsB).toHaveLength(2);
  });

  it('keeps getSnapshot referentially stable between mutations and works unbound for useSyncExternalStore', () => {
    const controller = new PlaybackController();
    const { getSnapshot, subscribe } = controller;

    const s0 = getSnapshot();
    const s0Again = getSnapshot();
    expect(s0).toBe(s0Again);

    const received: PlaybackSnapshot[] = [];
    const unsubscribe = subscribe((snap) => {
      received.push(snap);
    });

    controller.enqueueMove('U');
    const s1 = getSnapshot();
    expect(s1).not.toBe(s0);
    expect(getSnapshot()).toBe(s1);
    expect(received).toEqual([s1]);

    // Type check exported union/structural types
    const statusSample: PlaybackStatus = s1.status;
    const sourceSample: MoveSource = assertDefined(s1.activeAnimation, 'active').source;
    const queueSample: readonly QueuedMove[] = s1.queue;
    expect(statusSample).toBe('idle');
    expect(sourceSample).toBe('manual');
    expect(queueSample).toEqual([]);

    unsubscribe();
  });
});

import { describe, expect, it, vi } from 'vitest';
import type {
  CubieState,
  FaceletString,
  Move,
  Rng,
  SolveProgress,
  SolveResult,
  ValidationErrorCode,
} from '../src/core';
import {
  ALL_MOVES,
  applyMove,
  applyMoves,
  CENTER_FACELET_INDICES,
  CLASSIC_PRESETS,
  cloneCube,
  CORNER_FACELETS,
  createClassicPresetCube,
  createSolvedCube,
  formatMoves,
  fromFacelets,
  generateRandomStateCube,
  getMoveFace,
  invertMove,
  invertMoves,
  isSolved,
  normalizeMoves,
  SOLVED_FACELETS,
  toFacelets,
  validateFacelets,
} from '../src/core';
import type {
  KociembaWorkerRequest,
  KociembaWorkerResponse,
  SolverAdapter,
} from '../src/solvers/types';
import {
  extractPhase2Coords,
  G1_MOVES,
  isInG1,
  N_G1_MOVES,
  N_PHASE1_MOVES,
  PHASE1_MOVES,
} from '../src/solvers/kociemba/coords';
import { getKociembaTables } from '../src/solvers/kociemba/tables';
import {
  applyPhase1MovesToPhase2Coords,
  createAbortError,
  DEFAULT_MAX_TIME_MS,
  DEFAULT_TARGET_MAX_MOVES,
  isAbortError,
  KociembaSolverError,
  MAX_PHASE1_DEPTH,
  MAX_PHASE2_DEPTH,
  solveKociemba,
} from '../src/solvers/kociemba/search';
import type { KociembaWorkerScope } from '../src/solvers/kociemba/kociemba.worker';
import {
  attachKociembaWorker,
  createKociembaWorkerHandler,
} from '../src/solvers/kociemba/kociemba.worker';
import type { WorkerLike } from '../src/solvers/kociemba/adapter';
import { KociembaSolverAdapter } from '../src/solvers/kociemba/adapter';

function createMulberry32(seed: number): Rng {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function withReplacedStickers(
  base: FaceletString,
  replacements: readonly (readonly [number, string])[],
): FaceletString {
  const chars = base.split('');
  for (const [index, value] of replacements) {
    chars[index] = value;
  }
  return chars.join('');
}

function withSwappedStickers(base: FaceletString, i: number, j: number): FaceletString {
  const chars = base.split('');
  const a = chars[i];
  const b = chars[j];
  if (a === undefined || b === undefined) {
    throw new Error(`Sticker index out of range: ${String(i)}, ${String(j)}`);
  }
  chars[i] = b;
  chars[j] = a;
  return chars.join('');
}

function readMove(moves: readonly Move[], index: number, label: string): Move {
  const move = moves[index];
  if (move === undefined) {
    throw new Error(`Missing ${label}[${String(index)}]`);
  }
  return move;
}

function moveToPhase1Index(move: Move): number {
  const idx = PHASE1_MOVES.indexOf(move);
  if (idx < 0) {
    throw new Error(`Move ${move} not found in PHASE1_MOVES`);
  }
  return idx;
}

function computeMedian(values: readonly number[]): number {
  if (values.length === 0) {
    throw new Error('Cannot compute median of an empty array');
  }
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const upper = sorted[mid];
  if (upper === undefined) {
    throw new Error('Missing median upper element');
  }
  if (sorted.length % 2 === 1) {
    return upper;
  }
  const lower = sorted[mid - 1];
  if (lower === undefined) {
    throw new Error('Missing median lower element');
  }
  return (lower + upper) / 2;
}

function assertNoConsecutiveSameFace(moves: readonly Move[]): void {
  for (let i = 1; i < moves.length; i += 1) {
    const prev = readMove(moves, i - 1, 'moves');
    const curr = readMove(moves, i, 'moves');
    expect(
      getMoveFace(curr),
      `Consecutive same-face moves at index ${String(i - 1)}..${String(i)}: ${prev} ${curr}`,
    ).not.toBe(getMoveFace(prev));
  }
}

function assertValidSolution(
  facelets: FaceletString,
  result: SolveResult,
  maxMoves = 22,
): void {
  expect(result.mode).toBe('fast');
  expect(result.isProvablyOptimal).toBe(false);
  expect(result.moveCount).toBe(result.moves.length);
  expect(result.moveCount).toBeLessThanOrEqual(maxMoves);
  expect(Number.isFinite(result.solveTimeMs)).toBe(true);
  expect(result.solveTimeMs).toBeGreaterThanOrEqual(0);
  assertNoConsecutiveSameFace(result.moves);
  expect(normalizeMoves(result.moves)).toEqual(result.moves);

  const solvedCheck = applyMoves(fromFacelets(facelets), result.moves);
  expect(isSolved(solvedCheck)).toBe(true);
}

function captureThrownError(fn: () => unknown): unknown {
  try {
    fn();
  } catch (err: unknown) {
    return err;
  }
  throw new Error('Expected function to throw, but it returned normally');
}

async function captureRejectedError(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (err: unknown) {
    return err;
  }
  throw new Error('Expected promise to reject, but it resolved');
}

async function flushMicrotasks(turns = 6): Promise<void> {
  for (let i = 0; i < turns; i += 1) {
    await Promise.resolve();
  }
}

function buildInvalidFaceletFixtures(): readonly (readonly [ValidationErrorCode, FaceletString])[] {
  const urf = CORNER_FACELETS[0];
  if (urf === undefined) {
    throw new Error('Missing URF corner facelet indices');
  }

  const twistedCorner = createSolvedCube();
  twistedCorner.co[0] = 1;

  const flippedEdge = createSolvedCube();
  flippedEdge.eo[0] = 1;

  const oddSwap = createSolvedCube();
  oddSwap.cp[0] = 1;
  oddSwap.cp[1] = 0;

  return [
    ['INVALID_LENGTH', SOLVED_FACELETS.slice(0, 53)],
    ['INVALID_CHAR', withReplacedStickers(SOLVED_FACELETS, [[0, 'X']])],
    ['INVALID_CENTERS', withSwappedStickers(SOLVED_FACELETS, CENTER_FACELET_INDICES.U, 9)],
    ['INVALID_COLOR_COUNTS', withReplacedStickers(SOLVED_FACELETS, [[0, 'R']])],
    ['INVALID_CUBIE', withSwappedStickers(SOLVED_FACELETS, urf[1], urf[2])],
    ['CORNER_TWIST_PARITY', toFacelets(twistedCorner)],
    ['EDGE_FLIP_PARITY', toFacelets(flippedEdge)],
    ['PERMUTATION_PARITY', toFacelets(oddSwap)],
  ];
}

interface MockWorkerScope extends KociembaWorkerScope {
  readonly posted: KociembaWorkerResponse[];
  readonly listenerCount: () => number;
  readonly dispatch: (request: KociembaWorkerRequest) => void;
}

function createMockWorkerScope(): MockWorkerScope {
  const listeners = new Set<(event: { readonly data: KociembaWorkerRequest }) => void>();
  const posted: KociembaWorkerResponse[] = [];

  return {
    posted,
    addEventListener(type: string, listener) {
      if (type === 'message') {
        listeners.add(listener);
      }
    },
    removeEventListener(type: string, listener) {
      if (type === 'message') {
        listeners.delete(listener);
      }
    },
    postMessage(message) {
      posted.push(message);
    },
    listenerCount() {
      return listeners.size;
    },
    dispatch(request) {
      for (const listener of [...listeners]) {
        listener({ data: request });
      }
    },
  };
}

class MockWorkerController implements WorkerLike {
  readonly sent: KociembaWorkerRequest[] = [];
  private readonly messageListeners = new Set<
    (event: { readonly data: KociembaWorkerResponse }) => void
  >();
  private readonly errorListeners = new Set<
    (event: { readonly message?: string; readonly error?: unknown }) => void
  >();
  private terminateCalls = 0;
  private readonly onPostMessage?: (
    request: KociembaWorkerRequest,
    worker: MockWorkerController,
  ) => void;

  constructor(
    onPostMessage?: (request: KociembaWorkerRequest, worker: MockWorkerController) => void,
  ) {
    if (onPostMessage !== undefined) {
      this.onPostMessage = onPostMessage;
    }
  }

  postMessage(message: KociembaWorkerRequest): void {
    this.sent.push(message);
    this.onPostMessage?.(message, this);
  }

  addEventListener(
    type: 'message',
    listener: (event: { readonly data: KociembaWorkerResponse }) => void,
  ): void;
  addEventListener(
    type: 'error',
    listener: (event: { readonly message?: string; readonly error?: unknown }) => void,
  ): void;
  addEventListener(
    type: 'message' | 'error',
    listener:
      | ((event: { readonly data: KociembaWorkerResponse }) => void)
      | ((event: { readonly message?: string; readonly error?: unknown }) => void),
  ): void {
    if (type === 'message') {
      this.messageListeners.add(
        listener as (event: { readonly data: KociembaWorkerResponse }) => void,
      );
    } else {
      this.errorListeners.add(
        listener as (event: { readonly message?: string; readonly error?: unknown }) => void,
      );
    }
  }

  removeEventListener(
    type: 'message',
    listener: (event: { readonly data: KociembaWorkerResponse }) => void,
  ): void;
  removeEventListener(
    type: 'error',
    listener: (event: { readonly message?: string; readonly error?: unknown }) => void,
  ): void;
  removeEventListener(
    type: 'message' | 'error',
    listener:
      | ((event: { readonly data: KociembaWorkerResponse }) => void)
      | ((event: { readonly message?: string; readonly error?: unknown }) => void),
  ): void {
    if (type === 'message') {
      this.messageListeners.delete(
        listener as (event: { readonly data: KociembaWorkerResponse }) => void,
      );
    } else {
      this.errorListeners.delete(
        listener as (event: { readonly message?: string; readonly error?: unknown }) => void,
      );
    }
  }

  terminate(): void {
    this.terminateCalls += 1;
  }

  getTerminateCalls(): number {
    return this.terminateCalls;
  }

  getMessageListenerCount(): number {
    return this.messageListeners.size;
  }

  getErrorListenerCount(): number {
    return this.errorListeners.size;
  }

  emitMessage(response: KociembaWorkerResponse): void {
    for (const listener of [...this.messageListeners]) {
      listener({ data: response });
    }
  }

  emitError(event: { readonly message?: string; readonly error?: unknown }): void {
    for (const listener of [...this.errorListeners]) {
      listener(event);
    }
  }
}

function createMockWorker(
  onPostMessage?: (request: KociembaWorkerRequest, worker: MockWorkerController) => void,
): MockWorkerController {
  return new MockWorkerController(onPostMessage);
}

describe('T1: Constants, error/abort helpers, 8-code facelet validation rejection, and solved short-circuit', () => {
  it('exports exact search constants and KociembaSolverError / abort helpers', () => {
    expect(DEFAULT_TARGET_MAX_MOVES).toBe(20);
    expect(DEFAULT_MAX_TIME_MS).toBe(80);
    expect(MAX_PHASE1_DEPTH).toBe(12);
    expect(MAX_PHASE2_DEPTH).toBe(18);

    const cause = new Error('root cause');
    const solverErr = new KociembaSolverError(
      'INVALID_FACELETS',
      'Bad cube',
      'CORNER_TWIST_PARITY',
      { cause },
    );
    expect(solverErr).toBeInstanceOf(Error);
    expect(solverErr).toBeInstanceOf(KociembaSolverError);
    expect(solverErr.name).toBe('KociembaSolverError');
    expect(solverErr.code).toBe('INVALID_FACELETS');
    expect(solverErr.validationCode).toBe('CORNER_TWIST_PARITY');
    expect(solverErr.message).toBe('Bad cube');
    expect(solverErr.cause).toBe(cause);

    const defaultAbort = createAbortError();
    expect(defaultAbort).toBeInstanceOf(DOMException);
    expect(defaultAbort.name).toBe('AbortError');
    expect(defaultAbort.message).toBe('Solve aborted');
    expect(isAbortError(defaultAbort)).toBe(true);

    const customAbort = createAbortError('Cancelled by test');
    expect(customAbort).toBeInstanceOf(DOMException);
    expect(customAbort.name).toBe('AbortError');
    expect(customAbort.message).toBe('Cancelled by test');
    expect(isAbortError(customAbort)).toBe(true);

    const errorNamedAbort = new Error('manual abort');
    errorNamedAbort.name = 'AbortError';
    expect(isAbortError(errorNamedAbort)).toBe(true);

    expect(isAbortError(new Error('not abort'))).toBe(false);
    expect(isAbortError(solverErr)).toBe(false);
    expect(isAbortError(null)).toBe(false);
    expect(isAbortError(undefined)).toBe(false);
    expect(isAbortError('AbortError')).toBe(false);
    expect(isAbortError({ name: 'AbortError' })).toBe(false);
  });

  it('rejects all 8 ValidationErrorCode categories with KociembaSolverError(INVALID_FACELETS)', () => {
    const fixtures = buildInvalidFaceletFixtures();
    expect(fixtures).toHaveLength(8);

    for (const [expectedCode, invalidFacelets] of fixtures) {
      // Confirm fixture triggers the exact validation code in src/core
      const validation = validateFacelets(invalidFacelets);
      expect(validation.valid).toBe(false);
      expect(validation.code).toBe(expectedCode);

      const thrown = captureThrownError(() => solveKociemba(invalidFacelets));
      expect(thrown).toBeInstanceOf(KociembaSolverError);
      if (!(thrown instanceof KociembaSolverError)) {
        throw new Error('Expected KociembaSolverError');
      }
      expect(thrown.code).toBe('INVALID_FACELETS');
      expect(thrown.validationCode).toBe(expectedCode);
      expect(thrown.message.length).toBeGreaterThan(0);
    }
  });

  it('immediately short-circuits SOLVED_FACELETS and emits done progress', () => {
    const progressEvents: SolveProgress[] = [];
    const result = solveKociemba(SOLVED_FACELETS, {
      onProgress: (p) => {
        progressEvents.push(p);
      },
    });

    expect(result.mode).toBe('fast');
    expect(result.moves).toEqual([]);
    expect(result.moveCount).toBe(0);
    expect(result.isProvablyOptimal).toBe(false);
    expect(Number.isFinite(result.solveTimeMs)).toBe(true);
    expect(result.solveTimeMs).toBeGreaterThanOrEqual(0);

    expect(progressEvents).toHaveLength(1);
    const doneEvent = progressEvents[0];
    expect(doneEvent).toBeDefined();
    expect(doneEvent?.phase).toBe('done');
    expect(doneEvent?.currentDepth).toBe(0);
    expect(doneEvent?.nodesExplored).toBe(0);
    expect(doneEvent?.bestMoveCount).toBe(0);
    expect(doneEvent?.elapsedMs).toBeGreaterThanOrEqual(0);
  });
});

describe('T2: Exactness on all 18 single moves and all 3 classic presets', () => {
  it('solves every single move from solved in exactly 1 move equal to its exact inverse', () => {
    const tables = getKociembaTables();
    const solved = createSolvedCube();

    expect(ALL_MOVES).toHaveLength(18);
    for (const move of ALL_MOVES) {
      const facelets = toFacelets(applyMove(solved, move));
      const result = solveKociemba(facelets, { tables });

      assertValidSolution(facelets, result, 1);
      expect(result.moveCount).toBe(1);
      expect(result.moves).toEqual([invertMove(move)]);
    }
  });

  it('solves Checkerboard (6 HTM), Cube-in-a-Cube, and Superflip cleanly within <= 22 HTM', () => {
    const tables = getKociembaTables();
    expect(CLASSIC_PRESETS).toHaveLength(3);

    for (const preset of CLASSIC_PRESETS) {
      const built = createClassicPresetCube(preset.id);
      const result = solveKociemba(built.facelets, { tables });

      assertValidSolution(built.facelets, result, 22);

      if (preset.id === 'checkerboard') {
        expect(result.moveCount).toBe(6);
      }
      if (preset.id === 'superflip') {
        // Superflip's true optimal distance is 20 HTM
        expect(result.moveCount).toBeGreaterThanOrEqual(20);
        expect(result.moveCount).toBeLessThanOrEqual(22);
      }
    }
  });
});

describe('T3: Direct Phase 1 -> Phase 2 byte-array transition accuracy', () => {
  it('matches extractPhase2Coords on solved and G1 states with length 0 and G1 move sequences', () => {
    const solved = createSolvedCube();
    expect(applyPhase1MovesToPhase2Coords(solved, [], 0)).toEqual({ cp: 0, udep: 0, sp: 0 });

    const rng = createMulberry32(0x3a5e0001);
    for (let trial = 0; trial < 20; trial += 1) {
      const setupMoves: Move[] = [];
      for (let i = 0; i < 10; i += 1) {
        setupMoves.push(readMove(G1_MOVES, Math.floor(rng() * N_G1_MOVES), 'G1_MOVES'));
      }
      const g1State = applyMoves(solved, setupMoves);
      const snapshot = cloneCube(g1State);

      // Zero-length transition
      expect(applyPhase1MovesToPhase2Coords(g1State, [0, 3, 6], 0)).toEqual(
        extractPhase2Coords(g1State),
      );

      // Additional G1 sequence stored inside a larger Uint8Array buffer with trailing sentinel moves
      const extraLen = 1 + Math.floor(rng() * 8);
      const extraMoves: Move[] = [];
      const buffer = new Uint8Array(extraLen + 4);
      buffer.fill(4); // non-G1 move sentinel R' past `extraLen`
      for (let i = 0; i < extraLen; i += 1) {
        const move = readMove(G1_MOVES, Math.floor(rng() * N_G1_MOVES), 'G1_MOVES');
        extraMoves.push(move);
        buffer[i] = moveToPhase1Index(move);
      }

      const actual = applyPhase1MovesToPhase2Coords(g1State, buffer, extraLen);
      const expected = extractPhase2Coords(applyMoves(g1State, extraMoves));
      expect(actual).toEqual(expected);

      // Must not mutate startState
      expect(Array.from(g1State.cp)).toEqual(Array.from(snapshot.cp));
      expect(Array.from(g1State.ep)).toEqual(Array.from(snapshot.ep));
    }
  });

  it('matches extractPhase2Coords across 40 non-G1 start states transitioning into G1 via 1..12 Phase 1 moves', () => {
    const rng = createMulberry32(0x3a5e0002);
    const solved = createSolvedCube();

    for (let trial = 0; trial < 40; trial += 1) {
      // Construct an arbitrary G1 target state
      const g1TargetMoves: Move[] = [];
      for (let i = 0; i < 12; i += 1) {
        g1TargetMoves.push(readMove(G1_MOVES, Math.floor(rng() * N_G1_MOVES), 'G1_MOVES'));
      }
      const g1Target = applyMoves(solved, g1TargetMoves);

      // Shift out of G1 by k random Phase 1 moves (1 <= k <= 12)
      const k = 1 + (trial % 12);
      const shiftOut: Move[] = [];
      for (let i = 0; i < k; i += 1) {
        shiftOut.push(readMove(PHASE1_MOVES, Math.floor(rng() * N_PHASE1_MOVES), 'PHASE1_MOVES'));
      }
      const startState = applyMoves(g1Target, shiftOut);

      // The exact inverse returns startState into g1Target (which is in G1)
      const p1Moves = invertMoves(shiftOut);
      const landed = applyMoves(startState, p1Moves);
      expect(isInG1(landed)).toBe(true);

      const p1Indices = new Uint8Array(p1Moves.length + 3);
      p1Indices.fill(7); // F' trailing sentinel beyond length
      for (let i = 0; i < p1Moves.length; i += 1) {
        p1Indices[i] = moveToPhase1Index(readMove(p1Moves, i, 'p1Moves'));
      }

      const actual = applyPhase1MovesToPhase2Coords(startState, p1Indices, p1Moves.length);
      const expected = extractPhase2Coords(landed);
      expect(actual).toEqual(expected);
    }
  });

  it('matches extractPhase2Coords on real Phase 1 goal prefixes extracted from solved random cubes', () => {
    const tables = getKociembaTables();
    const rng = createMulberry32(0x3a5e0003);

    for (let i = 0; i < 10; i += 1) {
      const startState = generateRandomStateCube(rng);
      const result = solveKociemba(toFacelets(startState), { tables });

      // Find the earliest prefix of result.moves that lands in G1
      let cursor: CubieState = cloneCube(startState);
      let g1PrefixLen = isInG1(cursor) ? 0 : -1;
      for (let step = 0; step < result.moves.length && g1PrefixLen === -1; step += 1) {
        cursor = applyMove(cursor, readMove(result.moves, step, 'result.moves'));
        if (isInG1(cursor)) {
          g1PrefixLen = step + 1;
        }
      }
      expect(g1PrefixLen).toBeGreaterThanOrEqual(0);

      const p1Moves = result.moves.slice(0, g1PrefixLen);
      const p1Indices = p1Moves.map(moveToPhase1Index);
      const actual = applyPhase1MovesToPhase2Coords(startState, p1Indices, p1Indices.length);
      const expected = extractPhase2Coords(applyMoves(startState, p1Moves));
      expect(actual).toEqual(expected);
    }
  });
});

describe('T4: Anti-cheat 50-random-state benchmark (<= 22 HTM, median < 80ms)', () => {
  it('solves 50 freshly constructed history-stripped random-state cubes with 50/50 exactness, <= 22 HTM, and median < 80ms', () => {
    // Warm up one-time table initialization before per-cube timing
    const tables = getKociembaTables();
    const rng = createMulberry32(0x2026c140);

    const reportedTimesMs: number[] = [];
    const wallTimesMs: number[] = [];

    for (let i = 0; i < 50; i += 1) {
      const randomCube = generateRandomStateCube(rng);
      // Strict anti-cheat boundary: pass ONLY the 54-char FaceletString
      const facelets = toFacelets(randomCube);

      const t0 = performance.now();
      const result = solveKociemba(facelets, { tables });
      const wallMs = performance.now() - t0;

      assertValidSolution(facelets, result, 22);
      reportedTimesMs.push(result.solveTimeMs);
      wallTimesMs.push(wallMs);
    }

    expect(reportedTimesMs).toHaveLength(50);
    expect(wallTimesMs).toHaveLength(50);

    const medianReportedMs = computeMedian(reportedTimesMs);
    const medianWallMs = computeMedian(wallTimesMs);

    expect(medianReportedMs).toBeLessThan(80);
    expect(medianWallMs).toBeLessThan(80);
  }, 30_000);
});

describe('T5: History-independent state equivalence', () => {
  it('solves identical FaceletStrings derived from distinct move histories from facelets alone', () => {
    const tables = getKociembaTables();
    const solved = createSolvedCube();

    const equivalentPairs: readonly (readonly [string, readonly Move[], readonly Move[]])[] = [
      [
        'commuting opposite faces',
        ['U', 'D', 'R', 'L', 'F', 'B'],
        ['D', 'U', 'L', 'R', 'B', 'F'],
      ],
      [
        'redundant cancellations and merges',
        ['R', 'U', "R'", "U'", 'F2'],
        ['R', 'R', "R'", 'U', 'U', "U'", "R'", "U'", 'F', 'F', 'L', "L'"],
      ],
      [
        'order-6 sexy-move identity',
        ['R', 'U', "R'", "U'"],
        [
          'R',
          'U',
          "R'",
          "U'",
          'R',
          'U',
          "R'",
          "U'",
          'R',
          'U',
          "R'",
          "U'",
          'R',
          'U',
          "R'",
          "U'",
          'R',
          'U',
          "R'",
          "U'",
          'R',
          'U',
          "R'",
          "U'",
          'R',
          'U',
          "R'",
          "U'",
        ],
      ],
      [
        '4-turn face cycle identity inside conjugate',
        ['F', 'R', 'U', "R'", "U'", "F'"],
        ['F', 'R', 'R', 'R', 'R', 'R', 'U', "R'", "U'", "F'"],
      ],
    ];

    for (const [label, seqA, seqB] of equivalentPairs) {
      expect(formatMoves(seqA), `${label} must use distinct move sequences`).not.toBe(
        formatMoves(seqB),
      );

      const stateA = applyMoves(solved, seqA);
      const stateB = applyMoves(solved, seqB);
      const faceletsA = toFacelets(stateA);
      const faceletsB = toFacelets(stateB);
      expect(faceletsA, `${label} must produce identical FaceletStrings`).toBe(faceletsB);

      const resA = solveKociemba(faceletsA, { tables });
      const resB = solveKociemba(faceletsB, { tables });

      assertValidSolution(faceletsA, resA, 22);
      assertValidSolution(faceletsB, resB, 22);

      // Cross-verify solutions solve the opposite history's resulting cube state
      expect(isSolved(applyMoves(stateB, resA.moves))).toBe(true);
      expect(isSolved(applyMoves(stateA, resB.moves))).toBe(true);
    }
  });
});

describe('T6: Anytime tightening, option validation, and SolveProgress telemetry', () => {
  it('throws RangeError for invalid targetMaxMoves and maxTimeMs option values', () => {
    const tables = getKociembaTables();
    const invalidTargetValues: readonly number[] = [
      -1,
      -20,
      1.5,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
    ];
    for (const targetMaxMoves of invalidTargetValues) {
      const err = captureThrownError(() =>
        solveKociemba(SOLVED_FACELETS, { tables, targetMaxMoves }),
      );
      expect(err, `targetMaxMoves=${String(targetMaxMoves)}`).toBeInstanceOf(RangeError);
    }

    const invalidMaxTimeValues: readonly number[] = [
      -1,
      -0.01,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
    ];
    for (const maxTimeMs of invalidMaxTimeValues) {
      const err = captureThrownError(() => solveKociemba(SOLVED_FACELETS, { tables, maxTimeMs }));
      expect(err, `maxTimeMs=${String(maxTimeMs)}`).toBeInstanceOf(RangeError);
    }
  });

  it('streams valid monotonically well-formed SolveProgress telemetry with non-increasing bestMoveCount', () => {
    const tables = getKociembaTables();
    const cubeInCube = createClassicPresetCube('cube-in-a-cube');
    const events: SolveProgress[] = [];

    const result = solveKociemba(cubeInCube.facelets, {
      tables,
      targetMaxMoves: 18,
      maxTimeMs: 120,
      onProgress: (p) => {
        events.push(p);
      },
    });

    assertValidSolution(cubeInCube.facelets, result, 22);
    expect(events.length).toBeGreaterThanOrEqual(2);

    let prevNodes = 0;
    let prevElapsed = 0;
    let bestSoFar = Number.POSITIVE_INFINITY;
    let sawSearching = false;
    let sawPhase2Solution = false;

    for (const event of events) {
      expect(['searching', 'done']).toContain(event.phase);
      if (event.phase === 'searching') {
        sawSearching = true;
        if (event.subPhase !== undefined) {
          expect(['phase1', 'phase2']).toContain(event.subPhase);
          if (event.subPhase === 'phase2' && event.bestMoveCount !== undefined) {
            sawPhase2Solution = true;
          }
        }
      }
      expect(Number.isInteger(event.currentDepth)).toBe(true);
      expect(event.currentDepth).toBeGreaterThanOrEqual(0);
      expect(event.nodesExplored).toBeDefined();
      if (event.nodesExplored === undefined) {
        throw new Error('Expected SolveProgress.nodesExplored to be defined');
      }
      expect(Number.isInteger(event.nodesExplored)).toBe(true);
      expect(event.nodesExplored).toBeGreaterThanOrEqual(prevNodes);
      prevNodes = event.nodesExplored;

      expect(Number.isFinite(event.elapsedMs)).toBe(true);
      expect(event.elapsedMs).toBeGreaterThanOrEqual(prevElapsed);
      prevElapsed = event.elapsedMs;

      if (event.bestMoveCount !== undefined) {
        expect(Number.isInteger(event.bestMoveCount)).toBe(true);
        expect(event.bestMoveCount).toBeGreaterThan(0);
        expect(event.bestMoveCount).toBeLessThanOrEqual(bestSoFar);
        bestSoFar = event.bestMoveCount;
      }
    }

    expect(sawSearching).toBe(true);
    expect(sawPhase2Solution).toBe(true);

    const lastEvent = events[events.length - 1];
    expect(lastEvent?.phase).toBe('done');
    expect(lastEvent?.bestMoveCount).toBe(result.moveCount);
    expect(lastEvent?.currentDepth).toBe(result.moveCount);
  });

  it('honors boundary targetMaxMoves and maxTimeMs=0 while still returning a valid solution', () => {
    const tables = getKociembaTables();
    const rng = createMulberry32(0x6600aabb);
    const facelets = toFacelets(generateRandomStateCube(rng));

    // maxTimeMs=0 must still find at least one valid solution <= 22 HTM
    const immediateRes = solveKociemba(facelets, {
      tables,
      targetMaxMoves: 22,
      maxTimeMs: 0,
    });
    assertValidSolution(facelets, immediateRes, 22);

    // Tighter target with larger budget also succeeds and remains <= 22 HTM
    const tightenedRes = solveKociemba(facelets, {
      tables,
      targetMaxMoves: 20,
      maxTimeMs: 150,
    });
    assertValidSolution(facelets, tightenedRes, 22);
    expect(tightenedRes.moveCount).toBeLessThanOrEqual(immediateRes.moveCount);
  });
});

describe('T7: Cooperative cancellation in solveKociemba', () => {
  it('throws AbortError immediately on pre-aborted AbortSignal even for SOLVED_FACELETS and invalid facelets', () => {
    const ac = new AbortController();
    ac.abort();

    const errSolved = captureThrownError(() =>
      solveKociemba(SOLVED_FACELETS, { signal: ac.signal }),
    );
    expect(isAbortError(errSolved)).toBe(true);
    expect(errSolved).toBeInstanceOf(DOMException);

    const errInvalid = captureThrownError(() => solveKociemba('BAD', { signal: ac.signal }));
    expect(isAbortError(errInvalid)).toBe(true);
  });

  it('throws AbortError immediately when shouldAbort() is already true', () => {
    const errSolved = captureThrownError(() =>
      solveKociemba(SOLVED_FACELETS, { shouldAbort: () => true }),
    );
    expect(isAbortError(errSolved)).toBe(true);

    const errInvalid = captureThrownError(() =>
      solveKociemba('BAD', { shouldAbort: () => true }),
    );
    expect(isAbortError(errInvalid)).toBe(true);
  });

  it('aborts cleanly mid-search when AbortController.abort() is triggered inside onProgress', () => {
    const tables = getKociembaTables();
    const superflip = createClassicPresetCube('superflip');
    const ac = new AbortController();
    let progressCount = 0;

    const err = captureThrownError(() =>
      solveKociemba(superflip.facelets, {
        tables,
        signal: ac.signal,
        targetMaxMoves: 0,
        maxTimeMs: 5_000,
        onProgress: (p) => {
          progressCount += 1;
          if (p.phase === 'searching') {
            ac.abort();
          }
        },
      }),
    );

    expect(progressCount).toBeGreaterThanOrEqual(1);
    expect(isAbortError(err)).toBe(true);
  });

  it('aborts cleanly mid-search when shouldAbort returns true after N checks', () => {
    const tables = getKociembaTables();
    const superflip = createClassicPresetCube('superflip');
    let checks = 0;

    const err = captureThrownError(() =>
      solveKociemba(superflip.facelets, {
        tables,
        targetMaxMoves: 0,
        maxTimeMs: 5_000,
        shouldAbort: () => {
          checks += 1;
          return checks >= 3;
        },
      }),
    );

    expect(checks).toBeGreaterThanOrEqual(3);
    expect(isAbortError(err)).toBe(true);
  });
});

describe('T8: kociemba.worker.ts message handler and scope attachment in Node', () => {
  it('handles init, solve, invalid facelets, invalid options, and pre-cancelled requestIds via createKociembaWorkerHandler', () => {
    const posted: KociembaWorkerResponse[] = [];
    const handler = createKociembaWorkerHandler((msg) => {
      posted.push(msg);
    });

    // 1. init -> progress(initializing) + ready
    handler({ type: 'init', requestId: 1 });
    const initMsgs = posted.filter((m) => m.requestId === 1);
    expect(
      initMsgs.some((m) => m.type === 'progress' && m.progress.phase === 'initializing'),
    ).toBe(true);
    const readyMsg = initMsgs.find((m) => m.type === 'ready');
    expect(readyMsg).toBeDefined();
    if (readyMsg?.type === 'ready') {
      expect(Number.isFinite(readyMsg.initTimeMs)).toBe(true);
      expect(readyMsg.initTimeMs).toBeGreaterThanOrEqual(0);
    }

    // 2. solve -> progress + verified result
    const preset = createClassicPresetCube('cube-in-a-cube');
    handler({ type: 'solve', requestId: 2, facelets: preset.facelets });
    const solveMsgs = posted.filter((m) => m.requestId === 2);
    expect(solveMsgs.some((m) => m.type === 'progress')).toBe(true);
    expect(solveMsgs.some((m) => m.type === 'progress' && m.progress.phase === 'done')).toBe(true);
    const resultMsg = solveMsgs.find((m) => m.type === 'result');
    expect(resultMsg).toBeDefined();
    if (resultMsg?.type === 'result') {
      assertValidSolution(preset.facelets, resultMsg.result, 22);
    }

    // 3. invalid facelets -> error with code 'INVALID_FACELETS'
    handler({ type: 'solve', requestId: 3, facelets: 'TOO_SHORT' });
    const invalidErr = posted.find((m) => m.requestId === 3 && m.type === 'error');
    expect(invalidErr).toBeDefined();
    if (invalidErr?.type === 'error') {
      expect(invalidErr.code).toBe('INVALID_FACELETS');
      expect(invalidErr.message.length).toBeGreaterThan(0);
    }

    // 4. invalid search option -> error with code 'WORKER_ERROR'
    handler({ type: 'solve', requestId: 4, facelets: SOLVED_FACELETS, maxTimeMs: -10 });
    const optionErr = posted.find((m) => m.requestId === 4 && m.type === 'error');
    expect(optionErr).toBeDefined();
    if (optionErr?.type === 'error') {
      expect(optionErr.code).toBe('WORKER_ERROR');
      expect(optionErr.message.length).toBeGreaterThan(0);
    }

    // 5. pre-cancelled requestId -> cancelled (and no result/error)
    handler({ type: 'cancel', requestId: 5 });
    handler({ type: 'solve', requestId: 5, facelets: preset.facelets });
    const cancelMsgs = posted.filter((m) => m.requestId === 5);
    expect(cancelMsgs).toEqual([{ type: 'cancelled', requestId: 5 }]);
  });

  it('attaches to KociembaWorkerScope and cleanly removes listener on detach', () => {
    const scope = createMockWorkerScope();
    const detach = attachKociembaWorker(scope);
    expect(scope.listenerCount()).toBe(1);

    scope.dispatch({ type: 'init', requestId: 10 });
    expect(scope.posted.some((m) => m.requestId === 10 && m.type === 'ready')).toBe(true);

    const singleMoveFacelets = toFacelets(applyMove(createSolvedCube(), 'R'));
    scope.dispatch({ type: 'solve', requestId: 11, facelets: singleMoveFacelets });
    const resultMsg = scope.posted.find((m) => m.requestId === 11 && m.type === 'result');
    expect(resultMsg).toBeDefined();
    if (resultMsg?.type === 'result') {
      assertValidSolution(singleMoveFacelets, resultMsg.result, 1);
      expect(resultMsg.result.moves).toEqual(["R'"]);
    }

    const countBeforeDetach = scope.posted.length;
    detach();
    expect(scope.listenerCount()).toBe(0);

    // Subsequent messages must not be processed after detach
    scope.dispatch({ type: 'init', requestId: 12 });
    expect(scope.posted).toHaveLength(countBeforeDetach);
  });
});

describe('T9: KociembaSolverAdapter lifecycle, lazy init, validation, and handler-backed E2E solve', () => {
  it('constructs lazily without spawning worker, exposes mode="fast", shares concurrent init(), and memoizes ready state', async () => {
    const mockWorker = createMockWorker();
    const createWorker = vi.fn<() => WorkerLike>(() => mockWorker);
    const adapter: SolverAdapter = new KociembaSolverAdapter({ createWorker });

    expect(adapter.mode).toBe('fast');
    expect(createWorker).not.toHaveBeenCalled();

    const progressA: SolveProgress[] = [];
    const initA = adapter.init((p) => {
      progressA.push(p);
    });
    const initB = adapter.init();

    expect(createWorker).toHaveBeenCalledTimes(1);
    expect(mockWorker.sent).toHaveLength(1);
    const initReq = mockWorker.sent[0];
    expect(initReq?.type).toBe('init');
    if (initReq === undefined || initReq.type !== 'init') {
      throw new Error('Expected init request');
    }

    mockWorker.emitMessage({
      type: 'progress',
      requestId: initReq.requestId,
      progress: {
        phase: 'initializing',
        currentDepth: 0,
        nodesExplored: 0,
        elapsedMs: 5,
      },
    });
    mockWorker.emitMessage({
      type: 'ready',
      requestId: initReq.requestId,
      initTimeMs: 42,
    });

    await Promise.all([initA, initB]);
    expect(progressA.some((p) => p.phase === 'initializing')).toBe(true);

    // Subsequent init() resolves immediately without posting a second init request
    await adapter.init();
    expect(createWorker).toHaveBeenCalledTimes(1);
    expect(mockWorker.sent).toHaveLength(1);

    adapter.dispose();
  });

  it('short-circuits SOLVED_FACELETS without spawning worker and rejects invalid facelets with KociembaSolverError', async () => {
    const mockWorker = createMockWorker();
    const createWorker = vi.fn<() => WorkerLike>(() => mockWorker);
    const adapter = new KociembaSolverAdapter({ createWorker });
    const ac = new AbortController();

    const progressEvents: SolveProgress[] = [];
    const solvedRes = await adapter.solve(SOLVED_FACELETS, {
      signal: ac.signal,
      onProgress: (p) => {
        progressEvents.push(p);
      },
    });

    expect(solvedRes).toEqual({
      mode: 'fast',
      moves: [],
      moveCount: 0,
      solveTimeMs: 0,
      isProvablyOptimal: false,
    });
    expect(progressEvents.some((p) => p.phase === 'done' && p.bestMoveCount === 0)).toBe(true);
    expect(createWorker).not.toHaveBeenCalled();
    expect(mockWorker.sent).toHaveLength(0);

    // Invalid facelets (INVALID_LENGTH)
    const lengthErr = await captureRejectedError(
      adapter.solve('SHORT', { signal: ac.signal }),
    );
    expect(lengthErr).toBeInstanceOf(KociembaSolverError);
    if (lengthErr instanceof KociembaSolverError) {
      expect(lengthErr.code).toBe('INVALID_FACELETS');
      expect(lengthErr.validationCode).toBe('INVALID_LENGTH');
    }
    expect(createWorker).not.toHaveBeenCalled();

    // Invalid facelets (CORNER_TWIST_PARITY)
    const twisted = createSolvedCube();
    twisted.co[0] = 1;
    const twistErr = await captureRejectedError(
      adapter.solve(toFacelets(twisted), { signal: ac.signal }),
    );
    expect(twistErr).toBeInstanceOf(KociembaSolverError);
    if (twistErr instanceof KociembaSolverError) {
      expect(twistErr.code).toBe('INVALID_FACELETS');
      expect(twistErr.validationCode).toBe('CORNER_TWIST_PARITY');
    }
    expect(createWorker).not.toHaveBeenCalled();

    adapter.dispose();
  });

  it('solves a scrambled FaceletString end-to-end via handler-backed mock worker while streaming SolveProgress', async () => {
    const adapter = new KociembaSolverAdapter({
      createWorker: () => {
        let handler: ((req: KociembaWorkerRequest) => void) | null = null;
        const worker = createMockWorker((req, ctrl) => {
          handler ??= createKociembaWorkerHandler((resp) => {
            ctrl.emitMessage(resp);
          });
          const activeHandler = handler;
          queueMicrotask(() => {
            activeHandler(req);
          });
        });
        return worker;
      },
    });

    const rng = createMulberry32(0x9a10e2e1);
    const facelets = toFacelets(generateRandomStateCube(rng));
    const ac = new AbortController();
    const progressEvents: SolveProgress[] = [];

    const result = await adapter.solve(facelets, {
      signal: ac.signal,
      targetMaxMoves: 20,
      maxTimeMs: 120,
      onProgress: (p) => {
        progressEvents.push(p);
      },
    });

    assertValidSolution(facelets, result, 22);
    expect(progressEvents.some((p) => p.phase === 'initializing')).toBe(true);
    expect(progressEvents.some((p) => p.phase === 'done')).toBe(true);

    adapter.dispose();
  });
});

describe('T10: KociembaSolverAdapter cancellation, concurrency, errors, and dispose() teardown', () => {
  it('rejects pre-aborted AbortSignal without spawning worker or posting messages', async () => {
    const mockWorker = createMockWorker();
    const createWorker = vi.fn<() => WorkerLike>(() => mockWorker);
    const adapter = new KociembaSolverAdapter({ createWorker });

    const ac = new AbortController();
    ac.abort();

    const scrambled = createClassicPresetCube('checkerboard').facelets;
    const err = await captureRejectedError(adapter.solve(scrambled, { signal: ac.signal }));
    expect(isAbortError(err)).toBe(true);
    expect(createWorker).not.toHaveBeenCalled();
    expect(mockWorker.sent).toHaveLength(0);

    adapter.dispose();
  });

  it('sends cancel on mid-solve AbortSignal.abort(), rejects with AbortError, ignores late responses, and allows subsequent solves', async () => {
    const mockWorker = createMockWorker();
    const adapter = new KociembaSolverAdapter({ createWorker: () => mockWorker });

    const initP = adapter.init();
    const initReq = mockWorker.sent[0];
    if (initReq === undefined || initReq.type !== 'init') {
      throw new Error('Expected init request');
    }
    mockWorker.emitMessage({ type: 'ready', requestId: initReq.requestId, initTimeMs: 1 });
    await initP;

    const ac1 = new AbortController();
    const progress1: SolveProgress[] = [];
    const facelets = toFacelets(applyMove(createSolvedCube(), 'U'));
    const solve1P = adapter.solve(facelets, {
      signal: ac1.signal,
      onProgress: (p) => {
        progress1.push(p);
      },
    });
    const solve1Outcome = solve1P.then(
      () => null,
      (err: unknown) => err,
    );

    await flushMicrotasks();
    const solveReq1 = mockWorker.sent.find((m) => m.type === 'solve');
    expect(solveReq1).toBeDefined();
    if (solveReq1 === undefined) {
      throw new Error('Expected solve request');
    }

    ac1.abort();
    const err1 = await solve1Outcome;
    expect(isAbortError(err1)).toBe(true);

    const cancelReq = mockWorker.sent.find(
      (m) => m.type === 'cancel' && m.requestId === solveReq1.requestId,
    );
    expect(cancelReq).toBeDefined();

    // Late stale responses for cancelled requestId must be ignored
    const countAtAbort = progress1.length;
    mockWorker.emitMessage({
      type: 'progress',
      requestId: solveReq1.requestId,
      progress: {
        phase: 'searching',
        subPhase: 'phase1',
        currentDepth: 4,
        nodesExplored: 100,
        elapsedMs: 10,
      },
    });
    mockWorker.emitMessage({
      type: 'result',
      requestId: solveReq1.requestId,
      result: {
        mode: 'fast',
        moves: ["U'"],
        moveCount: 1,
        solveTimeMs: 10,
        isProvablyOptimal: false,
      },
    });
    expect(progress1).toHaveLength(countAtAbort);

    // Subsequent solve succeeds normally
    const ac2 = new AbortController();
    const solve2P = adapter.solve(facelets, { signal: ac2.signal });
    await flushMicrotasks();
    const solveReqs = mockWorker.sent.filter((m) => m.type === 'solve');
    const solveReq2 = solveReqs[solveReqs.length - 1];
    if (solveReq2 === undefined) {
      throw new Error('Expected second solve request');
    }
    const expectedResult: SolveResult = {
      mode: 'fast',
      moves: ["U'"],
      moveCount: 1,
      solveTimeMs: 2,
      isProvablyOptimal: false,
    };
    mockWorker.emitMessage({
      type: 'result',
      requestId: solveReq2.requestId,
      result: expectedResult,
    });
    expect(await solve2P).toEqual(expectedResult);

    // Worker-initiated 'cancelled' response rejects with AbortError
    const ac3 = new AbortController();
    const solve3P = adapter.solve(facelets, { signal: ac3.signal });
    const solve3Outcome = solve3P.then(
      () => null,
      (err: unknown) => err,
    );
    await flushMicrotasks();
    const solveReqs3 = mockWorker.sent.filter((m) => m.type === 'solve');
    const solveReq3 = solveReqs3[solveReqs3.length - 1];
    if (solveReq3 === undefined) {
      throw new Error('Expected third solve request');
    }
    mockWorker.emitMessage({ type: 'cancelled', requestId: solveReq3.requestId });
    expect(isAbortError(await solve3Outcome)).toBe(true);

    adapter.dispose();
  });

  it('cancels prior active solve when a concurrent solve() starts', async () => {
    const mockWorker = createMockWorker();
    const adapter = new KociembaSolverAdapter({ createWorker: () => mockWorker });

    const initP = adapter.init();
    const initReq = mockWorker.sent[0];
    if (initReq === undefined || initReq.type !== 'init') {
      throw new Error('Expected init request');
    }
    mockWorker.emitMessage({ type: 'ready', requestId: initReq.requestId, initTimeMs: 1 });
    await initP;

    const ac1 = new AbortController();
    const ac2 = new AbortController();
    const facelets1 = toFacelets(applyMove(createSolvedCube(), 'R'));
    const facelets2 = toFacelets(applyMove(createSolvedCube(), 'F'));

    const solve1P = adapter.solve(facelets1, { signal: ac1.signal });
    const solve1Outcome = solve1P.then(
      () => null,
      (err: unknown) => err,
    );
    await flushMicrotasks();

    const solveReq1 = mockWorker.sent.find((m) => m.type === 'solve');
    if (solveReq1 === undefined) {
      throw new Error('Expected first solve request');
    }

    const solve2P = adapter.solve(facelets2, { signal: ac2.signal });
    await flushMicrotasks();

    // First solve must reject with AbortError and post cancel for its requestId
    const err1 = await solve1Outcome;
    expect(isAbortError(err1)).toBe(true);
    expect(
      mockWorker.sent.some(
        (m) => m.type === 'cancel' && m.requestId === solveReq1.requestId,
      ),
    ).toBe(true);

    const solveReqs = mockWorker.sent.filter((m) => m.type === 'solve');
    expect(solveReqs).toHaveLength(2);
    const solveReq2 = solveReqs[1];
    if (solveReq2 === undefined) {
      throw new Error('Expected second solve request');
    }
    expect(solveReq2.facelets).toBe(facelets2);

    const result2: SolveResult = {
      mode: 'fast',
      moves: ["F'"],
      moveCount: 1,
      solveTimeMs: 1,
      isProvablyOptimal: false,
    };
    mockWorker.emitMessage({
      type: 'result',
      requestId: solveReq2.requestId,
      result: result2,
    });
    expect(await solve2P).toEqual(result2);

    adapter.dispose();
  });

  it('rejects pending init/solve on worker error responses and error events, and allows init() retry', async () => {
    const workers: MockWorkerController[] = [];
    const adapter = new KociembaSolverAdapter({
      createWorker: () => {
        const w = createMockWorker();
        workers.push(w);
        return w;
      },
    });

    // 1. Worker 'error' message during init -> rejects with KociembaSolverError and resets init state
    const init1P = adapter.init();
    const init1Outcome = init1P.then(
      () => null,
      (err: unknown) => err,
    );
    const worker1 = workers[workers.length - 1];
    if (worker1 === undefined) {
      throw new Error('Expected worker1');
    }
    const initReq1 = worker1.sent.find((m) => m.type === 'init');
    if (initReq1 === undefined) {
      throw new Error('Expected initReq1');
    }
    worker1.emitMessage({
      type: 'error',
      requestId: initReq1.requestId,
      message: 'Table init failed',
      code: 'WORKER_ERROR',
    });
    const init1Err = await init1Outcome;
    expect(init1Err).toBeInstanceOf(KociembaSolverError);
    if (init1Err instanceof KociembaSolverError) {
      expect(init1Err.code).toBe('WORKER_ERROR');
      expect(init1Err.message).toContain('Table init failed');
    }

    // 2. Retry init -> worker 'error' event -> rejects with KociembaSolverError and resets init state
    const init2P = adapter.init();
    const init2Outcome = init2P.then(
      () => null,
      (err: unknown) => err,
    );
    const worker2 = workers[workers.length - 1];
    if (worker2 === undefined) {
      throw new Error('Expected worker2');
    }
    worker2.emitError({ message: 'Uncaught worker crash' });
    const init2Err = await init2Outcome;
    expect(init2Err).toBeInstanceOf(KociembaSolverError);
    if (init2Err instanceof KociembaSolverError) {
      expect(init2Err.code).toBe('WORKER_ERROR');
    }

    // 3. Retry init -> succeeds on 'ready'
    const init3P = adapter.init();
    const worker3 = workers[workers.length - 1];
    if (worker3 === undefined) {
      throw new Error('Expected worker3');
    }
    const initReqs3 = worker3.sent.filter((m) => m.type === 'init');
    const latestInitReq = initReqs3[initReqs3.length - 1];
    if (latestInitReq === undefined) {
      throw new Error('Expected retry init request');
    }
    worker3.emitMessage({
      type: 'ready',
      requestId: latestInitReq.requestId,
      initTimeMs: 3,
    });
    await init3P;

    // 4. Worker 'error' message during solve -> rejects with KociembaSolverError('SEARCH_FAILED')
    const ac1 = new AbortController();
    const facelets = toFacelets(applyMove(createSolvedCube(), 'L'));
    const solveErrP = adapter.solve(facelets, { signal: ac1.signal });
    const solveErrOutcome = solveErrP.then(
      () => null,
      (err: unknown) => err,
    );
    await flushMicrotasks();
    const solveReq1 = worker3.sent.find((m) => m.type === 'solve');
    if (solveReq1 === undefined) {
      throw new Error('Expected solveReq1');
    }
    worker3.emitMessage({
      type: 'error',
      requestId: solveReq1.requestId,
      message: 'Search failure',
      code: 'SEARCH_FAILED',
    });
    const solveErr = await solveErrOutcome;
    expect(solveErr).toBeInstanceOf(KociembaSolverError);
    if (solveErr instanceof KociembaSolverError) {
      expect(solveErr.code).toBe('SEARCH_FAILED');
    }

    // 5. Worker 'error' event during solve -> rejects with KociembaSolverError('WORKER_ERROR')
    const ac2 = new AbortController();
    const solveCrashP = adapter.solve(facelets, { signal: ac2.signal });
    const solveCrashOutcome = solveCrashP.then(
      () => null,
      (err: unknown) => err,
    );
    await flushMicrotasks();
    worker3.emitError({ message: 'Worker died mid-solve' });
    const crashErr = await solveCrashOutcome;
    expect(crashErr).toBeInstanceOf(KociembaSolverError);
    if (crashErr instanceof KociembaSolverError) {
      expect(crashErr.code).toBe('WORKER_ERROR');
    }

    adapter.dispose();
  });

  it('dispose() detaches listeners, calls terminate(), rejects in-flight init/solve, is idempotent, and rejects subsequent calls', async () => {
    // Part A: dispose() during in-flight init
    const initWorker = createMockWorker();
    const initAdapter = new KociembaSolverAdapter({ createWorker: () => initWorker });
    const pendingInit = initAdapter.init();
    const pendingInitOutcome = pendingInit.then(
      () => null,
      (err: unknown) => err,
    );

    expect(initWorker.getMessageListenerCount()).toBe(1);
    expect(initWorker.getErrorListenerCount()).toBe(1);

    initAdapter.dispose();
    const initDisposeErr = await pendingInitOutcome;
    expect(initDisposeErr).toBeInstanceOf(KociembaSolverError);
    if (initDisposeErr instanceof KociembaSolverError) {
      expect(initDisposeErr.code).toBe('WORKER_ERROR');
    }
    expect(initWorker.getTerminateCalls()).toBe(1);
    expect(initWorker.getMessageListenerCount()).toBe(0);
    expect(initWorker.getErrorListenerCount()).toBe(0);

    // Part B: dispose() during in-flight solve + idempotency + post-dispose rejection
    const solveWorker = createMockWorker();
    const adapter = new KociembaSolverAdapter({ createWorker: () => solveWorker });
    const initP = adapter.init();
    const initReq = solveWorker.sent[0];
    if (initReq === undefined || initReq.type !== 'init') {
      throw new Error('Expected init request');
    }
    solveWorker.emitMessage({ type: 'ready', requestId: initReq.requestId, initTimeMs: 1 });
    await initP;

    const ac = new AbortController();
    const facelets = toFacelets(applyMove(createSolvedCube(), 'B'));
    const inFlightSolve = adapter.solve(facelets, { signal: ac.signal });
    const inFlightSolveOutcome = inFlightSolve.then(
      () => null,
      (err: unknown) => err,
    );
    await flushMicrotasks();

    adapter.dispose();
    const solveDisposeErr = await inFlightSolveOutcome;
    expect(isAbortError(solveDisposeErr)).toBe(true);
    expect(solveWorker.getTerminateCalls()).toBe(1);
    expect(solveWorker.getMessageListenerCount()).toBe(0);
    expect(solveWorker.getErrorListenerCount()).toBe(0);

    // Idempotent second dispose()
    adapter.dispose();
    expect(solveWorker.getTerminateCalls()).toBe(1);

    // Subsequent init() and solve() reject with KociembaSolverError('WORKER_ERROR')
    const postInitErr = await captureRejectedError(adapter.init());
    expect(postInitErr).toBeInstanceOf(KociembaSolverError);
    if (postInitErr instanceof KociembaSolverError) {
      expect(postInitErr.code).toBe('WORKER_ERROR');
    }

    const postSolveErr = await captureRejectedError(
      adapter.solve(facelets, { signal: new AbortController().signal }),
    );
    expect(postSolveErr).toBeInstanceOf(KociembaSolverError);
    if (postSolveErr instanceof KociembaSolverError) {
      expect(postSolveErr.code).toBe('WORKER_ERROR');
    }
  });
});

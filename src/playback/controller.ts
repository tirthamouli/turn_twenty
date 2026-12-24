import {
  applyMove,
  applyMoves,
  cloneCube,
  createSolvedCube,
  FaceletError,
  fromFacelets,
  invertMove,
  isMove,
  isSolved,
  NotationError,
  SOLVED_FACELETS,
  toFacelets,
  validateCubieState,
  validateFacelets,
} from '../core';
import type { CubieState, FaceletString, Move, SolveResult, SolverMode } from '../core';
import {
  DEFAULT_SPEED_MULTIPLIER,
  evaluateEasing,
  getMoveDurationMs,
  isInstantSpeed,
  isLinearEasing,
  normalizeSpeedMultiplier,
  rescaleActiveAnimationDuration,
} from './speed';
import type {
  ActiveAnimation,
  ApplyScrambleOptions,
  LoadSolutionOptions,
  MoveSource,
  PlaybackControllerOptions,
  PlaybackListener,
  PlaybackSnapshot,
  PlaybackStatus,
  QueuedMove,
} from './types';

const COMPLETION_EPSILON_MS = 1e-9;
const EMPTY_MOVES: readonly Move[] = Object.freeze([]);

function normalizeZero(value: number): number {
  return value === 0 ? 0 : value;
}

function assertValidMoves(moves: readonly Move[]): void {
  for (let i = 0; i < moves.length; i += 1) {
    const move = moves[i];
    if (move === undefined || !isMove(move)) {
      throw new NotationError(String(move), i);
    }
  }
}

function cloneSolveResult(result: SolveResult): SolveResult {
  return {
    ...result,
    moves: [...result.moves],
  };
}

function parseValidatedFacelets(facelets: FaceletString): CubieState {
  const result = validateFacelets(facelets);
  if (!result.valid) {
    throw new FaceletError(
      result.code ?? 'INVALID_CUBIE',
      result.error ?? 'Invalid facelet string',
    );
  }
  return fromFacelets(facelets);
}

function cloneValidatedCubieState(state: CubieState): CubieState {
  const result = validateCubieState(state);
  if (!result.valid) {
    throw new FaceletError(
      result.code ?? 'INVALID_CUBIE',
      result.error ?? 'Invalid cubie state',
    );
  }
  return cloneCube(state);
}

export class PlaybackController {
  private cubeState: CubieState;
  private scrambleSnapshot: FaceletString;
  private solution: readonly Move[] = [];
  private cursorIndex = 0;
  private status: PlaybackStatus = 'idle';
  private speedMultiplier: number;
  private reducedMotion: boolean;
  private activeSolverMode: SolverMode | null = null;
  private comparisonCache: Partial<Record<SolverMode, SolveResult>> = {};
  private activeAnimation: ActiveAnimation | null = null;
  private queue: QueuedMove[] = [];
  private rehydrateVersion = 0;
  private nextAnimationId = 1;
  private readonly listeners = new Set<PlaybackListener>();
  private snapshot: PlaybackSnapshot;

  constructor(options?: PlaybackControllerOptions) {
    const initialFacelets = options?.initialFacelets ?? SOLVED_FACELETS;
    this.cubeState = parseValidatedFacelets(initialFacelets);
    this.scrambleSnapshot = toFacelets(this.cubeState);
    this.speedMultiplier = normalizeSpeedMultiplier(
      options?.speedMultiplier ?? DEFAULT_SPEED_MULTIPLIER,
    );
    this.reducedMotion = Boolean(options?.reducedMotion);
    this.snapshot = this.buildSnapshot();
  }

  readonly getSnapshot = (): PlaybackSnapshot => this.snapshot;

  readonly subscribe = (listener: PlaybackListener): (() => void) => {
    this.listeners.add(listener);
    return (): void => {
      this.listeners.delete(listener);
    };
  };

  setSpeed(speedMultiplier: number): void {
    const normalized = normalizeSpeedMultiplier(speedMultiplier);
    this.speedMultiplier = normalized;

    if (isInstantSpeed(this.speedMultiplier, this.reducedMotion)) {
      this.drainInstant();
    } else if (this.activeAnimation !== null) {
      const active = this.activeAnimation;
      const newDurationMs = getMoveDurationMs(
        active.move,
        this.speedMultiplier,
        this.reducedMotion,
      );
      const rescaled = rescaleActiveAnimationDuration(
        active.elapsedMs,
        active.durationMs,
        newDurationMs,
      );
      const progress = normalizeZero(
        rescaled.durationMs > 0
          ? Math.max(0, Math.min(1, rescaled.elapsedMs / rescaled.durationMs))
          : 1,
      );
      const linearEasing = isLinearEasing(this.speedMultiplier);
      this.activeAnimation = {
        id: active.id,
        move: active.move,
        source: active.source,
        solutionIndex: active.solutionIndex,
        durationMs: rescaled.durationMs,
        elapsedMs: rescaled.elapsedMs,
        progress,
        easedProgress: evaluateEasing(progress, linearEasing),
        linearEasing,
      };
    }

    this.commitAndNotify();
  }

  setReducedMotion(reducedMotion: boolean): void {
    if (reducedMotion === this.reducedMotion) {
      return;
    }
    this.reducedMotion = reducedMotion;
    if (this.reducedMotion) {
      this.drainInstant();
    }
    this.commitAndNotify();
  }

  enqueueMove(move: Move): void {
    this.enqueueMoves([move]);
  }

  enqueueMoves(moves: readonly Move[]): void {
    assertValidMoves(moves);
    if (moves.length === 0) {
      return;
    }

    this.clearSolutionContext();
    this.queue = this.queue.filter(
      (item) => item.source !== 'solution-forward' && item.source !== 'solution-backward',
    );

    if (this.activeAnimation === null) {
      this.scrambleSnapshot = toFacelets(this.cubeState);
    }

    if (
      this.activeAnimation === null &&
      isInstantSpeed(this.speedMultiplier, this.reducedMotion)
    ) {
      this.cubeState = applyMoves(this.cubeState, moves);
      this.scrambleSnapshot = toFacelets(this.cubeState);
      this.rehydrateVersion += 1;
    } else {
      for (const move of moves) {
        this.queue.push({
          id: this.allocateAnimationId(),
          move,
          source: 'manual',
          solutionIndex: null,
        });
      }
      this.pumpNext();
    }

    this.commitAndNotify();
  }

  setScramble(target: FaceletString | CubieState): void {
    const nextCube =
      typeof target === 'string'
        ? parseValidatedFacelets(target)
        : cloneValidatedCubieState(target);

    this.activeAnimation = null;
    this.queue = [];
    this.clearSolutionContext();
    this.cubeState = nextCube;
    this.scrambleSnapshot = toFacelets(this.cubeState);
    this.rehydrateVersion += 1;
    this.commitAndNotify();
  }

  applyScramble(moves: readonly Move[], options?: ApplyScrambleOptions): void {
    assertValidMoves(moves);
    const animate = options?.animate ?? false;
    const fromSolved = options?.fromSolved ?? true;

    this.activeAnimation = null;
    this.queue = [];
    this.clearSolutionContext();

    const baseState = fromSolved ? createSolvedCube() : cloneCube(this.cubeState);

    if (
      moves.length === 0 ||
      !animate ||
      isInstantSpeed(this.speedMultiplier, this.reducedMotion)
    ) {
      this.cubeState = applyMoves(baseState, moves);
      this.scrambleSnapshot = toFacelets(this.cubeState);
      this.rehydrateVersion += 1;
    } else {
      this.cubeState = baseState;
      this.scrambleSnapshot = toFacelets(baseState);
      this.rehydrateVersion += 1;
      for (const move of moves) {
        this.queue.push({
          id: this.allocateAnimationId(),
          move,
          source: 'scramble',
          solutionIndex: null,
        });
      }
      this.pumpNext();
    }

    this.commitAndNotify();
  }

  cacheSolveResult(result: SolveResult): void {
    assertValidMoves(result.moves);
    const cloned = cloneSolveResult(result);
    this.comparisonCache = {
      ...this.comparisonCache,
      [cloned.mode]: cloned,
    };
    this.commitAndNotify();
  }

  loadSolution(result: SolveResult, options?: LoadSolutionOptions): void {
    assertValidMoves(result.moves);
    const cloned = cloneSolveResult(result);
    this.comparisonCache = {
      ...this.comparisonCache,
      [cloned.mode]: cloned,
    };

    this.activeAnimation = null;
    this.queue = [];
    this.cubeState = fromFacelets(this.scrambleSnapshot);
    this.solution = cloned.moves;
    this.cursorIndex = 0;
    this.activeSolverMode = cloned.mode;
    this.status = 'idle';
    this.rehydrateVersion += 1;

    if (options?.autoPlay === true && this.solution.length > 0) {
      if (isInstantSpeed(this.speedMultiplier, this.reducedMotion)) {
        this.cubeState = applyMoves(fromFacelets(this.scrambleSnapshot), this.solution);
        this.cursorIndex = this.solution.length;
        this.status = 'idle';
      } else {
        this.status = 'playing';
        this.pumpNext();
      }
    }

    this.commitAndNotify();
  }

  selectSolverResult(mode: SolverMode, options?: LoadSolutionOptions): boolean {
    const cached = this.comparisonCache[mode];
    if (cached === undefined) {
      return false;
    }
    this.loadSolution(cached, options);
    return true;
  }

  play(): void {
    if (this.solution.length === 0) {
      return;
    }

    if (
      this.cursorIndex >= this.solution.length &&
      this.activeAnimation === null &&
      this.queue.length === 0
    ) {
      this.cubeState = fromFacelets(this.scrambleSnapshot);
      this.cursorIndex = 0;
      this.rehydrateVersion += 1;
    }

    if (
      isInstantSpeed(this.speedMultiplier, this.reducedMotion) &&
      this.activeAnimation === null
    ) {
      this.cubeState = applyMoves(fromFacelets(this.scrambleSnapshot), this.solution);
      this.cursorIndex = this.solution.length;
      this.status = 'idle';
      this.rehydrateVersion += 1;
      this.commitAndNotify();
      return;
    }

    this.status = 'playing';
    this.pumpNext();
    this.commitAndNotify();
  }

  pause(): void {
    if (this.status !== 'playing') {
      return;
    }
    this.status = 'paused';
    this.commitAndNotify();
  }

  stepForward(): boolean {
    const plannedCursor = this.getPlannedCursor();
    if (this.solution.length === 0 || plannedCursor >= this.solution.length) {
      return false;
    }
    const move = this.solution[plannedCursor];
    if (move === undefined) {
      return false;
    }

    if (this.status === 'playing') {
      this.status = 'paused';
    }

    if (
      this.activeAnimation === null &&
      isInstantSpeed(this.speedMultiplier, this.reducedMotion)
    ) {
      this.cubeState = applyMove(this.cubeState, move);
      this.cursorIndex = plannedCursor + 1;
      this.rehydrateVersion += 1;
    } else {
      this.queue.push({
        id: this.allocateAnimationId(),
        move,
        source: 'solution-forward',
        solutionIndex: plannedCursor,
      });
      this.pumpNext();
    }

    this.commitAndNotify();
    return true;
  }

  stepBackward(): boolean {
    const plannedCursor = this.getPlannedCursor();
    if (this.solution.length === 0 || plannedCursor <= 0) {
      return false;
    }
    const targetIndex = plannedCursor - 1;
    const targetMove = this.solution[targetIndex];
    if (targetMove === undefined) {
      return false;
    }
    const inverted = invertMove(targetMove);

    if (this.status === 'playing') {
      this.status = 'paused';
    }

    if (
      this.activeAnimation === null &&
      isInstantSpeed(this.speedMultiplier, this.reducedMotion)
    ) {
      this.cubeState = applyMove(this.cubeState, inverted);
      this.cursorIndex = targetIndex;
      this.rehydrateVersion += 1;
    } else {
      this.queue.push({
        id: this.allocateAnimationId(),
        move: inverted,
        source: 'solution-backward',
        solutionIndex: targetIndex,
      });
      this.pumpNext();
    }

    this.commitAndNotify();
    return true;
  }

  scrubTo(index: number): void {
    if (!Number.isFinite(index)) {
      throw new RangeError(`Scrub index must be finite, received ${String(index)}`);
    }
    const clamped = Math.max(0, Math.min(this.solution.length, Math.trunc(index)));

    this.activeAnimation = null;
    this.queue = [];
    this.status = 'idle';
    this.cursorIndex = clamped;
    this.cubeState = applyMoves(
      fromFacelets(this.scrambleSnapshot),
      this.solution.slice(0, clamped),
    );
    this.rehydrateVersion += 1;
    this.commitAndNotify();
  }

  resetToScramble(): void {
    this.scrubTo(0);
  }

  resetToSolved(): void {
    this.activeAnimation = null;
    this.queue = [];
    this.clearSolutionContext();
    this.cubeState = createSolvedCube();
    this.scrambleSnapshot = SOLVED_FACELETS;
    this.rehydrateVersion += 1;
    this.commitAndNotify();
  }

  advance(deltaMs: number): readonly Move[] {
    if (!Number.isFinite(deltaMs) || deltaMs < 0) {
      throw new RangeError(
        `advance deltaMs must be a finite non-negative number, received ${String(deltaMs)}`,
      );
    }
    if (deltaMs === 0 || this.activeAnimation === null) {
      return EMPTY_MOVES;
    }

    let remainingDelta = deltaMs;
    let completed: Move[] | null = null;

    while (this.activeAnimation !== null) {
      const active = this.activeAnimation;
      const neededMs = active.durationMs - active.elapsedMs;

      if (remainingDelta + COMPLETION_EPSILON_MS >= neededMs) {
        remainingDelta = Math.max(0, remainingDelta - Math.max(0, neededMs));
        this.activeAnimation = null;
        this.commitMoveRecord(active.move, active.source, active.solutionIndex);
        if (completed === null) {
          completed = [active.move];
        } else {
          completed.push(active.move);
        }
        this.pumpNext();
        if (remainingDelta <= COMPLETION_EPSILON_MS) {
          break;
        }
      } else {
        const nextElapsed = normalizeZero(
          Math.min(active.durationMs, active.elapsedMs + remainingDelta),
        );
        const progress = normalizeZero(
          Math.max(0, Math.min(1, nextElapsed / active.durationMs)),
        );
        this.activeAnimation = {
          id: active.id,
          move: active.move,
          source: active.source,
          solutionIndex: active.solutionIndex,
          durationMs: active.durationMs,
          elapsedMs: nextElapsed,
          progress,
          easedProgress: evaluateEasing(progress, active.linearEasing),
          linearEasing: active.linearEasing,
        };
        break;
      }
    }

    if (completed === null) {
      this.snapshot = {
        ...this.snapshot,
        activeAnimation: this.activeAnimation,
      };
      return EMPTY_MOVES;
    }

    this.commitAndNotify();
    return completed;
  }

  completeActiveAnimation(): Move | null {
    if (this.activeAnimation === null) {
      return null;
    }
    const active = this.activeAnimation;
    this.activeAnimation = null;
    this.commitMoveRecord(active.move, active.source, active.solutionIndex);
    this.pumpNext();
    this.rehydrateVersion += 1;
    this.commitAndNotify();
    return active.move;
  }

  private allocateAnimationId(): number {
    const id = this.nextAnimationId;
    this.nextAnimationId += 1;
    return id;
  }

  private clearSolutionContext(): void {
    this.status = 'idle';
    this.solution = [];
    this.cursorIndex = 0;
    this.activeSolverMode = null;
    this.comparisonCache = {};
  }

  private getPlannedCursor(): number {
    let planned = this.cursorIndex;
    if (this.activeAnimation !== null) {
      if (
        this.activeAnimation.source === 'solution-forward' &&
        this.activeAnimation.solutionIndex !== null
      ) {
        planned = this.activeAnimation.solutionIndex + 1;
      } else if (
        this.activeAnimation.source === 'solution-backward' &&
        this.activeAnimation.solutionIndex !== null
      ) {
        planned = this.activeAnimation.solutionIndex;
      }
    }
    for (const item of this.queue) {
      if (item.source === 'solution-forward' && item.solutionIndex !== null) {
        planned = item.solutionIndex + 1;
      } else if (item.source === 'solution-backward' && item.solutionIndex !== null) {
        planned = item.solutionIndex;
      }
    }
    return planned;
  }

  private createActiveAnimation(item: QueuedMove): ActiveAnimation {
    const durationMs = getMoveDurationMs(
      item.move,
      this.speedMultiplier,
      this.reducedMotion,
    );
    const linearEasing = isLinearEasing(this.speedMultiplier);
    return {
      id: item.id,
      move: item.move,
      source: item.source,
      solutionIndex: item.solutionIndex,
      durationMs,
      elapsedMs: 0,
      progress: 0,
      easedProgress: 0,
      linearEasing,
    };
  }

  private commitMoveRecord(
    move: Move,
    source: MoveSource,
    solutionIndex: number | null,
  ): void {
    this.cubeState = applyMove(this.cubeState, move);
    if (
      source === 'solution-forward' &&
      solutionIndex !== null &&
      this.solution.length > 0
    ) {
      this.cursorIndex = solutionIndex + 1;
    } else if (
      source === 'solution-backward' &&
      solutionIndex !== null &&
      this.solution.length > 0
    ) {
      this.cursorIndex = solutionIndex;
    } else {
      this.scrambleSnapshot = toFacelets(this.cubeState);
    }
  }

  private pumpNext(): void {
    if (this.activeAnimation !== null) {
      return;
    }
    if (isInstantSpeed(this.speedMultiplier, this.reducedMotion)) {
      return;
    }
    if (this.queue.length > 0) {
      const next = this.queue.shift();
      if (next !== undefined) {
        this.activeAnimation = this.createActiveAnimation(next);
      }
      return;
    }
    if (this.status === 'playing') {
      if (this.cursorIndex < this.solution.length) {
        const move = this.solution[this.cursorIndex];
        if (move !== undefined) {
          this.activeAnimation = this.createActiveAnimation({
            id: this.allocateAnimationId(),
            move,
            source: 'solution-forward',
            solutionIndex: this.cursorIndex,
          });
        }
      } else {
        this.status = 'idle';
      }
    }
  }

  private drainInstant(): void {
    let changed = false;

    if (this.activeAnimation !== null) {
      const active = this.activeAnimation;
      this.activeAnimation = null;
      this.commitMoveRecord(active.move, active.source, active.solutionIndex);
      changed = true;
    }

    while (this.queue.length > 0) {
      const item = this.queue.shift();
      if (item !== undefined) {
        this.commitMoveRecord(item.move, item.source, item.solutionIndex);
        changed = true;
      }
    }

    if (this.status === 'playing') {
      while (this.cursorIndex < this.solution.length) {
        const move = this.solution[this.cursorIndex];
        if (move !== undefined) {
          this.cubeState = applyMove(this.cubeState, move);
        }
        this.cursorIndex += 1;
      }
      this.status = 'idle';
      changed = true;
    }

    if (changed) {
      this.rehydrateVersion += 1;
    }
  }

  private buildSnapshot(): PlaybackSnapshot {
    return {
      scrambleSnapshot: this.scrambleSnapshot,
      solution: this.solution,
      cursorIndex: this.cursorIndex,
      status: this.status,
      speedMultiplier: this.speedMultiplier,
      comparisonCache: { ...this.comparisonCache },
      cubeState: cloneCube(this.cubeState),
      facelets: toFacelets(this.cubeState),
      isSolved: isSolved(this.cubeState),
      reducedMotion: this.reducedMotion,
      activeSolverMode: this.activeSolverMode,
      activeAnimation: this.activeAnimation,
      queue: [...this.queue],
      rehydrateVersion: this.rehydrateVersion,
    };
  }

  private commitAndNotify(): void {
    this.snapshot = this.buildSnapshot();
    const listeners = [...this.listeners];
    for (const listener of listeners) {
      listener(this.snapshot);
    }
  }
}

export function createPlaybackController(
  options?: PlaybackControllerOptions,
): PlaybackController {
  return new PlaybackController(options);
}

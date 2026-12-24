import type { CubieState, FaceletString, Move, SolveResult, SolverMode } from '../core';

export type PlaybackStatus = 'idle' | 'playing' | 'paused';

export type MoveSource = 'manual' | 'scramble' | 'solution-forward' | 'solution-backward';

export interface SpeedPreset {
  readonly label: string;
  readonly multiplier: number;
  readonly quarterTurnMs: number;
  readonly doubleTurnMs: number;
}

export interface RescaledAnimationTiming {
  readonly elapsedMs: number;
  readonly durationMs: number;
  readonly remainingMs: number;
}

export interface QueuedMove {
  readonly id: number;
  readonly move: Move;
  readonly source: MoveSource;
  readonly solutionIndex: number | null;
}

export interface ActiveAnimation {
  readonly id: number;
  readonly move: Move;
  readonly source: MoveSource;
  readonly solutionIndex: number | null;
  readonly durationMs: number;
  readonly elapsedMs: number;
  readonly progress: number;
  readonly easedProgress: number;
  readonly linearEasing: boolean;
}

export interface PlaybackState {
  readonly scrambleSnapshot: FaceletString;
  readonly solution: readonly Move[];
  readonly cursorIndex: number;
  readonly status: PlaybackStatus;
  readonly speedMultiplier: number;
  readonly comparisonCache: Readonly<Partial<Record<SolverMode, SolveResult>>>;
}

export interface PlaybackSnapshot extends PlaybackState {
  readonly cubeState: CubieState;
  readonly facelets: FaceletString;
  readonly isSolved: boolean;
  readonly reducedMotion: boolean;
  readonly activeSolverMode: SolverMode | null;
  readonly activeAnimation: ActiveAnimation | null;
  readonly queue: readonly QueuedMove[];
  readonly rehydrateVersion: number;
}

export type PlaybackListener = (snapshot: PlaybackSnapshot) => void;

export interface PlaybackControllerOptions {
  readonly initialFacelets?: FaceletString;
  readonly speedMultiplier?: number;
  readonly reducedMotion?: boolean;
}

export interface ApplyScrambleOptions {
  readonly animate?: boolean;
  readonly fromSolved?: boolean;
}

export interface LoadSolutionOptions {
  readonly autoPlay?: boolean;
}

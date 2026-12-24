export type Face = 'U' | 'D' | 'L' | 'R' | 'F' | 'B';

export type Modifier = '' | "'" | '2';

export type Move = `${Face}${Modifier}`;

export type Axis = 'x' | 'y' | 'z';

export type QuarterTurns = 1 | 2 | 3;

export type FaceletString = string;

export type CornerName = 'URF' | 'UFL' | 'ULB' | 'UBR' | 'DFR' | 'DLF' | 'DBL' | 'DRB';

export type EdgeName =
  | 'UR'
  | 'UF'
  | 'UL'
  | 'UB'
  | 'DR'
  | 'DF'
  | 'DL'
  | 'DB'
  | 'FR'
  | 'FL'
  | 'BL'
  | 'BR';

export type Rng = () => number;

export interface CubieState {
  readonly cp: Uint8Array;
  readonly co: Uint8Array;
  readonly ep: Uint8Array;
  readonly eo: Uint8Array;
}

export interface MovePermutation {
  readonly cp: readonly [number, number, number, number, number, number, number, number];
  readonly co: readonly [number, number, number, number, number, number, number, number];
  readonly ep: readonly [
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  readonly eo: readonly [
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
  ];
}

export type ValidationErrorCode =
  | 'INVALID_LENGTH'
  | 'INVALID_CHAR'
  | 'INVALID_CENTERS'
  | 'INVALID_COLOR_COUNTS'
  | 'INVALID_CUBIE'
  | 'CORNER_TWIST_PARITY'
  | 'EDGE_FLIP_PARITY'
  | 'PERMUTATION_PARITY';

export interface ValidationResult {
  readonly valid: boolean;
  readonly error?: string;
  readonly code?: ValidationErrorCode;
}

export type NotationErrorCode = 'INVALID_MOVE_TOKEN';

export type Vec3Tuple = readonly [number, number, number];

export type QuatTuple = readonly [number, number, number, number];

export interface CubieTransform {
  readonly id: string;
  readonly homePosition: Vec3Tuple;
  readonly position: Vec3Tuple;
  readonly quaternion: QuatTuple;
}

export type ClassicPresetId = 'checkerboard' | 'superflip' | 'cube-in-a-cube';

export interface ClassicPreset {
  readonly id: ClassicPresetId;
  readonly name: string;
  readonly notation: string;
  readonly description: string;
}

export type SolverMode = 'fast' | 'optimal';

export type SolvePhase = 'initializing' | 'searching' | 'done' | 'cancelled' | 'error';

export type SolveSubPhase = 'phase1' | 'phase2';

export interface SolveProgress {
  readonly phase: SolvePhase;
  readonly subPhase?: SolveSubPhase;
  readonly currentDepth?: number;
  readonly nodesExplored?: number;
  readonly bestMoveCount?: number;
  readonly elapsedMs: number;
  readonly message?: string;
}

export interface SolveResult {
  readonly mode: SolverMode;
  readonly moves: readonly Move[];
  readonly moveCount: number;
  readonly solveTimeMs: number;
  readonly isProvablyOptimal: boolean;
}

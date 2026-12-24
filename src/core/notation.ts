import {
  ALL_MOVES,
  AXIS_CANONICAL_FACES,
  FACE_AXIS,
  FACES,
  PLAIN_ENGLISH_FACE_NAMES,
} from './constants';
import type { Face, Modifier, Move, NotationErrorCode, QuarterTurns } from './types';

const FACE_SET: ReadonlySet<string> = new Set(FACES);
const MOVE_SET: ReadonlySet<string> = new Set(ALL_MOVES);

export class NotationError extends Error {
  readonly code: NotationErrorCode = 'INVALID_MOVE_TOKEN';
  readonly token: string;
  readonly index?: number;

  constructor(token: string, index?: number, options?: ErrorOptions) {
    const message =
      index === undefined
        ? `Invalid move token "${token}"`
        : `Invalid move token "${token}" at index ${String(index)}`;
    super(message, options);
    this.name = 'NotationError';
    this.token = token;
    if (index !== undefined) {
      this.index = index;
    }
  }
}

export function isFace(value: string): value is Face {
  return FACE_SET.has(value);
}

export function isMove(value: string): value is Move {
  return MOVE_SET.has(value);
}

export function getMoveFace(move: Move): Face {
  const head = move.charAt(0);
  if (isFace(head)) {
    return head;
  }
  throw new NotationError(move);
}

export function getMoveModifier(move: Move): Modifier {
  const tail = move.slice(1);
  if (tail === '' || tail === "'" || tail === '2') {
    return tail;
  }
  throw new NotationError(move);
}

export function getMoveQuarterTurns(move: Move): QuarterTurns {
  const modifier = getMoveModifier(move);
  switch (modifier) {
    case '':
      return 1;
    case '2':
      return 2;
    case "'":
      return 3;
    default: {
      const _exhaustive: never = modifier;
      throw new NotationError(String(_exhaustive));
    }
  }
}

export function makeMove(face: Face, quarterTurns: number): Move | null {
  const normalized = ((quarterTurns % 4) + 4) % 4;
  switch (normalized) {
    case 0:
      return null;
    case 1:
      return face;
    case 2:
      return `${face}2`;
    case 3:
      return `${face}'`;
    default:
      throw new RangeError(`Expected integer quarterTurns, received ${String(quarterTurns)}`);
  }
}

export function parseMove(token: string): Move {
  if (!isMove(token)) {
    throw new NotationError(token);
  }
  return token;
}

export function parseMoves(input: string): Move[] {
  const trimmed = input.trim();
  if (trimmed === '') {
    return [];
  }
  const tokens = trimmed.split(/\s+/);
  const moves: Move[] = [];
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (token === undefined) {
      continue;
    }
    if (!isMove(token)) {
      throw new NotationError(token, i);
    }
    moves.push(token);
  }
  return moves;
}

export function formatMoves(moves: readonly Move[]): string {
  return moves.join(' ');
}

export function invertMove(move: Move): Move {
  const face = getMoveFace(move);
  const modifier = getMoveModifier(move);
  switch (modifier) {
    case '':
      return `${face}'`;
    case "'":
      return face;
    case '2':
      return `${face}2`;
    default: {
      const _exhaustive: never = modifier;
      throw new NotationError(String(_exhaustive));
    }
  }
}

export function invertMoves(moves: readonly Move[]): Move[] {
  const inverted: Move[] = [];
  for (let i = moves.length - 1; i >= 0; i -= 1) {
    const move = moves[i];
    if (move === undefined) {
      continue;
    }
    inverted.push(invertMove(move));
  }
  return inverted;
}

export function normalizeMoves(moves: readonly Move[]): Move[] {
  let current: Move[] = [...moves];

  for (;;) {
    const next: Move[] = [];
    let changed = false;
    let i = 0;

    while (i < current.length) {
      const startMove = current[i];
      if (startMove === undefined) {
        break;
      }
      const axis = FACE_AXIS[getMoveFace(startMove)];
      const [posFace, negFace] = AXIS_CANONICAL_FACES[axis];
      let posTurns = 0;
      let negTurns = 0;
      const runStart = i;

      while (i < current.length) {
        const candidate = current[i];
        if (candidate === undefined) {
          break;
        }
        const candidateFace = getMoveFace(candidate);
        if (FACE_AXIS[candidateFace] !== axis) {
          break;
        }
        const turns = getMoveQuarterTurns(candidate);
        if (candidateFace === posFace) {
          posTurns += turns;
        } else {
          negTurns += turns;
        }
        i += 1;
      }

      const runMoves: Move[] = [];
      const posMove = makeMove(posFace, posTurns);
      if (posMove !== null) {
        runMoves.push(posMove);
      }
      const negMove = makeMove(negFace, negTurns);
      if (negMove !== null) {
        runMoves.push(negMove);
      }

      const runLen = i - runStart;
      if (runMoves.length !== runLen) {
        changed = true;
      } else {
        for (let k = 0; k < runLen; k += 1) {
          if (runMoves[k] !== current[runStart + k]) {
            changed = true;
            break;
          }
        }
      }

      for (const move of runMoves) {
        next.push(move);
      }
    }

    if (!changed) {
      return next;
    }
    current = next;
  }
}

export function plainEnglishMoveLabel(move: Move): string {
  const face = getMoveFace(move);
  const modifier = getMoveModifier(move);
  let direction: string;
  switch (modifier) {
    case '':
      direction = 'Clockwise';
      break;
    case "'":
      direction = 'Counter-Clockwise';
      break;
    case '2':
      direction = '180°';
      break;
    default: {
      const _exhaustive: never = modifier;
      throw new NotationError(String(_exhaustive));
    }
  }
  return `${PLAIN_ENGLISH_FACE_NAMES[face]} ${direction} (${move})`;
}

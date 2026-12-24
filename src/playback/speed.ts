import { getMoveModifier, isMove, NotationError } from '../core';
import type { Move } from '../core';
import type { RescaledAnimationTiming, SpeedPreset } from './types';

export const BASE_QUARTER_TURN_MS = 300;
export const DOUBLE_TURN_MULTIPLIER = 1.35;
export const MIN_SPEED_MULTIPLIER = 0.25;
export const MAX_FINITE_SPEED_MULTIPLIER = 10;
export const LINEAR_EASING_THRESHOLD = 5;
export const DEFAULT_SPEED_MULTIPLIER = 1;

export const SPEED_PRESETS: readonly SpeedPreset[] = [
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
];

function normalizeZero(value: number): number {
  return value === 0 ? 0 : value;
}

export function normalizeSpeedMultiplier(speed: number): number {
  if (speed === Number.POSITIVE_INFINITY) {
    return Number.POSITIVE_INFINITY;
  }
  if (Number.isNaN(speed) || speed <= 0 || speed === Number.NEGATIVE_INFINITY) {
    throw new RangeError(`Speed multiplier must be positive or +Infinity, received ${String(speed)}`);
  }
  if (speed < MIN_SPEED_MULTIPLIER) {
    return MIN_SPEED_MULTIPLIER;
  }
  if (speed > MAX_FINITE_SPEED_MULTIPLIER) {
    return MAX_FINITE_SPEED_MULTIPLIER;
  }
  return speed;
}

export function isDoubleTurn(move: Move): boolean {
  if (!isMove(move)) {
    throw new NotationError(move);
  }
  return getMoveModifier(move) === '2';
}

export function isInstantSpeed(speed: number, reducedMotion = false): boolean {
  const normalized = normalizeSpeedMultiplier(speed);
  return reducedMotion || normalized === Number.POSITIVE_INFINITY;
}

export function isLinearEasing(speed: number): boolean {
  const normalized = normalizeSpeedMultiplier(speed);
  return normalized > LINEAR_EASING_THRESHOLD;
}

export function getQuarterTurnDurationMs(speed: number, reducedMotion = false): number {
  const normalized = normalizeSpeedMultiplier(speed);
  if (reducedMotion || normalized === Number.POSITIVE_INFINITY) {
    return 0;
  }
  return normalizeZero(BASE_QUARTER_TURN_MS / normalized);
}

export function getMoveDurationMs(move: Move, speed: number, reducedMotion = false): number {
  const doubleTurn = isDoubleTurn(move);
  const quarterMs = getQuarterTurnDurationMs(speed, reducedMotion);
  if (quarterMs === 0) {
    return 0;
  }
  return normalizeZero(doubleTurn ? quarterMs * DOUBLE_TURN_MULTIPLIER : quarterMs);
}

export function evaluateEasing(progress: number, linear: boolean): number {
  const clamped = normalizeZero(Math.max(0, Math.min(1, progress)));
  if (linear) {
    return clamped;
  }
  const eased =
    clamped < 0.5
      ? 4 * clamped * clamped * clamped
      : 1 - Math.pow(-2 * clamped + 2, 3) / 2;
  return normalizeZero(eased);
}

export function rescaleActiveAnimationDuration(
  elapsedMs: number,
  oldDurationMs: number,
  newDurationMs: number,
): RescaledAnimationTiming {
  const progress =
    oldDurationMs > 0 ? Math.max(0, Math.min(1, elapsedMs / oldDurationMs)) : 1;
  if (newDurationMs <= 0) {
    return { elapsedMs: 0, durationMs: 0, remainingMs: 0 };
  }
  const normalizedDuration = normalizeZero(newDurationMs);
  const nextElapsedMs = normalizeZero(progress * normalizedDuration);
  const remainingMs = normalizeZero(Math.max(0, normalizedDuration - nextElapsedMs));
  return {
    elapsedMs: nextElapsedMs,
    durationMs: normalizedDuration,
    remainingMs,
  };
}

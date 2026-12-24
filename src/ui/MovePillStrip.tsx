import { useCallback, useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent, ReactElement } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { plainEnglishMoveLabel } from '../core';
import type { Move } from '../core';

export const MOVE_STRIP_NUDGE_PX = 220;
export const MOVE_STRIP_DRAG_THRESHOLD_PX = 6;

const EDGE_EPSILON_PX = 1;

interface EdgeState {
  readonly left: boolean;
  readonly right: boolean;
}

interface DragState {
  active: boolean;
  pointerId: number | null;
  startX: number;
  startScrollLeft: number;
  didDrag: boolean;
}

type OptionalDomMethod =
  | 'scrollBy'
  | 'scrollIntoView'
  | 'setPointerCapture'
  | 'releasePointerCapture'
  | 'hasPointerCapture';

function hasDomMethod(target: object, methodName: OptionalDomMethod): boolean {
  return typeof Reflect.get(target, methodName) === 'function';
}

function isReducedMotionPreferred(explicit: boolean): boolean {
  if (explicit) {
    return true;
  }
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function computeEdges(el: HTMLElement): EdgeState {
  return {
    left: el.scrollLeft > EDGE_EPSILON_PX,
    right: el.scrollLeft + el.clientWidth < el.scrollWidth - EDGE_EPSILON_PX,
  };
}

export interface MovePillStripProps {
  readonly moves: readonly Move[];
  readonly cursorIndex: number;
  readonly disabled?: boolean | undefined;
  readonly reducedMotion?: boolean | undefined;
  readonly onScrubTo: (index: number) => void;
}

export function MovePillStrip({
  moves,
  cursorIndex,
  disabled = false,
  reducedMotion = false,
  onScrubTo,
}: MovePillStripProps): ReactElement {
  const stripRef = useRef<HTMLOListElement | null>(null);
  const pillRefs = useRef<Map<number, HTMLButtonElement>>(new Map());
  const dragRef = useRef<DragState>({
    active: false,
    pointerId: null,
    startX: 0,
    startScrollLeft: 0,
    didDrag: false,
  });
  const suppressNextClickRef = useRef(false);
  const suppressCleanupTimerRef = useRef<number | null>(null);

  const [edges, setEdges] = useState<EdgeState>({ left: false, right: false });

  const clampedCursor = Math.max(0, Math.min(cursorIndex, moves.length));

  const syncEdges = useCallback(() => {
    const el = stripRef.current;
    if (el === null) {
      return;
    }
    const next = computeEdges(el);
    setEdges((prev) =>
      prev.left === next.left && prev.right === next.right ? prev : next,
    );
  }, []);

  const clearSuppressTimer = useCallback(() => {
    if (suppressCleanupTimerRef.current !== null) {
      window.clearTimeout(suppressCleanupTimerRef.current);
      suppressCleanupTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      clearSuppressTimer();
    };
  }, [clearSuppressTimer]);

  // Sync edge fade states via rAF, window resize, and ResizeObserver (no sync setState in effect).
  useEffect(() => {
    const el = stripRef.current;
    if (el === null) {
      return;
    }

    const rafId = window.requestAnimationFrame(() => {
      syncEdges();
    });

    window.addEventListener('resize', syncEdges);

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => {
        syncEdges();
      });
      observer.observe(el);
    }

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', syncEdges);
      observer?.disconnect();
    };
  }, [moves.length, syncEdges]);

  // Translate vertical wheel gestures to horizontal scroll without passive-listener warnings.
  useEffect(() => {
    const el = stripRef.current;
    if (el === null) {
      return;
    }

    const handleWheel = (event: WheelEvent): void => {
      if (
        el.scrollWidth > el.clientWidth &&
        Math.abs(event.deltaY) >= Math.abs(event.deltaX) &&
        event.deltaY !== 0
      ) {
        event.preventDefault();
        el.scrollLeft += event.deltaY;
        syncEdges();
      }
    };

    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => {
      el.removeEventListener('wheel', handleWheel);
    };
  }, [syncEdges]);

  // Auto-center the active pill whenever the playback cursor moves.
  useEffect(() => {
    if (clampedCursor <= 0) {
      return;
    }
    const activeButton = pillRefs.current.get(clampedCursor - 1);
    if (activeButton === undefined || !hasDomMethod(activeButton, 'scrollIntoView')) {
      return;
    }
    const behavior: ScrollBehavior = isReducedMotionPreferred(reducedMotion)
      ? 'auto'
      : 'smooth';
    activeButton.scrollIntoView({
      behavior,
      inline: 'center',
      block: 'nearest',
    });
  }, [clampedCursor, moves.length, reducedMotion]);

  const handleNudge = useCallback(
    (delta: number) => {
      const el = stripRef.current;
      if (el === null) {
        return;
      }
      const behavior: ScrollBehavior = isReducedMotionPreferred(reducedMotion)
        ? 'auto'
        : 'smooth';
      if (hasDomMethod(el, 'scrollBy')) {
        el.scrollBy({ left: delta, behavior });
        return;
      }
      const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
      el.scrollLeft = Math.max(0, Math.min(maxScroll, el.scrollLeft + delta));
      syncEdges();
    },
    [reducedMotion, syncEdges],
  );

  const handlePointerDown = useCallback(
    (event: ReactPointerEvent<HTMLOListElement>) => {
      if (disabled || event.button !== 0) {
        return;
      }
      const el = stripRef.current;
      if (el === null) {
        return;
      }
      clearSuppressTimer();
      suppressNextClickRef.current = false;
      dragRef.current = {
        active: true,
        pointerId: event.pointerId,
        startX: event.clientX,
        startScrollLeft: el.scrollLeft,
        didDrag: false,
      };
    },
    [clearSuppressTimer, disabled],
  );

  const handlePointerMove = useCallback(
    (event: ReactPointerEvent<HTMLOListElement>) => {
      const drag = dragRef.current;
      if (!drag.active || drag.pointerId !== event.pointerId) {
        return;
      }
      const el = stripRef.current;
      if (el === null) {
        return;
      }
      const dx = event.clientX - drag.startX;
      if (!drag.didDrag && Math.abs(dx) < MOVE_STRIP_DRAG_THRESHOLD_PX) {
        return;
      }
      if (!drag.didDrag) {
        drag.didDrag = true;
        suppressNextClickRef.current = true;
        if (hasDomMethod(el, 'setPointerCapture')) {
          try {
            el.setPointerCapture(event.pointerId);
          } catch {
            // Synthetic or detached pointer events may reject pointer capture.
          }
        }
      }
      el.scrollLeft = drag.startScrollLeft - dx;
      syncEdges();
    },
    [syncEdges],
  );

  const handlePointerEnd = useCallback(
    (event: ReactPointerEvent<HTMLOListElement>) => {
      const drag = dragRef.current;
      if (!drag.active || drag.pointerId !== event.pointerId) {
        return;
      }
      const el = stripRef.current;
      const didDrag = drag.didDrag;

      if (
        didDrag &&
        el !== null &&
        hasDomMethod(el, 'releasePointerCapture') &&
        hasDomMethod(el, 'hasPointerCapture')
      ) {
        try {
          if (el.hasPointerCapture(event.pointerId)) {
            el.releasePointerCapture(event.pointerId);
          }
        } catch {
          // Ignore release errors when capture was never established or already lost.
        }
      }

      dragRef.current = {
        active: false,
        pointerId: null,
        startX: 0,
        startScrollLeft: 0,
        didDrag: false,
      };

      if (didDrag) {
        clearSuppressTimer();
        suppressCleanupTimerRef.current = window.setTimeout(() => {
          suppressNextClickRef.current = false;
          suppressCleanupTimerRef.current = null;
        }, 0);
      }
    },
    [clearSuppressTimer],
  );

  return (
    <div
      data-testid="move-pill-strip"
      className="flex min-w-0 items-center gap-1.5"
    >
      <button
        type="button"
        data-testid="move-strip-scroll-left"
        aria-label="Scroll moves left"
        title="Scroll moves left"
        disabled={disabled || !edges.left}
        onClick={() => {
          handleNudge(-MOVE_STRIP_NUDGE_PX);
        }}
        className="inline-flex min-h-12 min-w-12 shrink-0 items-center justify-center rounded-full border-[1.5px] border-outline bg-surface-container-high text-on-surface transition-colors duration-150 ease-[var(--ease-effects)] hover:bg-surface-container-highest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
      >
        <ChevronLeft className="h-5 w-5" aria-hidden="true" />
      </button>

      <div
        data-testid="move-strip-viewport"
        data-fade-left={edges.left ? 'true' : 'false'}
        data-fade-right={edges.right ? 'true' : 'false'}
        className="move-strip-viewport min-w-0 flex-1 overflow-hidden"
      >
        <ol
          id="move-strip"
          ref={stripRef}
          aria-label="Solution moves"
          onScroll={syncEdges}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerEnd}
          onPointerCancel={handlePointerEnd}
          className="move-strip flex select-none items-center gap-1.5 px-1 cursor-grab active:cursor-grabbing"
        >
          {moves.map((move, index) => {
            const stepNumber = index + 1;
            const isActive = clampedCursor > 0 && index === clampedCursor - 1;
            const isCompleted = stepNumber < clampedCursor;
            const moveState = isActive
              ? 'active'
              : isCompleted
                ? 'completed'
                : 'upcoming';
            const plainLabel = plainEnglishMoveLabel(move);

            return (
              <li key={`${String(index)}-${move}`} className="shrink-0">
                <button
                  ref={(node) => {
                    if (node !== null) {
                      pillRefs.current.set(index, node);
                    } else {
                      pillRefs.current.delete(index);
                    }
                  }}
                  type="button"
                  disabled={disabled}
                  title={plainLabel}
                  aria-label={`Step ${String(stepNumber)} of ${String(moves.length)}: ${plainLabel}`}
                  aria-current={isActive ? 'step' : undefined}
                  data-move-state={moveState}
                  onClick={() => {
                    if (suppressNextClickRef.current) {
                      suppressNextClickRef.current = false;
                      clearSuppressTimer();
                      return;
                    }
                    onScrubTo(stepNumber);
                  }}
                  className={`hit-target-48 inline-flex min-h-8 min-w-10 items-center justify-center border-[1.5px] px-2.5 font-mono text-xs font-semibold tabular-nums transition-[border-radius,background-color,border-color,color] duration-150 ease-[var(--ease-spatial-fast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer ${
                    isActive
                      ? 'rounded-full border-primary bg-primary text-on-primary'
                      : isCompleted
                        ? 'rounded-[var(--radius-pill-step)] border-outline bg-primary-container/60 text-on-primary-container hover:bg-primary-container'
                        : 'rounded-[var(--radius-pill-step)] border-outline bg-surface-container-high text-on-surface hover:bg-surface-container-highest'
                  }`}
                >
                  <span translate="no">{move}</span>
                </button>
              </li>
            );
          })}
        </ol>
      </div>

      <button
        type="button"
        data-testid="move-strip-scroll-right"
        aria-label="Scroll moves right"
        title="Scroll moves right"
        disabled={disabled || !edges.right}
        onClick={() => {
          handleNudge(MOVE_STRIP_NUDGE_PX);
        }}
        className="inline-flex min-h-12 min-w-12 shrink-0 items-center justify-center rounded-full border-[1.5px] border-outline bg-surface-container-high text-on-surface transition-colors duration-150 ease-[var(--ease-effects)] hover:bg-surface-container-highest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
      >
        <ChevronRight className="h-5 w-5" aria-hidden="true" />
      </button>

      <span
        data-testid="move-step-counter"
        aria-live="polite"
        className="shrink-0 whitespace-nowrap pl-1 font-mono text-xs font-semibold tabular-nums text-on-surface-variant"
      >
        {clampedCursor} / {moves.length}
      </span>
    </div>
  );
}

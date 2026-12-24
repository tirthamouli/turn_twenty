import { useEffect, useId, useRef } from 'react';
import type { ReactElement } from 'react';
import { Orbit, Play, Shuffle, X } from 'lucide-react';
import type { TourStep } from './useStudioState';
import { useDialogFocusTrap } from './useDialogFocusTrap';

export const TOUR_STEP_COUNT = 3;

export interface OnboardingTourProps {
  readonly open: boolean;
  readonly step: TourStep;
  readonly devMode?: boolean | undefined;
  readonly onNext: () => void;
  readonly onPrev: () => void;
  readonly onDismiss: () => void;
}

interface TourStepSpec {
  readonly badge: string;
  readonly title: string;
  readonly descriptionPlain: string;
  readonly descriptionDev: string;
  readonly icon: ReactElement;
}

function getTourStepSpec(step: TourStep): TourStepSpec {
  switch (step) {
    case 0:
      return {
        badge: 'Step 1 of 3',
        title: 'Orbit & Turn',
        descriptionPlain:
          'Drag to orbit, scroll to zoom, and use WASD + Q/E (or the Manual Turning pad) to twist any face.',
        descriptionDev:
          'Drag to orbit, scroll to zoom, and use U/D/L/R/F/B (Shift for prime) or the Manual Turning pad to twist faces.',
        icon: <Orbit className="h-5 w-5" aria-hidden="true" />,
      };
    case 1:
      return {
        badge: 'Step 2 of 3',
        title: 'Scramble & Solve',
        descriptionPlain:
          'Tap Scramble (or open ▾ for presets), choose Quick or Shortest, and press Solve Cube.',
        descriptionDev:
          'Tap Scramble (or open ▾ for presets and Custom Notation), choose Fast · Kociemba or Optimal · WASM ≤20, and press Solve Cube.',
        icon: <Shuffle className="h-5 w-5" aria-hidden="true" />,
      };
    case 2:
      return {
        badge: 'Step 3 of 3',
        title: 'Animate & Scrub',
        descriptionPlain:
          'Press Play, adjust Speed (0.25x to Instant) smoothly mid-solve, or click any move pill to scrub deterministically.',
        descriptionDev:
          'Press Play, adjust Speed (0.25x to Instant) smoothly mid-solve, or click any move pill to scrub deterministically.',
        icon: <Play className="h-5 w-5 fill-current" aria-hidden="true" />,
      };
    default: {
      const exhaustiveCheck: never = step;
      return exhaustiveCheck;
    }
  }
}

const STEP_INDICES: readonly TourStep[] = [0, 1, 2];

interface OnboardingTourContentProps {
  readonly step: TourStep;
  readonly devMode: boolean;
  readonly onNext: () => void;
  readonly onPrev: () => void;
  readonly onDismiss: () => void;
}

function OnboardingTourContent({
  step,
  devMode,
  onNext,
  onPrev,
  onDismiss,
}: OnboardingTourContentProps): ReactElement {
  const titleId = useId();
  const descId = useId();
  const dialogRef = useRef<HTMLDivElement | null>(null);

  useDialogFocusTrap({
    containerRef: dialogRef,
  });

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') {
        return;
      }
      event.preventDefault();
      onDismiss();
    };

    document.addEventListener('keydown', handleKeyDown);
    return (): void => {
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [onDismiss]);

  const spec = getTourStepSpec(step);
  const description = devMode ? spec.descriptionDev : spec.descriptionPlain;

  return (
    <div
      data-testid="onboarding-tour-backdrop"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onDismiss();
        }
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-surface-container-lowest/65 p-4 backdrop-blur-sm"
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
        tabIndex={-1}
        data-testid="onboarding-tour"
        data-tour-step={String(step)}
        className="max-h-[90dvh] w-full max-w-md overflow-y-auto overscroll-contain rounded-[var(--radius-dock)] border-[1.5px] border-primary bg-surface-container p-6 text-on-surface shadow-2xl focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[var(--radius-squircle)] border-[1.5px] border-outline bg-primary-container text-on-primary-container">
              {spec.icon}
            </span>

            <div className="flex flex-col gap-0.5">
              <span
                data-testid="tour-step-indicator"
                className="text-xs font-semibold uppercase tracking-wider tabular-nums text-primary"
              >
                {spec.badge}
              </span>
              <h2
                id={titleId}
                className="text-lg font-bold tracking-tight text-on-surface"
              >
                {spec.title}
              </h2>
            </div>
          </div>

          <button
            type="button"
            data-testid="tour-close-button"
            aria-label="Close tour"
            title="Close tour"
            onClick={onDismiss}
            className="inline-flex min-h-12 min-w-12 shrink-0 items-center justify-center rounded-full border-[1.5px] border-transparent text-on-surface-variant transition-colors duration-150 ease-[var(--ease-effects)] hover:border-outline hover:bg-surface-container-high hover:text-on-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary motion-reduce:transition-none cursor-pointer"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <p
          id={descId}
          className="mt-4 text-sm leading-relaxed text-on-surface-variant"
        >
          {description}
        </p>

        <div
          aria-hidden="true"
          className="mt-5 flex items-center gap-2"
        >
          {STEP_INDICES.map((dotStep) => {
            const isActive = dotStep === step;
            return (
              <span
                key={dotStep}
                className={`h-2 rounded-full transition-[width,background-color] duration-200 ease-[var(--ease-spatial-fast)] motion-reduce:transition-none ${
                  isActive
                    ? 'w-7 bg-primary'
                    : 'w-2 bg-outline-variant'
                }`}
              />
            );
          })}
        </div>

        <div className="mt-6 flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            data-testid="tour-skip-button"
            onClick={onDismiss}
            className="inline-flex min-h-12 items-center justify-center rounded-full border-[1.5px] border-transparent px-4 text-sm font-semibold text-on-surface-variant transition-colors duration-150 ease-[var(--ease-effects)] hover:border-outline hover:bg-surface-container-high hover:text-on-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary motion-reduce:transition-none cursor-pointer"
          >
            Skip
          </button>

          <div className="flex items-center gap-2">
            {step > 0 ? (
              <button
                type="button"
                data-testid="tour-back-button"
                onClick={onPrev}
                className="inline-flex min-h-12 items-center justify-center rounded-full border-[1.5px] border-outline bg-surface-container-high px-5 text-sm font-semibold text-on-surface transition-colors duration-150 ease-[var(--ease-effects)] hover:bg-surface-container-highest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary motion-reduce:transition-none cursor-pointer"
              >
                Back
              </button>
            ) : null}

            {step < 2 ? (
              <button
                type="button"
                data-testid="tour-next-button"
                onClick={onNext}
                className="inline-flex min-h-12 items-center justify-center rounded-full border-[1.5px] border-primary bg-primary px-5 text-sm font-semibold text-on-primary transition-opacity duration-150 ease-[var(--ease-effects)] hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary motion-reduce:transition-none cursor-pointer"
              >
                Next
              </button>
            ) : (
              <button
                type="button"
                data-testid="tour-done-button"
                onClick={onDismiss}
                className="inline-flex min-h-12 items-center justify-center rounded-full border-[1.5px] border-primary bg-primary px-5 text-sm font-semibold text-on-primary transition-opacity duration-150 ease-[var(--ease-effects)] hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary motion-reduce:transition-none cursor-pointer"
              >
                Done
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export function OnboardingTour({
  open,
  step,
  devMode = false,
  onNext,
  onPrev,
  onDismiss,
}: OnboardingTourProps): ReactElement | null {
  if (!open) {
    return null;
  }

  return (
    <OnboardingTourContent
      step={step}
      devMode={devMode}
      onNext={onNext}
      onPrev={onPrev}
      onDismiss={onDismiss}
    />
  );
}

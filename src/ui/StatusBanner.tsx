import type { ReactElement } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Ban,
  Box,
  CheckCircle2,
  Play,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react';
import type { StudioBanner } from './useStudioState';

export interface StatusBannerProps {
  readonly banner: StudioBanner | null;
  readonly devMode: boolean;
  readonly dockOpen?: boolean | undefined;
  readonly onDismiss: () => void;
  readonly onPlaySolve?: () => void;
  readonly onReplay?: () => void;
  readonly onResetCube?: () => void;
}

const DISMISS_BUTTON_CLASS =
  'inline-flex min-h-12 min-w-12 shrink-0 items-center justify-center rounded-full border-[1.5px] border-transparent text-current transition-colors duration-150 ease-[var(--ease-effects)] hover:border-outline hover:bg-on-surface/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary cursor-pointer';

const CODE_BADGE_CLASS =
  'inline-flex items-center rounded-md border border-current/40 px-1.5 py-0.5 font-mono text-[11px] font-medium leading-4 tracking-tight';

const PILL_BASE_CLASS =
  'pointer-events-auto flex w-fit min-w-0 max-w-[560px] flex-wrap sm:flex-nowrap items-center gap-2.5 rounded-[var(--radius-card)] border-[1.5px] border-outline py-1.5 pl-3.5 pr-1.5 text-sm shadow-md backdrop-blur-md transition-[opacity,transform] duration-200 ease-[var(--ease-spatial-default)]';

interface BannerVisual {
  readonly role: 'status' | 'alert';
  readonly containerClass: string;
  readonly icon: ReactElement;
  readonly extra: ReactElement | null;
  readonly cta: ReactElement | null;
}

function getBannerVisual(
  banner: StudioBanner,
  devMode: boolean,
  onDismiss: () => void,
  onPlaySolve: (() => void) | undefined,
  onReplay: (() => void) | undefined,
  onResetCube: (() => void) | undefined,
): BannerVisual {
  switch (banner.kind) {
    case 'solution-ready': {
      const telemetryText = `${String(banner.moveCount)} HTM · ${String(
        Math.round(banner.solveTimeMs),
      )} ms${banner.isProvablyOptimal ? ' · Optimal' : ''}`;
      return {
        role: 'status',
        containerClass: 'bg-success-container text-on-success-container',
        icon: <CheckCircle2 className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />,
        extra: devMode ? (
          <span className="font-mono tabular-nums text-xs font-medium opacity-95">
            {telemetryText}
          </span>
        ) : null,
        cta: (
          <button
            type="button"
            onClick={() => {
              onPlaySolve?.();
            }}
            className="inline-flex min-h-12 shrink-0 items-center gap-1.5 rounded-full bg-success px-4 text-xs font-bold text-on-success transition-opacity duration-150 ease-[var(--ease-effects)] hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary cursor-pointer"
          >
            <Play className="h-3.5 w-3.5 shrink-0 fill-current" aria-hidden="true" />
            <span>Play Solve</span>
          </button>
        ),
      };
    }

    case 'solved':
      return {
        role: 'status',
        containerClass: 'bg-success-container text-on-success-container',
        icon: <Sparkles className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />,
        extra: null,
        cta: (
          <button
            type="button"
            onClick={() => {
              onReplay?.();
            }}
            className="inline-flex min-h-12 shrink-0 items-center gap-1.5 rounded-full bg-success px-4 text-xs font-bold text-on-success transition-opacity duration-150 ease-[var(--ease-effects)] hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Replay</span>
          </button>
        ),
      };

    case 'validation-error':
      return {
        role: 'alert',
        containerClass: 'bg-error-container text-on-error-container',
        icon: <AlertCircle className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />,
        extra:
          devMode && banner.code !== undefined ? (
            <code
              translate="no"
              data-testid="banner-error-code"
              className={CODE_BADGE_CLASS}
            >
              {banner.code}
            </code>
          ) : null,
        cta:
          banner.isSimulated === true ? (
            <button
              type="button"
              onClick={onDismiss}
              className="inline-flex min-h-12 shrink-0 items-center rounded-full border-[1.5px] border-outline bg-surface-container px-4 text-xs font-semibold text-on-surface transition-colors duration-150 ease-[var(--ease-effects)] hover:bg-surface-container-high focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary cursor-pointer"
            >
              Dismiss Test
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                onResetCube?.();
              }}
              className="inline-flex min-h-12 shrink-0 items-center rounded-full bg-error px-4 text-xs font-bold text-on-error transition-opacity duration-150 ease-[var(--ease-effects)] hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary cursor-pointer"
            >
              Reset Cube
            </button>
          ),
      };

    case 'pattern-loaded':
      return {
        role: 'status',
        containerClass: 'bg-primary-container text-on-primary-container',
        icon: <Box className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />,
        extra: null,
        cta: null,
      };

    case 'coop-degraded':
      return {
        role: 'status',
        containerClass: 'bg-warning-container text-on-warning-container',
        icon: <AlertTriangle className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />,
        extra:
          devMode && banner.reason !== undefined ? (
            <code
              translate="no"
              data-testid="banner-degraded-reason"
              className={CODE_BADGE_CLASS}
            >
              {banner.reason}
            </code>
          ) : null,
        cta: null,
      };

    case 'cancelled':
      return {
        role: 'status',
        containerClass: 'bg-secondary-container text-on-secondary-container',
        icon: <Ban className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />,
        extra: null,
        cta: null,
      };

    default: {
      const exhaustiveCheck: never = banner;
      return exhaustiveCheck;
    }
  }
}

export function StatusBanner({
  banner,
  devMode,
  dockOpen = false,
  onDismiss,
  onPlaySolve,
  onReplay,
  onResetCube,
}: StatusBannerProps): ReactElement {
  const visual =
    banner !== null
      ? getBannerVisual(banner, devMode, onDismiss, onPlaySolve, onReplay, onResetCube)
      : null;

  return (
    <div
      className={`status-banner-wrap fixed inset-x-0 z-20 pointer-events-none flex justify-center px-4 transition-[padding] duration-300 ease-[var(--ease-spatial-default)] ${
        dockOpen ? 'xl:pr-[var(--stage-right-inset)]' : ''
      }`}
      aria-live="polite"
      aria-atomic="true"
      data-testid="status-banner-zone"
    >
      {banner !== null && visual !== null ? (
        <div
          role={visual.role}
          data-banner-kind={banner.kind}
          className={`${PILL_BASE_CLASS} ${visual.containerClass}`}
        >
          <div className="flex min-w-0 flex-1 items-start gap-2.5 py-1.5">
            <span className="mt-0.5 shrink-0">{visual.icon}</span>
            <div className="flex min-w-0 flex-col gap-1">
              <p className="text-[13px] font-medium leading-snug">{banner.message}</p>
              {visual.extra !== null ? (
                <div className="flex flex-wrap items-center gap-1.5">{visual.extra}</div>
              ) : null}
            </div>
          </div>

          <div className="ml-auto flex shrink-0 items-center gap-1">
            {visual.cta}
            <button
              type="button"
              aria-label="Dismiss notification"
              title="Dismiss notification"
              onClick={onDismiss}
              className={DISMISS_BUTTON_CLASS}
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

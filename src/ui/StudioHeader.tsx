import type { ReactElement } from 'react';
import { CircleHelp, Moon, RotateCcw, SlidersHorizontal, Sun } from 'lucide-react';
import type { ThemeMode } from './useStudioState';

export interface StudioHeaderProps {
  readonly isSolved: boolean;
  readonly isSolving?: boolean;
  readonly theme: ThemeMode;
  readonly devMode: boolean;
  readonly dockOpen: boolean;
  readonly onResetCamera: () => void;
  readonly onToggleTheme: () => void;
  readonly onToggleDevMode: () => void;
  readonly onReplayTour: () => void;
  readonly onOpenDock: () => void;
}

type CubeChipStatus = 'solved' | 'scrambled' | 'solving';

const STATUS_CHIP_STYLES: Readonly<Record<CubeChipStatus, string>> = {
  solving: 'bg-tertiary-container text-on-tertiary-container border-[1.5px] border-outline',
  solved: 'bg-success-container text-on-success-container border-[1.5px] border-outline',
  scrambled: 'bg-surface-container-high text-on-surface border-[1.5px] border-outline',
};

const STATUS_CHIP_LABELS: Readonly<Record<CubeChipStatus, string>> = {
  solving: 'Solving…',
  solved: 'Solved',
  scrambled: 'Scrambled',
};

const STATUS_DOT_STYLES: Readonly<Record<CubeChipStatus, string>> = {
  solving: 'bg-tertiary animate-pulse',
  solved: 'bg-success',
  scrambled: 'bg-on-surface-variant',
};

const ICON_BUTTON_BASE =
  'pointer-events-auto inline-flex min-h-12 min-w-12 items-center justify-center rounded-full border-[1.5px] border-outline bg-surface-container text-on-surface shadow-sm backdrop-blur-md transition-colors duration-150 ease-[var(--ease-effects)] hover:bg-surface-container-high active:bg-surface-container-highest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary cursor-pointer';

export function StudioHeader({
  isSolved,
  isSolving = false,
  theme,
  devMode,
  dockOpen,
  onResetCamera,
  onToggleTheme,
  onToggleDevMode,
  onReplayTour,
  onOpenDock,
}: StudioHeaderProps): ReactElement {
  const status: CubeChipStatus = isSolving ? 'solving' : isSolved ? 'solved' : 'scrambled';
  const themeLabel = theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode';

  return (
    <header
      className={`fixed inset-x-0 top-0 z-30 pointer-events-none flex flex-wrap items-center justify-between gap-2 px-4 pt-[max(16px,env(safe-area-inset-top))] transition-[padding] duration-300 ease-[var(--ease-spatial-default)] ${
        dockOpen ? 'xl:pr-[calc(var(--stage-right-inset)+16px)]' : ''
      }`}
    >
      <a
        href="#cube-stage"
        className="sr-only focus:not-sr-only focus:pointer-events-auto focus:inline-flex focus:items-center focus:min-h-12 focus:rounded-full focus:bg-primary focus:px-4 focus:text-sm focus:font-semibold focus:text-on-primary focus:outline-2 focus:outline-offset-2 focus:outline-primary"
      >
        Skip to 3D cube stage
      </a>

      <div className="pointer-events-auto order-1 flex min-h-12 items-center gap-2.5 rounded-full border-[1.5px] border-outline bg-surface-container/95 py-1.5 pl-2.5 pr-3 shadow-sm backdrop-blur-md">
        <span
          aria-hidden="true"
          className="grid h-7 w-7 shrink-0 grid-cols-2 grid-rows-2 gap-0.5 rounded-lg bg-cubie-body p-1 shadow-inner"
        >
          <span className="rounded-[2px] bg-wca-u" />
          <span className="rounded-[2px] bg-wca-r" />
          <span className="rounded-[2px] bg-wca-f" />
          <span className="rounded-[2px] bg-wca-d" />
        </span>

        <h1
          translate="no"
          className="text-sm font-bold tracking-tight text-on-surface"
        >
          Turn20
        </h1>

        <span
          role="status"
          aria-live="polite"
          data-testid="cube-status-chip"
          data-cube-status={status}
          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold leading-5 ${STATUS_CHIP_STYLES[status]}`}
        >
          <span
            aria-hidden="true"
            className={`h-2 w-2 shrink-0 rounded-full ${STATUS_DOT_STYLES[status]}`}
          />
          {STATUS_CHIP_LABELS[status]}
        </span>
      </div>

      <div className="pointer-events-auto order-3 flex basis-full items-center justify-end gap-2 md:order-2 md:ml-auto md:basis-auto">
        <button
          type="button"
          aria-label="Reset camera"
          title="Reset camera"
          onClick={onResetCamera}
          className={ICON_BUTTON_BASE}
        >
          <RotateCcw className="h-[18px] w-[18px]" aria-hidden="true" />
        </button>

        <button
          type="button"
          aria-label={themeLabel}
          title={themeLabel}
          data-theme-mode={theme}
          onClick={onToggleTheme}
          className={ICON_BUTTON_BASE}
        >
          {theme === 'dark' ? (
            <Sun className="h-[18px] w-[18px]" aria-hidden="true" />
          ) : (
            <Moon className="h-[18px] w-[18px]" aria-hidden="true" />
          )}
        </button>

        <button
          type="button"
          role="switch"
          aria-checked={devMode}
          onClick={onToggleDevMode}
          className={`pointer-events-auto inline-flex min-h-12 items-center gap-2.5 rounded-full border-[1.5px] border-outline px-3.5 text-xs font-semibold shadow-sm backdrop-blur-md transition-colors duration-150 ease-[var(--ease-effects)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary cursor-pointer ${
            devMode
              ? 'bg-primary-container text-on-primary-container'
              : 'bg-surface-container-high text-on-surface hover:bg-surface-container-highest'
          }`}
        >
          <span className="whitespace-nowrap">Dev Mode</span>
          <span
            aria-hidden="true"
            className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border-[1.5px] transition-colors duration-150 ease-[var(--ease-effects)] ${
              devMode
                ? 'border-primary bg-primary'
                : 'border-outline bg-surface-container-lowest'
            }`}
          >
            <span
              className={`h-3 w-3 rounded-full transition-transform duration-200 ease-[var(--ease-spatial-fast)] ${
                devMode
                  ? 'translate-x-[18px] bg-on-primary'
                  : 'translate-x-[2px] bg-on-surface-variant'
              }`}
            />
          </span>
        </button>

        <button
          type="button"
          aria-label="Help and replay tour"
          title="Help and replay tour"
          onClick={onReplayTour}
          className={ICON_BUTTON_BASE}
        >
          <CircleHelp className="h-[18px] w-[18px]" aria-hidden="true" />
        </button>
      </div>

      {!dockOpen && (
        <button
          type="button"
          aria-expanded={false}
          title="Open Control Studio"
          data-testid="open-tools-pill"
          onClick={onOpenDock}
          className="pointer-events-auto order-2 ml-auto inline-flex min-h-12 items-center gap-2 rounded-full border-[1.5px] border-outline bg-surface-container px-4 text-sm font-semibold text-on-surface shadow-sm backdrop-blur-md transition-colors duration-150 ease-[var(--ease-effects)] hover:bg-surface-container-high active:bg-surface-container-highest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary md:order-3 md:ml-0 cursor-pointer"
        >
          <SlidersHorizontal className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Tools</span>
        </button>
      )}
    </header>
  );
}

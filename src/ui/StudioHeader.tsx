import { useEffect, useId, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import {
  Check,
  CircleHelp,
  Moon,
  MoreVertical,
  RotateCcw,
  SlidersHorizontal,
  Sun,
} from 'lucide-react';
import type { ThemeMode } from './useStudioState';

export interface StudioHeaderProps {
  readonly isSolved: boolean;
  readonly isSolving?: boolean;
  readonly theme: ThemeMode;
  readonly devMode: boolean;
  readonly dockOpen: boolean;
  readonly focusMode?: boolean | undefined;
  readonly moreMenuOpen?: boolean | undefined;
  readonly onMoreMenuOpenChange?: ((open: boolean) => void) | undefined;
  readonly onResetCamera: () => void;
  readonly onToggleTheme: () => void;
  readonly onToggleDevMode: () => void;
  readonly onReplayTour: () => void;
  readonly onOpenDock: () => void;
}

type CubeChipStatus = 'solved' | 'scrambled' | 'solving' | 'playing';

const STATUS_CHIP_STYLES: Readonly<Record<CubeChipStatus, string>> = {
  solving: 'bg-tertiary-container text-on-tertiary-container border-[1.5px] border-outline',
  solved: 'bg-success-container text-on-success-container border-[1.5px] border-outline',
  scrambled: 'bg-surface-container-high text-on-surface border-[1.5px] border-outline',
  playing: 'bg-primary-container text-on-primary-container border-[1.5px] border-outline',
};

const STATUS_CHIP_LABELS: Readonly<Record<CubeChipStatus, string>> = {
  solving: 'Solving…',
  solved: 'Solved',
  scrambled: 'Scrambled',
  playing: 'Playing',
};

const STATUS_DOT_STYLES: Readonly<Record<CubeChipStatus, string>> = {
  solving: 'bg-tertiary animate-pulse',
  solved: 'bg-success',
  scrambled: 'bg-on-surface-variant',
  playing: 'bg-primary animate-pulse',
};

const ICON_BUTTON_BASE =
  'pointer-events-auto inline-flex min-h-12 min-w-12 items-center justify-center rounded-full border-[1.5px] border-outline bg-surface-container text-on-surface shadow-sm backdrop-blur-md transition-colors duration-150 ease-[var(--ease-effects)] hover:bg-surface-container-high active:bg-surface-container-highest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary cursor-pointer';

const MENU_ITEM_CLASS =
  'flex min-h-12 w-full items-center gap-2.5 rounded-[var(--radius-connected)] px-3 text-left text-sm font-medium text-on-surface transition-colors duration-150 ease-[var(--ease-effects)] hover:bg-surface-container-high focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary cursor-pointer';

export function StudioHeader({
  isSolved,
  isSolving = false,
  theme,
  devMode,
  dockOpen,
  focusMode = false,
  moreMenuOpen: moreMenuOpenProp,
  onMoreMenuOpenChange,
  onResetCamera,
  onToggleTheme,
  onToggleDevMode,
  onReplayTour,
  onOpenDock,
}: StudioHeaderProps): ReactElement {
  const [uncontrolledMoreOpen, setUncontrolledMoreOpen] = useState<boolean>(false);
  const moreRootRef = useRef<HTMLDivElement | null>(null);
  const moreButtonRef = useRef<HTMLButtonElement | null>(null);
  const moreMenuId = useId();

  const isMoreControlled = moreMenuOpenProp !== undefined;
  const effectiveMoreOpen =
    !focusMode && (isMoreControlled ? moreMenuOpenProp : uncontrolledMoreOpen);
  const status: CubeChipStatus = focusMode
    ? 'playing'
    : isSolving
      ? 'solving'
      : isSolved
        ? 'solved'
        : 'scrambled';
  const themeLabel = theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode';

  const setMenuOpen = (next: boolean): void => {
    if (!isMoreControlled) {
      setUncontrolledMoreOpen(next);
    }
    onMoreMenuOpenChange?.(next);
  };

  useEffect(() => {
    if (!effectiveMoreOpen) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') {
        return;
      }
      event.preventDefault();
      if (!isMoreControlled) {
        setUncontrolledMoreOpen(false);
      }
      onMoreMenuOpenChange?.(false);
      moreButtonRef.current?.focus();
    };

    const handleMouseDown = (event: MouseEvent): void => {
      const root = moreRootRef.current;
      if (root === null || !(event.target instanceof Node)) {
        return;
      }
      if (!root.contains(event.target)) {
        if (!isMoreControlled) {
          setUncontrolledMoreOpen(false);
        }
        onMoreMenuOpenChange?.(false);
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handleMouseDown);
    return (): void => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handleMouseDown);
    };
  }, [effectiveMoreOpen, isMoreControlled, onMoreMenuOpenChange]);

  if (focusMode) {
    return (
      <header
        data-focus-mode="true"
        className="fixed inset-x-0 top-0 z-30 pointer-events-none flex items-center justify-start px-3 pt-[max(10px,env(safe-area-inset-top))]"
      >
        <a
          href="#cube-stage"
          className="sr-only focus:not-sr-only focus:pointer-events-auto focus:inline-flex focus:items-center focus:min-h-12 focus:rounded-full focus:bg-primary focus:px-4 focus:text-sm focus:font-semibold focus:text-on-primary focus:outline-2 focus:outline-offset-2 focus:outline-primary"
        >
          Skip to 3D cube stage
        </a>

        <div className="pointer-events-auto flex min-h-10 items-center gap-2 rounded-full border-[1.5px] border-outline bg-surface-container/90 py-1 pl-2 pr-2.5 shadow-sm backdrop-blur-md">
          <span
            aria-hidden="true"
            className="grid h-6 w-6 shrink-0 grid-cols-2 grid-rows-2 gap-0.5 rounded-md bg-cubie-body p-0.5 shadow-inner"
          >
            <span className="rounded-[2px] bg-wca-u" />
            <span className="rounded-[2px] bg-wca-r" />
            <span className="rounded-[2px] bg-wca-f" />
            <span className="rounded-[2px] bg-wca-d" />
          </span>

          <h1
            translate="no"
            className="text-xs font-bold tracking-tight text-on-surface"
          >
            Turn20
          </h1>

          <span
            role="status"
            aria-live="polite"
            data-testid="cube-status-chip"
            data-cube-status={status}
            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold leading-4 ${STATUS_CHIP_STYLES[status]}`}
          >
            <span
              aria-hidden="true"
              className={`h-1.5 w-1.5 shrink-0 rounded-full ${STATUS_DOT_STYLES[status]}`}
            />
            {STATUS_CHIP_LABELS[status]}
          </span>
        </div>
      </header>
    );
  }

  return (
    <header
      className={`fixed inset-x-0 top-0 z-30 pointer-events-none flex flex-nowrap items-center justify-between gap-1.5 px-3 md:gap-2 md:px-4 pt-[max(12px,env(safe-area-inset-top))] md:pt-[max(16px,env(safe-area-inset-top))] [@media(max-height:500px)]:pt-[max(8px,env(safe-area-inset-top))] transition-[padding] duration-300 ease-[var(--ease-spatial-default)] ${
        dockOpen ? 'xl:pr-[calc(var(--stage-right-inset)+16px)]' : ''
      }`}
    >
      <a
        href="#cube-stage"
        className="sr-only focus:not-sr-only focus:pointer-events-auto focus:inline-flex focus:items-center focus:min-h-12 focus:rounded-full focus:bg-primary focus:px-4 focus:text-sm focus:font-semibold focus:text-on-primary focus:outline-2 focus:outline-offset-2 focus:outline-primary"
      >
        Skip to 3D cube stage
      </a>

      <div className="pointer-events-auto order-1 flex min-h-12 min-w-0 shrink items-center gap-1.5 rounded-full border-[1.5px] border-outline bg-surface-container/95 py-1.5 pl-2 pr-2.5 shadow-sm backdrop-blur-md md:gap-2.5 md:pl-2.5 md:pr-3">
        <span
          aria-hidden="true"
          className="grid h-6 w-6 shrink-0 grid-cols-2 grid-rows-2 gap-0.5 rounded-lg bg-cubie-body p-0.5 shadow-inner md:h-7 md:w-7 md:p-1"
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
          className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold leading-5 whitespace-nowrap md:gap-1.5 md:px-2.5 md:text-xs ${STATUS_CHIP_STYLES[status]}`}
        >
          <span
            aria-hidden="true"
            className={`h-2 w-2 shrink-0 rounded-full ${STATUS_DOT_STYLES[status]}`}
          />
          {STATUS_CHIP_LABELS[status]}
        </span>
      </div>

      <div className="pointer-events-auto order-2 hidden items-center justify-end gap-2 md:ml-auto md:flex">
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

      <div className="pointer-events-auto order-2 ml-auto flex shrink-0 items-center gap-1.5 md:order-3 md:ml-0 md:gap-2">
        <div ref={moreRootRef} className="relative flex md:hidden">
          <button
            ref={moreButtonRef}
            type="button"
            data-testid="mobile-header-more-button"
            aria-label="More studio options"
            title="More studio options"
            aria-haspopup="menu"
            aria-expanded={effectiveMoreOpen}
            aria-controls={moreMenuId}
            onClick={() => {
              setMenuOpen(!effectiveMoreOpen);
            }}
            className={ICON_BUTTON_BASE}
          >
            <MoreVertical className="h-[18px] w-[18px]" aria-hidden="true" />
          </button>

          {effectiveMoreOpen ? (
            <div
              id={moreMenuId}
              role="menu"
              aria-label="More studio options"
              data-testid="mobile-header-more-menu"
              className="absolute right-0 top-full z-40 mt-2 min-w-[216px] rounded-[var(--radius-card)] border-[1.5px] border-outline bg-surface-container-low p-1.5 shadow-lg backdrop-blur-md"
            >
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  onResetCamera();
                }}
                className={MENU_ITEM_CLASS}
              >
                <RotateCcw className="h-4 w-4 shrink-0 text-on-surface-variant" aria-hidden="true" />
                <span>Reset Camera</span>
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  onToggleTheme();
                }}
                className={MENU_ITEM_CLASS}
              >
                {theme === 'dark' ? (
                  <Sun className="h-4 w-4 shrink-0 text-on-surface-variant" aria-hidden="true" />
                ) : (
                  <Moon className="h-4 w-4 shrink-0 text-on-surface-variant" aria-hidden="true" />
                )}
                <span>{themeLabel}</span>
              </button>

              <button
                type="button"
                role="menuitemcheckbox"
                aria-checked={devMode}
                onClick={() => {
                  setMenuOpen(false);
                  onToggleDevMode();
                }}
                className={MENU_ITEM_CLASS}
              >
                <span
                  aria-hidden="true"
                  className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded border-[1.5px] ${
                    devMode
                      ? 'border-primary bg-primary text-on-primary'
                      : 'border-outline bg-transparent'
                  }`}
                >
                  {devMode ? <Check className="h-3 w-3" /> : null}
                </span>
                <span>Dev Mode</span>
              </button>

              <div role="separator" className="my-1 border-t border-outline-variant" />

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  onReplayTour();
                }}
                className={MENU_ITEM_CLASS}
              >
                <CircleHelp className="h-4 w-4 shrink-0 text-on-surface-variant" aria-hidden="true" />
                <span>Replay Tour</span>
              </button>
            </div>
          ) : null}
        </div>

        {!dockOpen && (
          <button
            type="button"
            aria-expanded={false}
            title="Open Control Studio"
            data-testid="open-tools-pill"
            onClick={onOpenDock}
            className="pointer-events-auto inline-flex min-h-12 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border-[1.5px] border-outline bg-surface-container px-2.5 text-xs font-semibold text-on-surface shadow-sm backdrop-blur-md transition-colors duration-150 ease-[var(--ease-effects)] hover:bg-surface-container-high active:bg-surface-container-highest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary md:gap-2 md:px-4 md:text-sm cursor-pointer"
          >
            <SlidersHorizontal className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Tools</span>
          </button>
        )}
      </div>
    </header>
  );
}

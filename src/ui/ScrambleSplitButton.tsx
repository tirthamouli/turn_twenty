import { useEffect, useId, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import { Box, ChevronDown, Dices, PenLine, Shuffle, Sparkles } from 'lucide-react';
import { CLASSIC_PRESETS } from '../core';
import type { ClassicPresetId } from '../core';

export interface ScrambleSplitButtonProps {
  readonly variant?: 'primary' | 'secondary' | undefined;
  readonly disabled?: boolean | undefined;
  readonly compact?: boolean | undefined;
  readonly open?: boolean | undefined;
  readonly onOpenChange?: ((open: boolean) => void) | undefined;
  readonly onScrambleRandom: () => void;
  readonly onScrambleEasy: () => void;
  readonly onSelectPreset: (presetId: ClassicPresetId) => void;
  readonly onOpenCustomNotation: () => void;
}

const VARIANT_CLASSES: Readonly<Record<'primary' | 'secondary', string>> = {
  primary:
    'bg-primary text-on-primary border-[1.5px] border-primary hover:opacity-90 active:opacity-85',
  secondary:
    'bg-secondary-container text-on-secondary-container border-[1.5px] border-outline hover:bg-surface-container-highest active:bg-surface-container-high',
};

const MENU_ITEM_CLASS =
  'flex min-h-12 w-full items-center gap-2.5 rounded-[var(--radius-connected)] px-3 text-left text-sm font-medium text-on-surface transition-colors duration-150 ease-[var(--ease-effects)] hover:bg-surface-container-high focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary cursor-pointer';

export function ScrambleSplitButton({
  variant = 'secondary',
  disabled = false,
  compact = false,
  open,
  onOpenChange,
  onScrambleRandom,
  onScrambleEasy,
  onSelectPreset,
  onOpenCustomNotation,
}: ScrambleSplitButtonProps): ReactElement {
  const [uncontrolledOpen, setUncontrolledOpen] = useState<boolean>(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const caretRef = useRef<HTMLButtonElement | null>(null);
  const menuId = useId();

  const isControlled = open !== undefined;
  const isOpen = !disabled && (isControlled ? open : uncontrolledOpen);
  const surfaceClass = VARIANT_CLASSES[variant];

  const setMenuOpen = (next: boolean): void => {
    if (!isControlled) {
      setUncontrolledOpen(next);
    }
    onOpenChange?.(next);
  };

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') {
        return;
      }
      event.preventDefault();
      if (!isControlled) {
        setUncontrolledOpen(false);
      }
      onOpenChange?.(false);
      caretRef.current?.focus();
    };

    const handleMouseDown = (event: MouseEvent): void => {
      const root = rootRef.current;
      if (root === null || !(event.target instanceof Node)) {
        return;
      }
      if (!root.contains(event.target)) {
        if (!isControlled) {
          setUncontrolledOpen(false);
        }
        onOpenChange?.(false);
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handleMouseDown);
    return (): void => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handleMouseDown);
    };
  }, [isControlled, isOpen, onOpenChange]);

  const handlePrimaryClick = (): void => {
    if (isOpen) {
      setMenuOpen(false);
    }
    onScrambleRandom();
  };

  const handleCaretClick = (): void => {
    setMenuOpen(!isOpen);
  };

  return (
    <div
      ref={rootRef}
      data-testid="scramble-split-button"
      data-variant={variant}
      className="relative inline-flex"
    >
      <div className="inline-flex items-center gap-[2px]">
        <button
          type="button"
          disabled={disabled}
          onClick={handlePrimaryClick}
          className={`split-btn-left inline-flex min-h-12 items-center gap-2 whitespace-nowrap px-5 text-sm font-semibold transition-[background-color,border-color,color,opacity] duration-150 ease-[var(--ease-effects)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer ${
            compact
              ? 'max-md:gap-1.5 max-md:px-3 max-md:text-xs [@media(max-height:500px)]:gap-1.5 [@media(max-height:500px)]:px-3 [@media(max-height:500px)]:text-xs'
              : ''
          } ${surfaceClass}`}
        >
          <Shuffle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Scramble</span>
        </button>

        <button
          ref={caretRef}
          type="button"
          disabled={disabled}
          aria-label="Scramble options"
          title="Scramble options"
          aria-haspopup="menu"
          aria-expanded={isOpen}
          aria-controls={menuId}
          onClick={handleCaretClick}
          className={`split-btn-right inline-flex min-h-12 min-w-12 items-center justify-center transition-[background-color,border-color,color,opacity] duration-150 ease-[var(--ease-effects)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer ${surfaceClass}`}
        >
          <ChevronDown
            className={`h-4 w-4 shrink-0 transition-transform duration-200 ease-[var(--ease-spatial-default)] ${
              isOpen ? 'rotate-180' : ''
            }`}
            aria-hidden="true"
          />
        </button>
      </div>

      {isOpen ? (
        <div
          id={menuId}
          role="menu"
          aria-label="Scramble options"
          className="absolute bottom-full left-0 z-40 mb-2 min-w-[236px] rounded-[var(--radius-card)] border-[1.5px] border-outline bg-surface-container-low p-1.5 shadow-lg backdrop-blur-md"
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setMenuOpen(false);
              onScrambleRandom();
            }}
            className={MENU_ITEM_CLASS}
          >
            <Dices className="h-4 w-4 shrink-0 text-on-surface-variant" aria-hidden="true" />
            <span>Random (~20 turns)</span>
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setMenuOpen(false);
              onScrambleEasy();
            }}
            className={MENU_ITEM_CLASS}
          >
            <Sparkles className="h-4 w-4 shrink-0 text-on-surface-variant" aria-hidden="true" />
            <span>Easy (6–8 turns)</span>
          </button>

          <div
            role="separator"
            className="my-1.5 border-t border-outline-variant"
          />

          <div className="px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-on-surface-variant">
            Classic Patterns
          </div>

          {CLASSIC_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              role="menuitem"
              onClick={() => {
                setMenuOpen(false);
                onSelectPreset(preset.id);
              }}
              className={MENU_ITEM_CLASS}
            >
              <Box className="h-4 w-4 shrink-0 text-on-surface-variant" aria-hidden="true" />
              <span>{preset.name}</span>
            </button>
          ))}

          <div
            role="separator"
            className="my-1.5 border-t border-outline-variant"
          />

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setMenuOpen(false);
              caretRef.current?.focus();
              onOpenCustomNotation();
            }}
            className={MENU_ITEM_CLASS}
          >
            <PenLine className="h-4 w-4 shrink-0 text-on-surface-variant" aria-hidden="true" />
            <span>Custom Notation…</span>
          </button>
        </div>
      ) : null}
    </div>
  );
}

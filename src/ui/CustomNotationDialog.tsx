import { useEffect, useId, useRef, useState } from 'react';
import type { ReactElement, SubmitEvent } from 'react';
import { AlertCircle, X } from 'lucide-react';
import { NotationError, parseMoves, validateFacelets } from '../core';
import type { NotationErrorCode, ValidationErrorCode } from '../core';
import type { CustomInputResult } from './useStudioState';
import { useDialogFocusTrap } from './useDialogFocusTrap';

export interface CustomNotationDialogProps {
  readonly open: boolean;
  readonly devMode: boolean;
  readonly onClose: () => void;
  readonly onApply: (rawInput: string) => CustomInputResult | undefined;
}

interface InlineError {
  readonly message: string;
  readonly code?: ValidationErrorCode | NotationErrorCode;
}

interface CustomNotationDialogContentProps {
  readonly devMode: boolean;
  readonly onClose: () => void;
  readonly onApply: (rawInput: string) => CustomInputResult | undefined;
}

function isDevFaceletCandidate(trimmed: string): boolean {
  return (
    !/\s/.test(trimmed) &&
    (trimmed.length === 54 || (trimmed.length >= 20 && /^[URFDLB]+$/.test(trimmed)))
  );
}

function isPlainFaceletCandidate(trimmed: string): boolean {
  return !/\s/.test(trimmed) && trimmed.length === 54 && /^[URFDLB]+$/i.test(trimmed);
}

function CustomNotationDialogContent({
  devMode,
  onClose,
  onApply,
}: CustomNotationDialogContentProps): ReactElement {
  const [rawInput, setRawInput] = useState<string>('');
  const [errorState, setErrorState] = useState<InlineError | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const titleId = useId();
  const descId = useId();
  const inputId = useId();
  const errorId = useId();

  useDialogFocusTrap({
    containerRef: dialogRef,
    initialFocusRef: textareaRef,
  });

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') {
        return;
      }
      event.preventDefault();
      onClose();
    };

    document.addEventListener('keydown', handleKeyDown);
    return (): void => {
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose]);

  const handleSubmit = (event: SubmitEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const trimmed = rawInput.trim();

    if (trimmed.length === 0) {
      setErrorState({
        message: devMode
          ? 'Enter Singmaster moves or a 54-character URFDLB facelet string.'
          : "Enter at least one Singmaster move (for example, R U R' U').",
      });
      return;
    }

    let validatedAsFacelet = false;

    if (devMode && isDevFaceletCandidate(trimmed)) {
      const validation = validateFacelets(trimmed);
      if (!validation.valid) {
        setErrorState({
          message:
            validation.error ??
            "This cube layout can't be solved without taking stickers off.",
          ...(validation.code !== undefined ? { code: validation.code } : {}),
        });
        return;
      }
      validatedAsFacelet = true;
    } else if (!devMode && isPlainFaceletCandidate(trimmed)) {
      setErrorState({
        message:
          'Enter Singmaster moves separated by spaces. Turn on Dev Mode to enter a 54-character facelet string.',
      });
      return;
    }

    if (!validatedAsFacelet) {
      try {
        parseMoves(trimmed);
      } catch (err: unknown) {
        if (err instanceof NotationError) {
          setErrorState({
            message: err.message,
            ...(devMode ? { code: err.code } : {}),
          });
        } else {
          setErrorState({
            message:
              err instanceof Error ? err.message : 'Unable to parse move sequence.',
          });
        }
        return;
      }
    }

    const result = onApply(trimmed);
    if (result !== undefined && !result.ok) {
      setErrorState({
        message: result.error,
        ...(devMode && result.code !== undefined ? { code: result.code } : {}),
      });
      return;
    }

    onClose();
  };

  return (
    <div
      data-testid="custom-dialog-backdrop"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-surface-container-lowest/75 p-4 backdrop-blur-sm"
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
        tabIndex={-1}
        className="max-h-[90dvh] w-full max-w-lg overflow-y-auto overscroll-contain rounded-[var(--radius-dock)] border-[1.5px] border-outline bg-surface-container p-6 text-on-surface shadow-xl focus:outline-none"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex flex-col gap-1">
            <h2 id={titleId} className="text-lg font-bold tracking-tight text-on-surface">
              Custom Notation
            </h2>
            <p id={descId} className="text-sm text-on-surface-variant">
              {devMode
                ? 'Enter space-separated Singmaster moves or a 54-character URFDLB facelet string.'
                : "Enter Singmaster moves separated by spaces (for example, R U R' U' F2)."}
            </p>
          </div>

          <button
            type="button"
            aria-label="Close dialog"
            title="Close dialog"
            onClick={onClose}
            className="inline-flex min-h-12 min-w-12 shrink-0 items-center justify-center rounded-full border-[1.5px] border-transparent text-on-surface-variant transition-colors duration-150 ease-[var(--ease-effects)] hover:border-outline hover:bg-surface-container-high hover:text-on-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary cursor-pointer"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 flex flex-col gap-4" noValidate>
          <div className="flex flex-col gap-2">
            <label
              htmlFor={inputId}
              className="text-xs font-semibold uppercase tracking-wider text-on-surface-variant"
            >
              {devMode ? 'Move sequence or 54-char URFDLB facelets' : 'Move sequence'}
            </label>

            <textarea
              ref={textareaRef}
              id={inputId}
              name="custom-notation"
              autoComplete="off"
              rows={4}
              value={rawInput}
              translate="no"
              spellCheck={false}
              aria-invalid={errorState !== null}
              aria-describedby={errorState !== null ? errorId : undefined}
              placeholder={
                devMode
                  ? "R U R' U' F2  or  54-char URFDLB string"
                  : "R U R' U' F2"
              }
              onChange={(event) => {
                setRawInput(event.target.value);
                if (errorState !== null) {
                  setErrorState(null);
                }
              }}
              className="track-well w-full resize-y rounded-[var(--radius-card)] px-3.5 py-3 font-mono text-sm text-on-surface placeholder:text-on-surface-variant/70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            />
          </div>

          {errorState !== null ? (
            <div
              id={errorId}
              role="alert"
              className="flex items-start gap-2.5 rounded-[var(--radius-card)] border-[1.5px] border-outline bg-error-container px-3.5 py-2.5 text-sm text-on-error-container"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <div className="flex min-w-0 flex-col gap-1">
                <p className="leading-snug">{errorState.message}</p>
                {devMode && errorState.code !== undefined ? (
                  <code
                    translate="no"
                    data-testid="custom-dialog-error-code"
                    className="inline-flex w-fit items-center rounded-md border border-current/40 px-1.5 py-0.5 font-mono text-[11px] font-medium leading-4 tracking-tight"
                  >
                    {errorState.code}
                  </code>
                ) : null}
              </div>
            </div>
          ) : null}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex min-h-12 items-center justify-center rounded-full border-[1.5px] border-outline bg-surface-container-high px-5 text-sm font-semibold text-on-surface transition-colors duration-150 ease-[var(--ease-effects)] hover:bg-surface-container-highest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary cursor-pointer"
            >
              Cancel
            </button>

            <button
              type="submit"
              className="inline-flex min-h-12 items-center justify-center rounded-full border-[1.5px] border-primary bg-primary px-5 text-sm font-semibold text-on-primary transition-opacity duration-150 ease-[var(--ease-effects)] hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary cursor-pointer"
            >
              Apply Scramble
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function CustomNotationDialog({
  open,
  devMode,
  onClose,
  onApply,
}: CustomNotationDialogProps): ReactElement | null {
  if (!open) {
    return null;
  }

  return (
    <CustomNotationDialogContent
      devMode={devMode}
      onClose={onClose}
      onApply={onApply}
    />
  );
}

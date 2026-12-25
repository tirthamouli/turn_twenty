import { useEffect, useId, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  Copy,
  Database,
  FlaskConical,
  Sparkles,
} from 'lucide-react';
import type { ClassicPresetId, FaceletString } from '../core';
import type { OptimalCapabilities, WasmTier } from '../solvers/types';

export interface DevDiagnosticsCardProps {
  readonly devMode: boolean;
  readonly facelets: FaceletString;
  readonly wasmTier: WasmTier;
  readonly optimalCapabilities: OptimalCapabilities;
  readonly optimalTableCached: boolean;
  readonly disabled?: boolean | undefined;
  readonly onSelectWasmTier: (tier: WasmTier) => void;
  readonly onLoadDemoPreset?: ((presetId: ClassicPresetId) => void) | undefined;
  readonly onTriggerParityError?: (() => void) | undefined;
}

type CopyStatus = 'idle' | 'copied' | 'failed';

const WASM_TIERS: readonly {
  readonly tier: WasmTier;
  readonly label: string;
  readonly size: string;
}[] = [
  { tier: 'cube48opt1', label: 'cube48opt1', size: '30 MB' },
  { tier: 'cube48opt3', label: 'cube48opt3', size: '243 MB' },
];

const COPY_RESET_MS = 2000;

type DevDiagnosticsCardContentProps = Omit<DevDiagnosticsCardProps, 'devMode'>;

function DevDiagnosticsCardContent({
  facelets,
  wasmTier,
  optimalCapabilities,
  optimalTableCached,
  disabled = false,
  onSelectWasmTier,
  onLoadDemoPreset,
  onTriggerParityError,
}: DevDiagnosticsCardContentProps): ReactElement {
  const headingId = useId();
  const parityHelpId = useId();
  const [copyStatus, setCopyStatus] = useState<CopyStatus>('idle');
  const resetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = useRef<boolean>(true);

  useEffect(() => {
    mountedRef.current = true;
    return (): void => {
      mountedRef.current = false;
      if (resetTimerRef.current !== null) {
        clearTimeout(resetTimerRef.current);
        resetTimerRef.current = null;
      }
    };
  }, []);

  const handleCopyFacelets = (): void => {
    if (resetTimerRef.current !== null) {
      clearTimeout(resetTimerRef.current);
      resetTimerRef.current = null;
    }

    const executeCopy = async (): Promise<void> => {
      try {
        await navigator.clipboard.writeText(facelets);
        if (mountedRef.current) {
          setCopyStatus('copied');
        }
      } catch {
        if (mountedRef.current) {
          setCopyStatus('failed');
        }
      }

      if (mountedRef.current) {
        resetTimerRef.current = setTimeout(() => {
          setCopyStatus('idle');
          resetTimerRef.current = null;
        }, COPY_RESET_MS);
      }
    };

    void executeCopy();
  };

  return (
    <section
      aria-labelledby={headingId}
      data-testid="dev-diagnostics-card"
      className="flex flex-col gap-3.5 rounded-[var(--radius-card)] border-[1.5px] border-outline-variant bg-surface-container-low p-3.5"
    >
      <div className="flex items-center justify-between gap-2">
        <h3
          id={headingId}
          className="text-xs font-bold uppercase tracking-wider text-on-surface-variant"
        >
          Dev Diagnostics
        </h3>

        {optimalTableCached ? (
          <span
            data-testid="dev-idb-cached-badge"
            className="inline-flex items-center gap-1 rounded-full border border-outline bg-success-container px-2.5 py-0.5 text-[11px] font-semibold text-on-success-container"
          >
            <Database className="h-3 w-3 shrink-0" aria-hidden="true" />
            IndexedDB Cached
          </span>
        ) : (
          <span
            data-testid="dev-idb-uncached-badge"
            className="inline-flex items-center gap-1 rounded-full border border-outline-variant bg-surface-container px-2.5 py-0.5 text-[11px] font-semibold text-on-surface-variant"
          >
            Not Cached
          </span>
        )}
      </div>

      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-on-surface-variant">
            URFDLB Facelets
          </span>
          <span className="font-mono text-[11px] tabular-nums text-on-surface-variant">
            {String(facelets.length)} chars
          </span>
        </div>

        <div className="track-well rounded-[var(--radius-connected)] p-2.5">
          <code
            translate="no"
            data-testid="dev-facelet-string"
            className="block break-all font-mono text-[11px] leading-relaxed tracking-wider text-on-surface"
          >
            {facelets}
          </code>
        </div>

        <button
          type="button"
          data-testid="copy-facelets-button"
          onClick={handleCopyFacelets}
          className={`inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-full border-[1.5px] border-outline px-4 text-xs font-semibold transition-colors duration-150 ease-[var(--ease-effects)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary cursor-pointer ${
            copyStatus === 'copied'
              ? 'bg-success-container text-on-success-container'
              : copyStatus === 'failed'
                ? 'bg-error-container text-on-error-container'
                : 'bg-surface-container text-on-surface hover:bg-surface-container-high'
          }`}
        >
          {copyStatus === 'copied' ? (
            <>
              <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Copied</span>
            </>
          ) : copyStatus === 'failed' ? (
            <>
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Copy failed</span>
            </>
          ) : (
            <>
              <Copy className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Copy</span>
            </>
          )}
        </button>
      </div>

      <div className="flex flex-col gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-on-surface-variant">
          WASM Pruning Tier
        </span>

        <div
          role="group"
          aria-label="Optimal WASM table tier"
          data-testid="wasm-tier-selector"
          className="grid grid-cols-2 gap-2"
        >
          {WASM_TIERS.map(({ tier, label, size }) => {
            const isSelected = wasmTier === tier;
            return (
              <button
                key={tier}
                type="button"
                data-testid={`wasm-tier-${tier}`}
                aria-pressed={isSelected}
                disabled={disabled || !optimalCapabilities.supported}
                onClick={() => {
                  onSelectWasmTier(tier);
                }}
                className={`inline-flex min-h-12 flex-col items-center justify-center rounded-[var(--radius-connected)] border-[1.5px] border-outline px-2.5 py-1.5 transition-colors duration-150 ease-[var(--ease-effects)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer ${
                  isSelected
                    ? 'bg-tertiary-container text-on-tertiary-container'
                    : 'bg-surface-container text-on-surface hover:bg-surface-container-high'
                }`}
              >
                <span translate="no" className="font-mono text-[11px] font-bold">
                  {label}
                </span>
                <span className="text-[11px] font-medium tabular-nums opacity-85">
                  {size}
                </span>
              </button>
            );
          })}
        </div>

        {!optimalCapabilities.supported ? (
          <p
            data-testid="dev-optimal-unsupported-note"
            className="flex items-start gap-2 rounded-[var(--radius-connected)] border-[1.5px] border-outline bg-warning-container px-2.5 py-2 font-mono text-[11px] leading-snug text-on-warning-container"
          >
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{optimalCapabilities.reason ?? 'UNSUPPORTED_ENVIRONMENT'}</span>
          </p>
        ) : null}
      </div>

      <div className="flex flex-col gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-on-surface-variant">
          Pattern Presets
        </span>

        <div
          role="group"
          aria-label="Pattern presets"
          className="grid grid-cols-2 gap-2"
        >
          <button
            type="button"
            data-testid="dev-demo-superflip"
            disabled={disabled || onLoadDemoPreset === undefined}
            onClick={() => {
              onLoadDemoPreset?.('superflip');
            }}
            className="inline-flex min-h-12 items-center justify-center gap-1.5 rounded-[var(--radius-connected)] border-[1.5px] border-outline bg-surface-container px-3 text-xs font-semibold text-on-surface transition-colors duration-150 ease-[var(--ease-effects)] hover:bg-surface-container-high focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
          >
            <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Superflip</span>
          </button>

          <button
            type="button"
            data-testid="dev-demo-checkerboard"
            disabled={disabled || onLoadDemoPreset === undefined}
            onClick={() => {
              onLoadDemoPreset?.('checkerboard');
            }}
            className="inline-flex min-h-12 items-center justify-center gap-1.5 rounded-[var(--radius-connected)] border-[1.5px] border-outline bg-surface-container px-3 text-xs font-semibold text-on-surface transition-colors duration-150 ease-[var(--ease-effects)] hover:bg-surface-container-high focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
          >
            <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Checkerboard</span>
          </button>
        </div>
      </div>

      <details
        data-testid="dev-validator-qa"
        className="group rounded-[var(--radius-connected)] border-[1.5px] border-outline-variant bg-surface-container-low"
      >
        <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 rounded-[var(--radius-connected)] px-3 text-[11px] font-semibold uppercase tracking-wide text-on-surface-variant transition-colors duration-150 ease-[var(--ease-effects)] hover:bg-surface-container focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary [&::-webkit-details-marker]:hidden">
          <span>Validator QA</span>
          <ChevronDown
            className="h-4 w-4 shrink-0 transition-transform duration-150 ease-[var(--ease-effects)] group-open:rotate-180"
            aria-hidden="true"
          />
        </summary>

        <div className="flex flex-col gap-2.5 border-t border-outline-variant px-3 pb-3 pt-2.5">
          <p
            id={parityHelpId}
            className="text-xs leading-relaxed text-on-surface-variant"
          >
            Simulates an impossible cube state (one twisted corner) to test the parity validator and alert banner. Your current cube is not modified.
          </p>

          <button
            type="button"
            data-testid="dev-test-parity-error"
            aria-describedby={parityHelpId}
            title="Tests the parity validator without changing your cube"
            disabled={disabled || onTriggerParityError === undefined}
            onClick={() => {
              onTriggerParityError?.();
            }}
            className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-[var(--radius-connected)] border-[1.5px] border-outline bg-surface-container px-3 text-xs font-semibold text-on-surface transition-colors duration-150 ease-[var(--ease-effects)] hover:bg-surface-container-high focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
          >
            <FlaskConical className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Simulate Corner Twist</span>
          </button>
        </div>
      </details>
    </section>
  );
}

export function DevDiagnosticsCard({
  devMode,
  ...rest
}: DevDiagnosticsCardProps): ReactElement | null {
  if (!devMode) {
    return null;
  }

  return <DevDiagnosticsCardContent {...rest} />;
}

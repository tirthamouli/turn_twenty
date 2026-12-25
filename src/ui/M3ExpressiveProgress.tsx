import { memo, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ReactElement } from 'react';

export interface M3ExpressiveProgressProps {
  readonly value?: number | undefined;
  readonly tone?: 'primary' | 'tertiary' | undefined;
  readonly label: string;
  readonly reducedMotion?: boolean | undefined;
  readonly className?: string | undefined;
  readonly 'data-testid'?: string | undefined;
}

export interface M3ExpressiveLoaderProps {
  readonly tone?: 'primary' | 'tertiary' | undefined;
  readonly reducedMotion?: boolean | undefined;
  readonly className?: string | undefined;
}

const DEFAULT_SVG_WIDTH = 320;
const SVG_HEIGHT = 14;
const CENTER_Y = 7;
const STROKE_WIDTH = 4;
const CAP_RADIUS = 2;
const CAP_PLUS_GAP = 6; // 2px round stroke cap + 4px M3E track gap
const DET_WAVELENGTH = 32;
const INDET_WAVELENGTH = 28;
const BASE_AMPLITUDE = 3;
const HALF_WAVE_CP_X_RATIO = 2 / (3 * Math.PI);
const HALF_WAVE_CP_Y_FACTOR = 4 / 3;

const SOFT_BURST_PATH =
  'M 9 1.5 C 11.2 1.5 11.9 3.6 13.6 4.4 C 15.3 5.2 16.5 6.8 16.5 9 C 16.5 11.2 15.3 12.8 13.6 13.6 C 11.9 14.4 11.2 16.5 9 16.5 C 6.8 16.5 6.1 14.4 4.4 13.6 C 2.7 12.8 1.5 11.2 1.5 9 C 1.5 6.8 2.7 5.2 4.4 4.4 C 6.1 3.6 6.8 1.5 9 1.5 Z';

function clampUnit(raw: number): number {
  if (!Number.isFinite(raw)) {
    return 0;
  }
  return Math.min(1, Math.max(0, raw));
}

function formatNum(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(2);
}

function buildSineWavePath(
  totalWidth: number,
  wavelength: number,
  amplitude: number,
  centerY: number,
): string {
  if (amplitude <= 0.01) {
    return `M 0 ${formatNum(centerY)} L ${formatNum(totalWidth)} ${formatNum(centerY)}`;
  }

  const halfWave = wavelength / 2;
  const cpOffset = HALF_WAVE_CP_X_RATIO * wavelength;
  const peakOffset = HALF_WAVE_CP_Y_FACTOR * amplitude;
  const segments = Math.ceil(totalWidth / halfWave);

  const parts: string[] = [`M 0 ${formatNum(centerY)}`];
  for (let i = 0; i < segments; i += 1) {
    const x0 = i * halfWave;
    const x1 = x0 + halfWave;
    const sign = i % 2 === 0 ? -1 : 1;
    const cpY = centerY + sign * peakOffset;
    parts.push(
      `C ${formatNum(x0 + cpOffset)} ${formatNum(cpY)}, ${formatNum(x1 - cpOffset)} ${formatNum(cpY)}, ${formatNum(x1)} ${formatNum(centerY)}`,
    );
  }
  return parts.join(' ');
}

function getToneAccentColor(tone: 'primary' | 'tertiary'): string {
  return tone === 'tertiary' ? 'var(--color-tertiary)' : 'var(--color-primary)';
}

function getToneContainerColor(tone: 'primary' | 'tertiary'): string {
  return tone === 'tertiary'
    ? 'var(--color-tertiary-container)'
    : 'var(--color-primary-container)';
}

function renderStaticDeterminateSvg(
  svgWidth: number,
  activeEnd: number,
  clamped: number,
  accentColor: string,
): ReactElement {
  const showActive = activeEnd > CAP_RADIUS;
  const trackStart = showActive ? activeEnd + CAP_PLUS_GAP : CAP_RADIUS;
  const trackEnd = svgWidth - CAP_RADIUS;
  const showTrack = trackStart < trackEnd;
  const showStopDot = clamped < 0.99;

  return (
    <svg
      width={svgWidth}
      height={SVG_HEIGHT}
      viewBox={`0 0 ${String(svgWidth)} ${String(SVG_HEIGHT)}`}
      className="block h-[14px] w-full"
      aria-hidden="true"
    >
      {showActive ? (
        <line
          x1={CAP_RADIUS}
          y1={CENTER_Y}
          x2={Math.max(CAP_RADIUS, activeEnd - CAP_RADIUS)}
          y2={CENTER_Y}
          stroke={accentColor}
          strokeWidth={STROKE_WIDTH}
          strokeLinecap="round"
        />
      ) : null}
      {showTrack ? (
        <line
          x1={trackStart}
          y1={CENTER_Y}
          x2={trackEnd}
          y2={CENTER_Y}
          stroke="var(--color-outline)"
          strokeWidth={STROKE_WIDTH}
          strokeLinecap="round"
        />
      ) : null}
      {showStopDot ? (
        <circle cx={trackEnd} cy={CENTER_Y} r={CAP_RADIUS} fill={accentColor} />
      ) : null}
    </svg>
  );
}

function renderStaticIndeterminateSvg(
  svgWidth: number,
  accentColor: string,
): ReactElement {
  const barWidth = Math.max(0, Math.round(svgWidth * 0.4));
  const barX = Math.round((svgWidth - barWidth) / 2);

  return (
    <svg
      width={svgWidth}
      height={SVG_HEIGHT}
      viewBox={`0 0 ${String(svgWidth)} ${String(SVG_HEIGHT)}`}
      className="block h-[14px] w-full"
      aria-hidden="true"
    >
      <rect
        x={CAP_RADIUS}
        y={5}
        width={Math.max(0, svgWidth - STROKE_WIDTH)}
        height={STROKE_WIDTH}
        rx={CAP_RADIUS}
        fill="var(--color-outline)"
      />
      <rect
        x={barX}
        y={5}
        width={barWidth}
        height={STROKE_WIDTH}
        rx={CAP_RADIUS}
        fill={accentColor}
      />
    </svg>
  );
}

export const M3ExpressiveProgress = memo(function M3ExpressiveProgress({
  value,
  tone = 'tertiary',
  label,
  reducedMotion = false,
  className = '',
  'data-testid': dataTestId,
}: M3ExpressiveProgressProps): ReactElement {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [svgWidth, setSvgWidth] = useState<number>(DEFAULT_SVG_WIDTH);
  const rawId = useId();
  const safeId = rawId.replace(/:/g, '');

  const activeClipId = `${safeId}-active-clip`;
  const trackMaskId = `${safeId}-track-mask`;
  const waveMaskId = `${safeId}-wave-mask`;

  useLayoutEffect(() => {
    const element = containerRef.current;
    if (element === null) {
      return;
    }
    const measured = Math.round(element.getBoundingClientRect().width);
    if (measured > 0) {
      setSvgWidth((prev) => (prev === measured ? prev : measured));
    }
  }, []);

  useEffect(() => {
    const element = containerRef.current;
    if (element === null || typeof ResizeObserver === 'undefined') {
      return;
    }

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      const measured = entry !== undefined ? Math.round(entry.contentRect.width) : 0;
      if (measured > 0) {
        setSvgWidth((prev) => (prev === measured ? prev : measured));
      }
    });

    observer.observe(element);
    return (): void => {
      observer.disconnect();
    };
  }, []);

  const isDeterminate = value !== undefined;
  const clamped = isDeterminate ? clampUnit(value) : 0;
  const accentColor = getToneAccentColor(tone);
  const activeEnd = clamped * svgWidth;
  const trackStart = activeEnd > 0 ? activeEnd + CAP_PLUS_GAP : CAP_RADIUS;
  const trackEnd = svgWidth - CAP_RADIUS;

  const determinateAmplitude =
    clamped < 0.03
      ? BASE_AMPLITUDE * (clamped / 0.03)
      : clamped > 0.97
        ? BASE_AMPLITUDE * ((1 - clamped) / 0.03)
        : BASE_AMPLITUDE;
  const detWavePath = useMemo(
    () =>
      isDeterminate
        ? buildSineWavePath(
            svgWidth + DET_WAVELENGTH * 2,
            DET_WAVELENGTH,
            determinateAmplitude,
            CENTER_Y,
          )
        : '',
    [determinateAmplitude, isDeterminate, svgWidth],
  );
  const indetWavePath = useMemo(
    () =>
      !isDeterminate
        ? buildSineWavePath(
            svgWidth + INDET_WAVELENGTH * 2,
            INDET_WAVELENGTH,
            BASE_AMPLITUDE,
            CENTER_Y,
          )
        : '',
    [isDeterminate, svgWidth],
  );

  const animatedSvg = isDeterminate ? (
    <svg
      width={svgWidth}
      height={SVG_HEIGHT}
      viewBox={`0 0 ${String(svgWidth)} ${String(SVG_HEIGHT)}`}
      className="block h-[14px] w-full"
      aria-hidden="true"
    >
      <defs>
        <clipPath id={activeClipId}>
          <rect x={0} y={0} width={activeEnd} height={SVG_HEIGHT} />
        </clipPath>
      </defs>

      {activeEnd > 0 ? (
        <g clipPath={`url(#${activeClipId})`}>
          <path
            d={detWavePath}
            fill="none"
            stroke={accentColor}
            strokeWidth={STROKE_WIDTH}
            strokeLinecap="round"
            className="m3-wave-phase-det"
          />
        </g>
      ) : null}

      {trackStart < trackEnd ? (
        <line
          x1={trackStart}
          y1={CENTER_Y}
          x2={trackEnd}
          y2={CENTER_Y}
          stroke="var(--color-outline)"
          strokeWidth={STROKE_WIDTH}
          strokeLinecap="round"
        />
      ) : null}

      {clamped < 0.99 ? (
        <circle cx={trackEnd} cy={CENTER_Y} r={CAP_RADIUS} fill={accentColor} />
      ) : null}
    </svg>
  ) : (
    <svg
      width={svgWidth}
      height={SVG_HEIGHT}
      viewBox={`0 0 ${String(svgWidth)} ${String(SVG_HEIGHT)}`}
      className="block h-[14px] w-full"
      aria-hidden="true"
    >
      <defs>
        <mask
          id={trackMaskId}
          maskUnits="userSpaceOnUse"
          maskContentUnits="userSpaceOnUse"
          x={0}
          y={0}
          width={svgWidth}
          height={SVG_HEIGHT}
        >
          <rect x={0} y={0} width={svgWidth} height={SVG_HEIGHT} fill="#ffffff" />
          <rect
            x={0}
            y={0}
            width={svgWidth}
            height={SVG_HEIGHT}
            fill="#000000"
            stroke="#000000"
            strokeWidth={8}
            vectorEffect="non-scaling-stroke"
            className="m3-indet-seg1"
          />
          <rect
            x={0}
            y={0}
            width={svgWidth}
            height={SVG_HEIGHT}
            fill="#000000"
            stroke="#000000"
            strokeWidth={8}
            vectorEffect="non-scaling-stroke"
            className="m3-indet-seg2"
          />
        </mask>

        <mask
          id={waveMaskId}
          maskUnits="userSpaceOnUse"
          maskContentUnits="userSpaceOnUse"
          x={0}
          y={0}
          width={svgWidth}
          height={SVG_HEIGHT}
        >
          <rect x={0} y={0} width={svgWidth} height={SVG_HEIGHT} fill="#000000" />
          <rect
            x={0}
            y={0}
            width={svgWidth}
            height={SVG_HEIGHT}
            fill="#ffffff"
            className="m3-indet-seg1"
          />
          <rect
            x={0}
            y={0}
            width={svgWidth}
            height={SVG_HEIGHT}
            fill="#ffffff"
            className="m3-indet-seg2"
          />
        </mask>
      </defs>

      <rect
        x={CAP_RADIUS}
        y={5}
        width={Math.max(0, svgWidth - STROKE_WIDTH)}
        height={STROKE_WIDTH}
        rx={CAP_RADIUS}
        fill="var(--color-outline)"
        mask={`url(#${trackMaskId})`}
      />

      <g mask={`url(#${waveMaskId})`}>
        <path
          d={indetWavePath}
          fill="none"
          stroke={accentColor}
          strokeWidth={STROKE_WIDTH}
          strokeLinecap="round"
          className="m3-wave-phase-indet"
        />
      </g>
    </svg>
  );

  const staticFallbackSvg = isDeterminate
    ? renderStaticDeterminateSvg(svgWidth, activeEnd, clamped, accentColor)
    : renderStaticIndeterminateSvg(svgWidth, accentColor);

  return (
    <div
      ref={containerRef}
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      {...(isDeterminate ? { 'aria-valuenow': Math.round(clamped * 100) } : {})}
      data-testid={dataTestId}
      className={`h-[14px] w-full overflow-hidden ${className}`.trim()}
    >
      {reducedMotion ? (
        staticFallbackSvg
      ) : (
        <>
          <div className="motion-reduce:hidden">{animatedSvg}</div>
          <div className="hidden motion-reduce:block">{staticFallbackSvg}</div>
        </>
      )}
    </div>
  );
});

export const M3ExpressiveLoader = memo(function M3ExpressiveLoader({
  tone = 'tertiary',
  reducedMotion = false,
  className = '',
}: M3ExpressiveLoaderProps): ReactElement {
  const accentColor = getToneAccentColor(tone);
  const containerColor = getToneContainerColor(tone);
  const motionClass = reducedMotion ? '' : 'm3-morph-spin motion-reduce:animate-none';

  return (
    <svg
      width={18}
      height={18}
      viewBox="0 0 18 18"
      aria-hidden="true"
      className={`h-[18px] w-[18px] shrink-0 ${motionClass} ${className}`.trim()}
    >
      <path
        d={SOFT_BURST_PATH}
        fill={containerColor}
        stroke={accentColor}
        strokeWidth={1.5}
        strokeLinejoin="round"
      />
    </svg>
  );
});

// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import {
  M3ExpressiveLoader,
  M3ExpressiveProgress,
} from '../src/ui/M3ExpressiveProgress';

type ResizeCallback = (entries: ResizeObserverEntry[]) => void;

class MockResizeObserver {
  public static latestCallback: ResizeCallback | null = null;
  public static disconnectCount = 0;

  public constructor(callback: ResizeCallback) {
    MockResizeObserver.latestCallback = callback;
  }

  public observe(): void {
    // Wait for explicit trigger in test.
  }

  public unobserve(): void {
    // No-op.
  }

  public disconnect(): void {
    MockResizeObserver.disconnectCount += 1;
  }

  public static triggerWidth(width: number): void {
    const entry = {
      contentRect: {
        width,
        height: 14,
        top: 0,
        left: 0,
        right: width,
        bottom: 14,
        x: 0,
        y: 0,
        toJSON: (): Record<string, never> => ({}),
      },
    } as ResizeObserverEntry;
    MockResizeObserver.latestCallback?.([entry]);
  }
}

const originalResizeObserverDescriptor = Object.getOwnPropertyDescriptor(
  globalThis,
  'ResizeObserver',
);

afterEach(() => {
  cleanup();
  MockResizeObserver.latestCallback = null;
  MockResizeObserver.disconnectCount = 0;
  if (originalResizeObserverDescriptor !== undefined) {
    Object.defineProperty(
      globalThis,
      'ResizeObserver',
      originalResizeObserverDescriptor,
    );
  } else {
    Reflect.deleteProperty(globalThis, 'ResizeObserver');
  }
});

describe('M3ExpressiveProgress', () => {
  it('renders indeterminate mode with 1:1 CSS-pixel SVG, userSpaceOnUse masks, colon-free IDs, and scale-invariant track cutouts', () => {
    render(
      <M3ExpressiveProgress
        label="Searching optimal solution"
        tone="tertiary"
        data-testid="m3-indet"
      />,
    );

    const progress = screen.getByRole('progressbar', {
      name: 'Searching optimal solution',
    });
    expect(progress.getAttribute('aria-valuemin')).toBe('0');
    expect(progress.getAttribute('aria-valuemax')).toBe('100');
    expect(progress.hasAttribute('aria-valuenow')).toBe(false);

    const animatedContainer = progress.querySelector('.motion-reduce\\:hidden');
    expect(animatedContainer).not.toBeNull();
    const svg = animatedContainer?.querySelector('svg');
    expect(svg).not.toBeNull();
    expect(svg?.getAttribute('width')).toBe('320');
    expect(svg?.getAttribute('height')).toBe('14');
    expect(svg?.getAttribute('viewBox')).toBe('0 0 320 14');
    expect(svg?.hasAttribute('preserveAspectRatio')).toBe(false);

    const masks = Array.from(svg?.querySelectorAll('mask') ?? []);
    expect(masks).toHaveLength(2);
    for (const mask of masks) {
      expect(mask.getAttribute('maskUnits')).toBe('userSpaceOnUse');
      expect(mask.getAttribute('maskContentUnits')).toBe('userSpaceOnUse');
      const id = mask.getAttribute('id') ?? '';
      expect(id.length).toBeGreaterThan(0);
      expect(id).not.toContain(':');
    }

    const trackMask = masks.find((mask) =>
      (mask.getAttribute('id') ?? '').endsWith('-track-mask'),
    );
    const waveMask = masks.find((mask) =>
      (mask.getAttribute('id') ?? '').endsWith('-wave-mask'),
    );
    expect(trackMask).toBeDefined();
    expect(waveMask).toBeDefined();

    const cutoutRects = Array.from(
      trackMask?.querySelectorAll('rect[fill="#000000"]') ?? [],
    );
    expect(cutoutRects).toHaveLength(2);
    for (const rect of cutoutRects) {
      expect(rect.getAttribute('vector-effect')).toBe('non-scaling-stroke');
      expect(rect.getAttribute('stroke-width')).toBe('8');
      expect(rect.getAttribute('stroke')).toBe('#000000');
    }

    const revealRects = Array.from(
      waveMask?.querySelectorAll('rect[fill="#ffffff"]') ?? [],
    );
    expect(revealRects).toHaveLength(2);

    const inactiveTrack = svg?.querySelector(
      'rect[fill="var(--color-outline)"]',
    );
    expect(inactiveTrack).not.toBeNull();
    expect(inactiveTrack?.getAttribute('height')).toBe('4');
    expect(inactiveTrack?.getAttribute('rx')).toBe('2');
    expect(inactiveTrack?.getAttribute('mask')).toBe(
      `url(#${trackMask?.getAttribute('id') ?? ''})`,
    );

    const wavyPath = svg?.querySelector('path.m3-wave-phase-indet');
    expect(wavyPath).not.toBeNull();
    expect(wavyPath?.getAttribute('stroke')).toBe('var(--color-tertiary)');
    expect(wavyPath?.getAttribute('stroke-width')).toBe('4');
    expect(wavyPath?.getAttribute('stroke-linecap')).toBe('round');

    // Sibling CSS reduced-motion static fallback exists.
    const staticFallback = progress.querySelector('.hidden.motion-reduce\\:block');
    expect(staticFallback).not.toBeNull();
    expect(staticFallback?.querySelector('.m3-wave-phase-indet')).toBeNull();
  });

  it('renders determinate mode with clipped sine wave, 4px track gap, and trailing stop dot omitted at 100%', () => {
    const { rerender } = render(
      <M3ExpressiveProgress
        value={0.42}
        tone="primary"
        label="Building table 42%"
        data-testid="m3-det"
      />,
    );

    const progress = screen.getByRole('progressbar', {
      name: 'Building table 42%',
    });
    expect(progress.getAttribute('aria-valuenow')).toBe('42');

    const animatedContainer = progress.querySelector('.motion-reduce\\:hidden');
    const svg = animatedContainer?.querySelector('svg');
    expect(svg?.getAttribute('viewBox')).toBe('0 0 320 14');

    const clipPath = svg?.querySelector('clipPath');
    expect(clipPath).not.toBeNull();
    const clipId = clipPath?.getAttribute('id') ?? '';
    expect(clipId).not.toContain(':');
    const clipRect = clipPath?.querySelector('rect');
    const expectedActiveEnd = 0.42 * 320;
    expect(Number(clipRect?.getAttribute('width'))).toBeCloseTo(
      expectedActiveEnd,
      4,
    );

    const wavyPath = svg?.querySelector('path.m3-wave-phase-det');
    expect(wavyPath).not.toBeNull();
    expect(wavyPath?.getAttribute('stroke')).toBe('var(--color-primary)');

    const trackLine = svg?.querySelector('line[stroke="var(--color-outline)"]');
    expect(trackLine).not.toBeNull();
    // 2px cap + 4px M3E gap = 6px offset from activeEnd
    expect(Number(trackLine?.getAttribute('x1'))).toBeCloseTo(
      expectedActiveEnd + 6,
      4,
    );

    const stopDot = svg?.querySelector('circle');
    expect(stopDot).not.toBeNull();
    expect(stopDot?.getAttribute('cx')).toBe('318');
    expect(stopDot?.getAttribute('r')).toBe('2');
    expect(stopDot?.getAttribute('fill')).toBe('var(--color-primary)');

    // At 100%, stop dot and remaining track are omitted, and path flattens to L.
    rerender(
      <M3ExpressiveProgress
        value={1}
        tone="primary"
        label="Building table 100%"
        data-testid="m3-det"
      />,
    );
    expect(
      screen.getByRole('progressbar').getAttribute('aria-valuenow'),
    ).toBe('100');
    const doneSvg = screen
      .getByRole('progressbar')
      .querySelector('.motion-reduce\\:hidden svg');
    expect(doneSvg?.querySelector('circle')).toBeNull();
    expect(
      doneSvg?.querySelector('line[stroke="var(--color-outline)"]'),
    ).toBeNull();
    const donePathD = doneSvg?.querySelector('path.m3-wave-phase-det')?.getAttribute('d') ?? '';
    expect(donePathD).toContain(' L ');
    expect(donePathD).not.toContain(' C ');
  });

  it('smoothly damps wave amplitude linearly in [0, 0.03) and (0.97, 1] and starts value=0 track at x1=2', () => {
    const getMaxYDeviation = (d: string): number => {
      const yMatches = Array.from(d.matchAll(/C\s+[-\d.]+\s+([-\d.]+),\s+[-\d.]+\s+([-\d.]+),/g));
      let maxDev = 0;
      for (const match of yMatches) {
        const y1 = Number(match[1]);
        const y2 = Number(match[2]);
        maxDev = Math.max(maxDev, Math.abs(y1 - 7), Math.abs(y2 - 7));
      }
      return maxDev;
    };

    const { rerender } = render(
      <M3ExpressiveProgress
        value={0.5}
        tone="primary"
        label="Progress 50%"
        data-testid="m3-damp"
      />,
    );

    const getDetPathD = (): string =>
      screen
        .getByTestId('m3-damp')
        .querySelector('.motion-reduce\\:hidden path.m3-wave-phase-det')
        ?.getAttribute('d') ?? '';

    const fullPathD = getDetPathD();
    expect(fullPathD).toContain(' C ');
    const fullDeviation = getMaxYDeviation(fullPathD);
    expect(fullDeviation).toBeCloseTo(4, 2);

    // Lower mid-band (0.015 -> 50% amplitude).
    rerender(
      <M3ExpressiveProgress
        value={0.015}
        tone="primary"
        label="Progress 1.5%"
        data-testid="m3-damp"
      />,
    );
    const lowPathD = getDetPathD();
    expect(lowPathD).toContain(' C ');
    const lowDeviation = getMaxYDeviation(lowPathD);
    expect(lowDeviation).toBeGreaterThan(0);
    expect(lowDeviation).toBeLessThan(fullDeviation);
    expect(lowDeviation).toBeCloseTo(fullDeviation * 0.5, 2);

    // Upper mid-band (0.985 -> 50% amplitude).
    rerender(
      <M3ExpressiveProgress
        value={0.985}
        tone="primary"
        label="Progress 98.5%"
        data-testid="m3-damp"
      />,
    );
    const highPathD = getDetPathD();
    expect(highPathD).toContain(' C ');
    const highDeviation = getMaxYDeviation(highPathD);
    expect(highDeviation).toBeGreaterThan(0);
    expect(highDeviation).toBeLessThan(fullDeviation);
    expect(highDeviation).toBeCloseTo(fullDeviation * 0.5, 2);

    // At value=0, no active wave is emitted and both animated and static tracks start at x1=2.
    rerender(
      <M3ExpressiveProgress
        value={0}
        tone="primary"
        label="Progress 0%"
        data-testid="m3-damp"
      />,
    );
    const zeroRoot = screen.getByTestId('m3-damp');
    const zeroAnimatedSvg = zeroRoot.querySelector('.motion-reduce\\:hidden svg');
    expect(zeroAnimatedSvg?.querySelector('path.m3-wave-phase-det')).toBeNull();
    expect(
      zeroAnimatedSvg
        ?.querySelector('line[stroke="var(--color-outline)"]')
        ?.getAttribute('x1'),
    ).toBe('2');
    expect(zeroAnimatedSvg?.querySelector('circle')?.getAttribute('cx')).toBe('318');

    const zeroStaticSvg = zeroRoot.querySelector('.hidden.motion-reduce\\:block svg');
    expect(zeroStaticSvg?.querySelector('line[stroke="var(--color-primary)"]')).toBeNull();
    expect(
      zeroStaticSvg
        ?.querySelector('line[stroke="var(--color-outline)"]')
        ?.getAttribute('x1'),
    ).toBe('2');
  });

  it('updates SVG viewBox width from 320 to 440 via ResizeObserver and disconnects on unmount', () => {
    Object.defineProperty(globalThis, 'ResizeObserver', {
      configurable: true,
      writable: true,
      value: MockResizeObserver,
    });

    const { unmount } = render(
      <M3ExpressiveProgress
        label="Optimal search"
        value={0.5}
        data-testid="m3-resize"
      />,
    );

    const getAnimatedSvg = (): SVGSVGElement | null =>
      screen
        .getByTestId('m3-resize')
        .querySelector('.motion-reduce\\:hidden svg');

    expect(getAnimatedSvg()?.getAttribute('viewBox')).toBe('0 0 320 14');

    act(() => {
      MockResizeObserver.triggerWidth(440);
    });

    expect(getAnimatedSvg()?.getAttribute('width')).toBe('440');
    expect(getAnimatedSvg()?.getAttribute('viewBox')).toBe('0 0 440 14');

    unmount();
    expect(MockResizeObserver.disconnectCount).toBe(1);
  });

  it('renders a flat static bar with zero animated classes when reducedMotion is true', () => {
    const { rerender } = render(
      <M3ExpressiveProgress
        label="Loading"
        reducedMotion
        data-testid="m3-rm"
      />,
    );

    const indet = screen.getByTestId('m3-rm');
    expect(indet.querySelector('.m3-wave-phase-indet')).toBeNull();
    expect(indet.querySelector('.m3-wave-phase-det')).toBeNull();
    expect(indet.querySelector('.m3-indet-seg1')).toBeNull();
    expect(indet.querySelector('.m3-indet-seg2')).toBeNull();
    expect(indet.querySelector('.motion-reduce\\:hidden')).toBeNull();
    expect(indet.querySelector('rect[fill="var(--color-outline)"]')).not.toBeNull();
    expect(indet.querySelector('rect[fill="var(--color-tertiary)"]')).not.toBeNull();

    rerender(
      <M3ExpressiveProgress
        label="Building 60%"
        value={0.6}
        tone="primary"
        reducedMotion
        data-testid="m3-rm"
      />,
    );

    const det = screen.getByTestId('m3-rm');
    expect(det.getAttribute('aria-valuenow')).toBe('60');
    expect(det.querySelector('.m3-wave-phase-det')).toBeNull();
    expect(det.querySelector('line[stroke="var(--color-primary)"]')).not.toBeNull();
    expect(det.querySelector('line[stroke="var(--color-outline)"]')).not.toBeNull();
    expect(det.querySelector('circle[r="2"]')).not.toBeNull();
  });
});

describe('M3ExpressiveLoader', () => {
  it('renders an 18x18 aria-hidden soft-burst SVG and disables rotation when reducedMotion is true', () => {
    const { container, rerender } = render(<M3ExpressiveLoader tone="tertiary" />);
    const svg = container.querySelector('svg');
    expect(svg).not.toBeNull();
    expect(svg?.getAttribute('width')).toBe('18');
    expect(svg?.getAttribute('height')).toBe('18');
    expect(svg?.getAttribute('viewBox')).toBe('0 0 18 18');
    expect(svg?.getAttribute('aria-hidden')).toBe('true');
    expect(svg?.classList.contains('m3-morph-spin')).toBe(true);

    const path = svg?.querySelector('path');
    expect(path?.getAttribute('fill')).toBe('var(--color-tertiary-container)');
    expect(path?.getAttribute('stroke')).toBe('var(--color-tertiary)');

    rerender(<M3ExpressiveLoader tone="primary" reducedMotion />);
    const staticSvg = container.querySelector('svg');
    expect(staticSvg?.classList.contains('m3-morph-spin')).toBe(false);
    const staticPath = staticSvg?.querySelector('path');
    expect(staticPath?.getAttribute('fill')).toBe('var(--color-primary-container)');
    expect(staticPath?.getAttribute('stroke')).toBe('var(--color-primary)');
  });
});

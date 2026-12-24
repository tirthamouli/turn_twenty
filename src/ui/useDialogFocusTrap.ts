import { useEffect } from 'react';
import type { RefObject } from 'react';

export interface UseDialogFocusTrapOptions {
  readonly containerRef: RefObject<HTMLElement | null>;
  readonly initialFocusRef?: RefObject<HTMLElement | null> | undefined;
  readonly active?: boolean | undefined;
}

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  const candidates = container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR);
  return Array.from(candidates).filter(
    (el) => !el.hasAttribute('hidden') && el.getAttribute('aria-hidden') !== 'true',
  );
}

export function useDialogFocusTrap({
  containerRef,
  initialFocusRef,
  active = true,
}: UseDialogFocusTrapOptions): void {
  useEffect(() => {
    if (!active || typeof document === 'undefined') {
      return;
    }

    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const initialTarget = initialFocusRef?.current ?? containerRef.current;
    initialTarget?.focus();

    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Tab') {
        return;
      }

      const container = containerRef.current;
      if (container === null) {
        return;
      }

      const focusables = getFocusableElements(container);
      const first = focusables[0];
      const last = focusables[focusables.length - 1];

      if (first === undefined || last === undefined) {
        event.preventDefault();
        container.focus();
        return;
      }

      const activeEl = document.activeElement;
      const insideContainer = activeEl instanceof Node && container.contains(activeEl);

      if (event.shiftKey) {
        if (!insideContainer || activeEl === first || activeEl === container) {
          event.preventDefault();
          last.focus();
        }
      } else if (!insideContainer || activeEl === last || activeEl === container) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return (): void => {
      document.removeEventListener('keydown', handleKeyDown);
      if (previouslyFocused !== null && previouslyFocused.isConnected) {
        previouslyFocused.focus();
      }
    };
  }, [active, containerRef, initialFocusRef]);
}

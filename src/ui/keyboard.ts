import type { Face, Move } from '../core';

export const PLAIN_KEY_TO_FACE: Readonly<Record<string, Face>> = {
  w: 'U',
  s: 'D',
  a: 'L',
  d: 'R',
  e: 'F',
  q: 'B',
};

export const DEV_KEY_TO_FACE: Readonly<Record<string, Face>> = {
  u: 'U',
  d: 'D',
  l: 'L',
  r: 'R',
  f: 'F',
  b: 'B',
};

export const FACE_TO_PLAIN_KEY: Readonly<Record<Face, string>> = {
  U: 'W',
  D: 'S',
  L: 'A',
  R: 'D',
  F: 'E',
  B: 'Q',
};

export const FACE_TO_DEV_KEY: Readonly<Record<Face, string>> = {
  U: 'U',
  D: 'D',
  L: 'L',
  R: 'R',
  F: 'F',
  B: 'B',
};

export type KeyboardAction =
  | {
      readonly type: 'turn';
      readonly face: Face;
      readonly move: Move;
      readonly reversed: boolean;
    }
  | { readonly type: 'toggle-playback' }
  | { readonly type: 'step-backward' }
  | { readonly type: 'step-forward' }
  | { readonly type: 'escape' };

export interface KeyboardContext {
  readonly devMode: boolean;
  readonly modalOpen: boolean;
  readonly tourOpen: boolean;
}

export interface KeyboardEventLike {
  readonly key: string;
  readonly code?: string;
  readonly shiftKey?: boolean;
  readonly ctrlKey?: boolean;
  readonly metaKey?: boolean;
  readonly altKey?: boolean;
  readonly repeat?: boolean;
  readonly defaultPrevented?: boolean;
  readonly target?: EventTarget | null;
}

export type KeyboardTargetLike = Pick<Window, 'addEventListener' | 'removeEventListener'>;

export type KeyboardActionHandler = (action: KeyboardAction, event: KeyboardEvent) => void;

const EDITABLE_TAG_NAMES: ReadonlySet<string> = new Set(['INPUT', 'TEXTAREA', 'SELECT']);
const SPACE_INTERACTIVE_TAG_NAMES: ReadonlySet<string> = new Set(['BUTTON', 'A']);
const SPACE_INTERACTIVE_ROLES: ReadonlySet<string> = new Set([
  'switch',
  'menuitem',
  'slider',
  'button',
]);

function resolveStartElement(target: EventTarget | null | undefined): Element | null {
  if (target === null || target === undefined) {
    return null;
  }
  if (typeof Element !== 'undefined' && target instanceof Element) {
    return target;
  }
  if (typeof Node !== 'undefined' && target instanceof Node) {
    return target.parentElement;
  }
  return null;
}

export function isEditableTarget(target: EventTarget | null | undefined): boolean {
  let current = resolveStartElement(target);
  while (current !== null) {
    if (EDITABLE_TAG_NAMES.has(current.tagName.toUpperCase())) {
      return true;
    }
    const contentEditableAttr = current.getAttribute('contenteditable');
    if (contentEditableAttr !== null) {
      const normalized = contentEditableAttr.trim().toLowerCase();
      if (normalized === 'false') {
        return false;
      }
      if (normalized === '' || normalized === 'true' || normalized === 'plaintext-only') {
        return true;
      }
    }
    if (typeof HTMLElement !== 'undefined' && current instanceof HTMLElement && current.isContentEditable) {
      return true;
    }
    current = current.parentElement;
  }
  return false;
}

export function isSpaceInteractiveTarget(target: EventTarget | null | undefined): boolean {
  let current = resolveStartElement(target);
  while (current !== null) {
    if (SPACE_INTERACTIVE_TAG_NAMES.has(current.tagName.toUpperCase())) {
      return true;
    }
    const role = current.getAttribute('role')?.trim().toLowerCase();
    if (role !== undefined && SPACE_INTERACTIVE_ROLES.has(role)) {
      return true;
    }
    current = current.parentElement;
  }
  return false;
}

export function resolveKeyboardAction(
  event: KeyboardEventLike,
  context: KeyboardContext,
): KeyboardAction | null {
  if (
    event.defaultPrevented === true ||
    event.ctrlKey === true ||
    event.metaKey === true ||
    event.altKey === true ||
    event.repeat === true
  ) {
    return null;
  }

  if (event.key === 'Escape') {
    return { type: 'escape' };
  }

  if (context.modalOpen || context.tourOpen || isEditableTarget(event.target)) {
    return null;
  }

  if (event.key === ' ' || event.code === 'Space') {
    if (isSpaceInteractiveTarget(event.target)) {
      return null;
    }
    return { type: 'toggle-playback' };
  }

  if (event.key === 'ArrowLeft') {
    return { type: 'step-backward' };
  }

  if (event.key === 'ArrowRight') {
    return { type: 'step-forward' };
  }

  const lowerKey = event.key.toLowerCase();
  const keyMap = context.devMode ? DEV_KEY_TO_FACE : PLAIN_KEY_TO_FACE;
  if (!Object.prototype.hasOwnProperty.call(keyMap, lowerKey)) {
    return null;
  }
  const face = keyMap[lowerKey];
  if (face === undefined) {
    return null;
  }

  const reversed = event.shiftKey === true;
  const move: Move = reversed ? `${face}'` : face;
  return {
    type: 'turn',
    face,
    move,
    reversed,
  };
}

export function attachKeyboardShortcuts(
  target: KeyboardTargetLike,
  getContext: () => KeyboardContext,
  onAction: KeyboardActionHandler,
): () => void {
  const handleKeyDown = (event: KeyboardEvent): void => {
    const action = resolveKeyboardAction(event, getContext());
    if (action === null) {
      return;
    }
    event.preventDefault();
    onAction(action, event);
  };

  target.addEventListener('keydown', handleKeyDown);
  return (): void => {
    target.removeEventListener('keydown', handleKeyDown);
  };
}

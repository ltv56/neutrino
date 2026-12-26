import type { PeekSize } from './peek';

const SIZE_KEY = 'neutrino.peekSize';
const LINK_KEY = 'neutrino.peekLinks';

/** What shows the preview of a [[link]]: the pointer alone, or with Ctrl held. */
export type LinkPeekTrigger = 'hover' | 'ctrl';

export function linkPeekTrigger(): LinkPeekTrigger {
  try {
    return window.localStorage.getItem(LINK_KEY) === 'ctrl' ? 'ctrl' : 'hover';
  } catch {
    return 'hover';
  }
}

export function setLinkPeekTrigger(trigger: LinkPeekTrigger): void {
  try {
    window.localStorage.setItem(LINK_KEY, trigger);
  } catch {
    // storage is only a convenience
  }
}

export function chosenPeekSize(): PeekSize {
  try {
    const saved = window.localStorage.getItem(SIZE_KEY);
    return saved === 'small' || saved === 'large' ? saved : 'medium';
  } catch {
    return 'medium';
  }
}

export function setChosenPeekSize(size: PeekSize): void {
  try {
    window.localStorage.setItem(SIZE_KEY, size);
  } catch {
    // storage is only a convenience
  }
}

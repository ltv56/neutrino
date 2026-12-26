import type { PeekSize } from './peek';

const SIZE_KEY = 'neutrino.peekSize';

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

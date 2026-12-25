const AT_KEY = 'neutrino.citedPapersAt';
const UNDERLINE_KEY = 'neutrino.underlineCitedPapers';
const CHANGED = 'citation-preferences-changed';

export interface CitationPreferences {
  /** A card at the citation on hover, or one beside the page on a click that stays there. */
  showAt: 'citation' | 'side';
  /** Underline the citations of papers in the library. */
  isUnderlined: boolean;
}

let last: CitationPreferences = { showAt: 'citation', isUnderlined: true };

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** The same object until a choice changes, as `useSyncExternalStore` needs. */
export function citationPreferences(): CitationPreferences {
  const showAt = read(AT_KEY) === 'side' ? 'side' : 'citation';
  const isUnderlined = read(UNDERLINE_KEY) !== 'false';
  if (showAt !== last.showAt || isUnderlined !== last.isUnderlined) last = { showAt, isUnderlined };
  return last;
}

export function setCitationPreferences({ showAt, isUnderlined }: Partial<CitationPreferences>): void {
  try {
    if (showAt !== undefined) window.localStorage.setItem(AT_KEY, showAt);
    if (isUnderlined !== undefined) window.localStorage.setItem(UNDERLINE_KEY, String(isUnderlined));
  } catch {
    // storage is only a convenience
  }
  window.dispatchEvent(new Event(CHANGED));
}

export function watchCitationPreferences(onChange: () => void): () => void {
  window.addEventListener(CHANGED, onChange);
  return () => window.removeEventListener(CHANGED, onChange);
}

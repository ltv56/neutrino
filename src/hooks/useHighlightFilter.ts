import { useCallback, useEffect, useMemo, useState } from 'react';
import { documentService } from '@/services';
import { filterHighlights, onlyColor, toggleColor, toggleSession, type FilteredHighlights, type HighlightFilter, type OtherSessions } from '@/lib/highlightFilter';
import type { Highlight } from '@/types';
import { useSessionsContext } from './sessions/useSessionsContext';

const OTHERS_KEY = 'neutrino.otherSessionHighlights';

function savedOthers(): OtherSessions {
  try {
    const saved = window.localStorage.getItem(OTHERS_KEY);
    return saved === 'faded' || saved === 'show' ? saved : 'hide';
  } catch {
    return 'hide';
  }
}

/** Undefined until known. */
function useIsInSession(documentId: string, sessionId: string | undefined): boolean | undefined {
  const [found, setFound] = useState<{ key: string; isIn: boolean } | null>(null);
  const key = `${sessionId} ${documentId}`;
  useEffect(() => {
    if (!sessionId) return;
    let isStale = false;
    const load = (): void => {
      documentService
        .getBySession(sessionId)
        .then((docs) => !isStale && setFound({ key, isIn: docs.some((d) => d.id === documentId) }))
        .catch((err) => console.error('Failed to load session documents:', err));
    };
    load();
    window.addEventListener('session:documents-changed', load);
    return () => {
      isStale = true;
      window.removeEventListener('session:documents-changed', load);
    };
  }, [documentId, sessionId, key]);
  return found?.key === key ? found.isIn : undefined;
}

type Choices = Omit<HighlightFilter, 'others'> & { key: string; others: OtherSessions | null };
const fresh = (key: string): Choices => ({ key, others: null, hiddenSessions: new Set(), hiddenColors: new Set(), keep: new Set() });

export interface HighlightFilterControls extends FilteredHighlights {
  filter: HighlightFilter;
  setOthers: (others: OtherSessions) => void;
  toggleSession: (id: string) => void;
  toggleColor: (color: string) => void;
  /** Of the colors listed. */
  onlyColor: (color: string, colors: string[]) => void;
  showAll: () => void;
  /** Shows one highlight until the filter is changed. */
  reveal: (id: string) => void;
}

/** Which highlights of the page are on screen. The one being edited always is. */
export function useHighlightFilter(
  highlights: Highlight[],
  documentId: string,
  editingId: string | null
): HighlightFilterControls {
  const { sessions: allSessions, currentSession } = useSessionsContext();
  const sessionId = currentSession?.id;
  const isInSession = useIsInSession(documentId, sessionId);
  const key = `${sessionId} ${documentId}`;
  const [stored, setStored] = useState(() => fresh(key));
  // another paper or session starts over
  const choices = useMemo(() => (stored.key === key ? stored : fresh(key)), [stored, key]);
  const update = useCallback(
    (change: (now: Choices) => Partial<Choices>) =>
      setStored((prev) => {
        const now = prev.key === key ? prev : fresh(key);
        return { ...now, keep: new Set<string>(), ...change(now) };
      }),
    [key]
  );

  const filter = useMemo<HighlightFilter>(
    // a paper outside the session is read from the Library, where every highlight shows
    () => ({ ...choices, others: choices.others ?? (isInSession === false ? 'show' : savedOthers()) }),
    [choices, isInSession]
  );
  const filtered = useMemo(() => {
    const keep = editingId ? new Set(filter.keep).add(editingId) : filter.keep;
    return filterHighlights(highlights, { ...filter, keep }, sessionId);
  }, [highlights, filter, sessionId, editingId]);

  const setOthers = useCallback(
    (others: OtherSessions) => {
      if (isInSession !== false) {
        try {
          window.localStorage.setItem(OTHERS_KEY, others);
        } catch {
          // storage is only a convenience
        }
      }
      update(() => ({ others }));
    },
    [isInSession, update]
  );
  const reveal = useCallback((id: string) => update((now) => ({ keep: new Set(now.keep).add(id) })), [update]);

  return {
    ...filtered,
    filter,
    setOthers,
    toggleSession: (id) => update(() => toggleSession(filter, id, allSessions.map((s) => s.id))),
    toggleColor: (color) => update(() => toggleColor(filter, color)),
    onlyColor: (color, colors) => update(() => onlyColor(filter, color, colors)),
    showAll: () => {
      if (filter.others === 'hide') setOthers('show');
      update(() => ({ hiddenSessions: new Set(), hiddenColors: new Set() }));
    },
    reveal,
  };
}

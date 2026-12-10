import { useState, useEffect } from 'react';
import { parseSearchQuery } from '@/utils/searchParser';
import { documentPageService, documentService, noteService, sessionService } from '@/services';
import type { DocumentSearchResult } from '@/services/documents';
import type { PageHit } from '@/services/documentPages';
import type { NoteSearchResult } from '@/services/notes';
import type { ResearchSession } from '@/types';

export const useSearch = (query: string, currentSessionId?: string | null) => {
  const [isSearching, setIsSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<{
    documents: DocumentSearchResult[];
    pages: PageHit[];
    notes: NoteSearchResult[];
    sessions: ResearchSession[];
  }>({ documents: [], pages: [], notes: [], sessions: [] });

  useEffect(() => {
    const trimmedQuery = query.trim();
    if (trimmedQuery.length < 1) {
      setIsSearching(false);
      setSearchResults({ documents: [], pages: [], notes: [], sessions: [] });
      return;
    }

    let cancelled = false;
    setIsSearching(true);
    const performSearch = async () => {
      try {
        const parsed = parseSearchQuery(query);
        const shouldSearchDocs = parsed.mode !== 'command' && (!parsed.typeFilter || parsed.typeFilter === 'doc');
        const shouldSearchPages =
          shouldSearchDocs &&
          parsed.searchText.trim().length > 0 &&
          !parsed.filters.path &&
          !parsed.filters.in;
        const shouldSearchNotes = parsed.mode !== 'command' && (!parsed.typeFilter || parsed.typeFilter === 'note');
        const shouldSearchSessions = parsed.mode !== 'command' && (!parsed.typeFilter || parsed.typeFilter === 'session');

        const [documents, pages, notes, allSessions] = await Promise.all([
          shouldSearchDocs ? documentService.searchWithContext(
            parsed.searchText,
            undefined, undefined, // removed file filter
            parsed.filters.path?.value, parsed.filters.path?.negate,
            parsed.filters.type?.value, parsed.filters.type?.negate,
            parsed.filters.in?.value, parsed.filters.in?.negate,
            currentSessionId || undefined
          ) : [],
          shouldSearchPages ? documentPageService.search(parsed.searchText, 12) : [],
          shouldSearchNotes ? noteService.search(
            parsed.searchText,
            parsed.filters.type?.value, parsed.filters.type?.negate,
            parsed.filters.in?.value, parsed.filters.in?.negate,
            currentSessionId || undefined
          ) : [],
          shouldSearchSessions ? sessionService.getAll() : []
        ]);

        if (cancelled) return;

        // Client-side session filtering by title
        // If @session with no search text, show all sessions
        const sessions = shouldSearchSessions
          ? (parsed.searchText
              ? allSessions.filter(s => s.title.toLowerCase().includes(parsed.searchText.toLowerCase()))
              : allSessions)
          : [];

        setSearchResults({ documents, pages, notes, sessions });
      } catch (error) {
        if (cancelled) return;
        console.error('[CommandPalette] Search failed:', error);
        setSearchResults({ documents: [], pages: [], notes: [], sessions: [] });
      } finally {
        if (!cancelled) setIsSearching(false);
      }
    };

    const timeoutId = setTimeout(performSearch, 300);
    return () => {
      cancelled = true;
      clearTimeout(timeoutId);
    };
  }, [query, currentSessionId]);

  return { isSearching, searchResults };
};

import { parseSearchQuery } from '@/utils/searchParser';
import { documentPageService, type PageHit } from './documentPages';
import { documentService, type DocumentSearchResult } from './documents';
import { noteService, type NoteSearchResult } from './notes';
import { sessionService } from './sessions';
import type { ResearchSession } from '@/types';

export interface PaletteResults {
  documents: DocumentSearchResult[];
  pages: PageHit[];
  notes: NoteSearchResult[];
  sessions: ResearchSession[];
}

export const EMPTY_RESULTS: PaletteResults = { documents: [], pages: [], notes: [], sessions: [] };

const PAGE_LIMIT = 12;

/** Runs a palette query. A group that fails comes back empty and leaves the others alone. */
export async function searchPalette(query: string, currentSessionId?: string): Promise<PaletteResults> {
  const { mode, typeFilter, searchText, filters } = parseSearchQuery(query);
  if (mode === 'command') return EMPTY_RESULTS;

  const wants = (type: 'doc' | 'note' | 'session'): boolean => !typeFilter || typeFilter === type;
  const group = async <T>(name: string, wanted: boolean, search: () => Promise<T[]>): Promise<T[]> => {
    if (!wanted) return [];
    try {
      return await search();
    } catch (error) {
      console.error(`[CommandPalette] ${name} search failed:`, error);
      return [];
    }
  };

  const [documents, pages, notes, allSessions] = await Promise.all([
    group('Document', wants('doc'), () =>
      documentService.searchWithContext(
        searchText,
        undefined, undefined, // removed file filter
        filters.path?.value, filters.path?.negate,
        filters.type?.value, filters.type?.negate,
        filters.in?.value, filters.in?.negate,
        currentSessionId
      )
    ),
    group('Page', wants('doc') && searchText.length > 0, () =>
      documentPageService.search(searchText, PAGE_LIMIT, {
        pathFilter: filters.path?.value, pathNegate: filters.path?.negate,
        typeFilter: filters.type?.value, typeNegate: filters.type?.negate,
        inFilter: filters.in?.value, inNegate: filters.in?.negate,
        currentSessionId,
      })
    ),
    group('Note', wants('note'), () =>
      noteService.search(
        searchText,
        filters.type?.value, filters.type?.negate,
        filters.in?.value, filters.in?.negate,
        currentSessionId
      )
    ),
    group('Session', wants('session'), () => sessionService.getAll()),
  ]);

  // An empty text keeps every session, so @session alone lists them all
  const text = searchText.toLowerCase();
  const sessions = allSessions.filter((s) => s.title.toLowerCase().includes(text));

  return { documents, pages, notes, sessions };
}

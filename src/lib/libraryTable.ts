import type { Document } from '@/types';
import { matchesFilter } from './sidebarFilter';

export type LibrarySortField = 'title' | 'updated' | 'progress' | 'session';
export type LibrarySortDir = 'asc' | 'desc';

export interface LibraryTableQuery {
  query: string;
  sortBy: LibrarySortField;
  sortDir: LibrarySortDir;
  sessionDocIds?: Set<string>;
}

export function filterAndSortLibrary(docs: Document[], options: LibraryTableQuery): Document[] {
  const { query, sortBy, sortDir, sessionDocIds } = options;
  const dir = sortDir === 'asc' ? 1 : -1;

  return docs
    .filter((doc) => matchesFilter(doc.title, query))
    .sort((a, b) => {
      let cmp = 0;
      if (sortBy === 'title') {
        cmp = a.title.localeCompare(b.title);
      } else if (sortBy === 'updated') {
        cmp = new Date(a.updated_at).getTime() - new Date(b.updated_at).getTime();
      } else if (sortBy === 'progress') {
        cmp = (a.reading_progress ?? 0) - (b.reading_progress ?? 0);
      } else if (sortBy === 'session') {
        const aIn = sessionDocIds?.has(a.id) ? 1 : 0;
        const bIn = sessionDocIds?.has(b.id) ? 1 : 0;
        cmp = aIn - bIn || a.title.localeCompare(b.title);
      }
      return cmp * dir;
    });
}

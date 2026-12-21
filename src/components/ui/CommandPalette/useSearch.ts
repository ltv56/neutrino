import { useState, useEffect } from 'react';
import { EMPTY_RESULTS, searchPalette, type PaletteResults } from '@/services/paletteSearch';

export const useSearch = (query: string, currentSessionId?: string | null) => {
  const [isSearching, setIsSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<PaletteResults>(EMPTY_RESULTS);

  useEffect(() => {
    const trimmedQuery = query.trim();
    if (trimmedQuery.length < 1) {
      setIsSearching(false);
      setSearchResults(EMPTY_RESULTS);
      return;
    }

    let cancelled = false;
    setIsSearching(true);
    const performSearch = async () => {
      const results = await searchPalette(query, currentSessionId ?? undefined);
      if (cancelled) return;
      setSearchResults(results);
      setIsSearching(false);
    };

    const timeoutId = setTimeout(performSearch, 300);
    return () => {
      cancelled = true;
      clearTimeout(timeoutId);
    };
  }, [query, currentSessionId]);

  return { isSearching, searchResults };
};

import { useSyncExternalStore } from 'react';
import { citationPreferences, watchCitationPreferences, type CitationPreferences } from '@/lib/citations/preferences';

export const useCitationPreferences = (): CitationPreferences =>
  useSyncExternalStore(watchCitationPreferences, citationPreferences);

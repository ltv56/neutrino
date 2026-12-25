import { useSyncExternalStore } from 'react';
import { highlightColors, watchHighlightColors, type HighlightColorPreferences } from '@/lib/highlightColors';

export const useHighlightColors = (): HighlightColorPreferences => useSyncExternalStore(watchHighlightColors, highlightColors);

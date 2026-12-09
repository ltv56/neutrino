import { useState, useCallback } from 'react';

// New key: the old default was "visible", so saved values don't mean the user chose it.
const STORAGE_KEY = 'neutrino-editor-toolbar';

export function useToolbarPreference(): { showToolbar: boolean; toggleToolbar: () => void } {
  const [showToolbar, setShowToolbar] = useState<boolean>(
    () => localStorage.getItem(STORAGE_KEY) === 'true'
  );

  const toggleToolbar = useCallback(() => {
    setShowToolbar((prev) => {
      localStorage.setItem(STORAGE_KEY, String(!prev));
      return !prev;
    });
  }, []);

  return { showToolbar, toggleToolbar };
}

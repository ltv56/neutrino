import { useCallback, useState } from 'react';
import { readPanel, type PanelState } from '@/lib/sidePanel';

const STORAGE_KEY = 'neutrino.pdfSidePanel';

export interface SidePanel extends PanelState {
  update: (change: Partial<PanelState>) => void;
}

const saved = (): string | null => {
  try {
    return window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
};

/** The panel of one PDF pane. The next PDF that opens starts with it as it was last left. */
export function useSidePanel(): SidePanel {
  const [state, setState] = useState(() => readPanel(saved()));
  const update = useCallback(
    (change: Partial<PanelState>) =>
      setState((prev) => {
        const next = { ...prev, ...change };
        try {
          window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
        } catch {
          // storage is only a convenience
        }
        return next;
      }),
    []
  );
  return { ...state, update };
}

import { useState, useCallback } from 'react';

const STORAGE_KEY = 'neutrino_sidebar_collapsed';

type SidebarGroup = 'papers' | 'notes';

interface UseSidebarGroupCollapsedReturn {
  collapsed: boolean;
  toggle: () => void;
  expand: () => void;
}

function readAll(): Record<SidebarGroup, boolean> {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Partial<Record<SidebarGroup, unknown>>;
    return { papers: parsed.papers === true, notes: parsed.notes === true };
  } catch {
    return { papers: false, notes: false };
  }
}

function write(group: SidebarGroup, collapsed: boolean): void {
  try {
    // Re-read so the other group's flag written by its own hook instance is kept.
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...readAll(), [group]: collapsed }));
  } catch {
    // Storage unavailable: the flag just does not persist.
  }
}

export const useSidebarGroupCollapsed = (group: SidebarGroup): UseSidebarGroupCollapsedReturn => {
  const [collapsed, setCollapsed] = useState<boolean>(() => readAll()[group]);

  const set = useCallback((next: boolean) => {
    setCollapsed(next);
    write(group, next);
  }, [group]);

  const toggle = useCallback(() => set(!collapsed), [set, collapsed]);
  const expand = useCallback(() => set(false), [set]);

  return { collapsed, toggle, expand };
};

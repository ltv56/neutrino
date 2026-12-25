import type { Tab } from '@/components/layout/TabBar';
import type { Pane } from './pdfViews';

interface PaneTabs {
  tabs: Tab[];
  activeId: string;
}

/** The pane that has the document on screen now. Pass no secondary when the split is closed. */
export function paneShowing(documentId: string, primary: PaneTabs, secondary: PaneTabs | undefined): Pane | undefined {
  const shows = (p: PaneTabs): boolean => p.tabs.some((t) => t.id === p.activeId && t.documentId === documentId);
  if (shows(primary)) return 'primary';
  return secondary && shows(secondary) ? 'secondary' : undefined;
}

/** The pane that has the document open, on screen or in a hidden tab. */
export function paneWith(documentId: string, primary: PaneTabs, secondary: PaneTabs | undefined, focused: Pane): Pane | undefined {
  const has = (p: PaneTabs | undefined): boolean => p?.tabs.some((t) => t.documentId === documentId) ?? false;
  const inPrimary = has(primary);
  const inSecondary = has(secondary);
  if (inPrimary && inSecondary) return paneShowing(documentId, primary, secondary) ?? focused;
  if (inPrimary) return 'primary';
  return inSecondary ? 'secondary' : undefined;
}

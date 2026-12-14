// Which PDF pages are on screen. Viewers write on page change and unmount; nothing polls.
export interface ShownPage {
  documentId: string;
  page: number;
}

type Listener = (visible: boolean) => void;

const viewers = new Map<string, ShownPage>();
const listeners = new Map<string, Set<Listener>>();
const keyOf = (documentId: string, page: number): string => `${documentId}:${page}`;

export function isPageVisible(documentId: string, page: number): boolean {
  for (const shown of viewers.values()) {
    if (shown.documentId === documentId && shown.page === page) return true;
  }
  return false;
}

export function setVisiblePage(viewerId: string, next: ShownPage | null): void {
  const prev = viewers.get(viewerId);
  const touched = [prev, next].filter((p): p is ShownPage => !!p);
  const before = touched.map((p) => isPageVisible(p.documentId, p.page));
  if (next) viewers.set(viewerId, next);
  else viewers.delete(viewerId);
  touched.forEach((p, i) => {
    const now = isPageVisible(p.documentId, p.page);
    if (now !== before[i]) listeners.get(keyOf(p.documentId, p.page))?.forEach((cb) => cb(now));
  });
}

export function subscribePage(documentId: string, page: number, cb: Listener): () => void {
  const key = keyOf(documentId, page);
  const set = listeners.get(key) ?? new Set<Listener>();
  listeners.set(key, set.add(cb));
  return () => {
    set.delete(cb);
    if (set.size === 0) listeners.delete(key);
  };
}

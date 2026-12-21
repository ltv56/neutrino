import { LRUCache } from 'lru-cache';

interface Destroyable {
  destroy(): Promise<unknown>;
}

/** Keeps the last used PDF documents and destroys the ones that drop out. */
export function createDocCache<T extends Destroyable>(max: number) {
  const destroy = (doc: T): void => void doc.destroy().catch(() => {});
  const docs = new LRUCache<string, T>({ max, dispose: destroy });
  return {
    get: (documentId: string): T | undefined => docs.get(documentId),
    /** Returns the document to use: two viewers can load one at once, and the first may already be on screen. */
    add(documentId: string, doc: T): T {
      const cached = docs.get(documentId);
      if (!cached) {
        docs.set(documentId, doc);
        return doc;
      }
      if (cached !== doc) destroy(doc);
      return cached;
    },
    clear: (): void => docs.clear(),
  };
}

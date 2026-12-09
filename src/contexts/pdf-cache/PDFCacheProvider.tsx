import React, { useEffect, useState, useCallback } from 'react';
import { LRUCache } from 'lru-cache';
import type * as pdfjsLib from 'pdfjs-dist';
import { PDFCacheContext, type CacheConfig } from './PDFCacheContext';

type PDFDocumentProxy = pdfjsLib.PDFDocumentProxy;
type PDFPageProxy = pdfjsLib.PDFPageProxy;

// Cache config: 5 documents, 20 pages
const CACHE_CONFIG: CacheConfig = { maxFiles: 5, maxMemoryMB: 50 };

export const PDFCacheProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [cache, setCache] = useState<LRUCache<string, PDFDocumentProxy> | null>(null);
  const [pageCache, setPageCache] = useState<LRUCache<string, PDFPageProxy> | null>(null);

  // Initialize LRU caches
  useEffect(() => {
    const initCache = () => {
      // Create LRU cache with file count limit only
      const lruCache = new LRUCache<string, PDFDocumentProxy>({
        max: CACHE_CONFIG.maxFiles,
        dispose: (pdf) => {
          void pdf.destroy().catch(() => {});
        },
      });

      setCache(lruCache);

      // Create page-level cache (max 20 pages across all documents)
      const pageLruCache = new LRUCache<string, PDFPageProxy>({
        max: 20, // Keep max 20 rendered pages in memory
        dispose: async (page) => {
          try {
            await page.cleanup();
          } catch (err) {
            // Ignore cleanup errors
          }
        },
      });

      setPageCache(pageLruCache);
    };

    initCache();
  }, []);

  const getDocument = useCallback((documentId: string): PDFDocumentProxy | undefined => {
    if (!cache) return undefined;
    return cache.get(documentId);
  }, [cache]);

  const setDocument = useCallback((documentId: string, pdf: PDFDocumentProxy) => {
    if (!cache) return;

    cache.set(documentId, pdf);
  }, [cache]);

  const getPage = useCallback((documentId: string, pageNum: number): PDFPageProxy | undefined => {
    if (!pageCache) return undefined;
    const key = `${documentId}-p${pageNum}`;
    return pageCache.get(key);
  }, [pageCache]);

  const setPage = useCallback((documentId: string, pageNum: number, page: PDFPageProxy) => {
    if (!pageCache) return;
    const key = `${documentId}-p${pageNum}`;

    // LRU evicts the oldest page when full
    pageCache.set(key, page);
  }, [pageCache]);

  const clearCache = useCallback(() => {
    if (!cache || !pageCache) return;
    cache.clear();
    pageCache.clear();
  }, [cache, pageCache]);

  if (!cache || !pageCache) {
    // Cache not initialized yet
    return null;
  }

  return (
    <PDFCacheContext.Provider value={{ getDocument, setDocument, getPage, setPage, clearCache, cacheConfig: CACHE_CONFIG }}>
      {children}
    </PDFCacheContext.Provider>
  );
};

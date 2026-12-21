import React, { useState } from 'react';
import type * as pdfjsLib from 'pdfjs-dist';
import { createDocCache } from '@/lib/pdfDocCache';
import { PDFCacheContext, type PDFCacheContextType } from './PDFCacheContext';

const MAX_DOCUMENTS = 5;

export const PDFCacheProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // no page cache: pdf.js keeps pages per document, and a second copy outlived the destroyed document
  const [value] = useState<PDFCacheContextType>(() => {
    const docs = createDocCache<pdfjsLib.PDFDocumentProxy>(MAX_DOCUMENTS);
    return { getDocument: docs.get, addDocument: docs.add };
  });

  return <PDFCacheContext.Provider value={value}>{children}</PDFCacheContext.Provider>;
};

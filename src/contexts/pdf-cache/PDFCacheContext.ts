import { createContext } from 'react';
import type * as pdfjsLib from 'pdfjs-dist';

type PDFDocumentProxy = pdfjsLib.PDFDocumentProxy;

export interface PDFCacheContextType {
  getDocument: (documentId: string) => PDFDocumentProxy | undefined;
  /** Returns the cached document when there already is one; use that instead. */
  addDocument: (documentId: string, pdf: PDFDocumentProxy) => PDFDocumentProxy;
}

export const PDFCacheContext = createContext<PDFCacheContextType | undefined>(undefined);

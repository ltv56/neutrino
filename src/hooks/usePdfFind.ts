import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  findInPage,
  firstMatch,
  foldPage,
  stepMatch,
  type FoldedPage,
  type MatchRef,
  type TextSpan,
} from '@/lib/pdfFind';
import type { PdfDocumentLike } from '@/lib/pdfTextExtraction';
import { log } from '@/lib/logger';

const TYPING_PAUSE_MS = 150;
const REPORT_EVERY_MS = 100;

interface UsePdfFindOptions {
  getPdf: () => PdfDocumentLike | null;
  currentPage: number;
  /** `leaving`: the reader was here on their own, not by a jump of the search, so Back should return to it. */
  goToPage: (page: number, leaving: boolean) => void;
}

export interface PdfFind {
  isOpen: boolean;
  /** Bumped by every open(), so a bar that is already open takes the focus back. */
  focusRequest: number;
  query: string;
  active: MatchRef | null;
  /** 1-based place of the active match in the document. */
  position: number;
  total: number;
  isScanning: boolean;
  hasText: boolean;
  spansOn: (page: number) => TextSpan[];
  /** Matches of each page, from page 1. */
  perPage: readonly number[];
  open: () => void;
  close: () => void;
  setQuery: (query: string) => void;
  step: (dir: 1 | -1) => void;
  /** To the first match of a page. */
  goTo: (page: number) => void;
}

const NO_SPANS: TextSpan[] = [];

export function usePdfFind({ getPdf, currentPage, goToPage }: UsePdfFindOptions): PdfFind {
  const [isOpen, setIsOpen] = useState(false);
  const [focusRequest, setFocusRequest] = useState(0);
  const [query, setQueryText] = useState('');
  const [active, setActive] = useState<MatchRef | null>(null);
  const [isScanning, setIsScanning] = useState(false);
  // one entry per page, undefined until the page has been read
  const [spans, setSpans] = useState<Array<TextSpan[] | undefined>>([]);

  const pagesRef = useRef<Array<FoldedPage | undefined>>([]);
  const spansRef = useRef<Array<TextSpan[] | undefined>>([]);
  const needleRef = useRef('');
  const scanRef = useRef(0);
  const typingRef = useRef<number | undefined>(undefined);
  const leftRef = useRef(false);
  // Typing more letters searches again from where the reader was, not from the page the last letters jumped to
  const originRef = useRef(1);
  const shownPageRef = useRef(0);
  const wantsFirstRef = useRef(false);
  const latest = useRef({ getPdf, currentPage, goToPage });
  useEffect(() => {
    latest.current = { getPdf, currentPage, goToPage };
  });

  const show = useCallback((match: MatchRef): void => {
    const page = latest.current.currentPage;
    const leaving = !leftRef.current || page !== shownPageRef.current;
    setActive(match);
    shownPageRef.current = match.page;
    if (match.page === page) return;
    latest.current.goToPage(match.page, leaving);
    leftRef.current = true;
  }, []);

  const report = useCallback((): void => {
    const found = [...spansRef.current];
    setSpans(found);
    if (!wantsFirstRef.current) return;
    const first = firstMatch(found.map((page) => page?.length), originRef.current);
    if (first === 'pending') return;
    wantsFirstRef.current = false;
    if (first) show(first);
  }, [show]);

  const search = useCallback((): void => {
    window.clearTimeout(typingRef.current);
    typingRef.current = undefined;
    const needle = needleRef.current;
    spansRef.current = pagesRef.current.map((page) => page && findInPage(page, needle));
    if (latest.current.currentPage !== shownPageRef.current) originRef.current = latest.current.currentPage;
    setActive(null);
    wantsFirstRef.current = needle.trim() !== '';
    report();
  }, [report]);

  const scan = useCallback(async (pdf: PdfDocumentLike): Promise<void> => {
    const run = ++scanRef.current;
    const total = pdf.numPages;
    const from = latest.current.currentPage;
    pagesRef.current = Array.from({ length: total }, () => undefined);
    spansRef.current = Array.from({ length: total }, () => undefined);
    setIsScanning(true);
    let reported = performance.now();
    for (let i = 0; i < total; i++) {
      const number = ((from - 1 + i) % total) + 1;
      let page: FoldedPage;
      try {
        page = foldPage((await (await pdf.getPage(number)).getTextContent()).items);
      } catch (error) {
        log.warn('[pdfFind] Could not read page', number, error);
        page = foldPage([]);
      }
      if (run !== scanRef.current) return;
      pagesRef.current[number - 1] = page;
      spansRef.current[number - 1] = findInPage(page, needleRef.current);
      if (performance.now() - reported >= REPORT_EVERY_MS) {
        report();
        // the worker can answer without a pause, which would hold back typing
        await new Promise((resolve) => setTimeout(resolve, 0));
        if (run !== scanRef.current) return;
        reported = performance.now();
      }
    }
    report();
    setIsScanning(false);
  }, [report]);

  const reset = useCallback((): void => {
    scanRef.current += 1;
    window.clearTimeout(typingRef.current);
    typingRef.current = undefined;
    pagesRef.current = [];
    spansRef.current = [];
    needleRef.current = '';
    wantsFirstRef.current = false;
    leftRef.current = false;
  }, []);
  useEffect(() => reset, [reset]);

  const open = useCallback((): void => {
    const pdf = latest.current.getPdf();
    if (!pdf) return;
    setFocusRequest((n) => n + 1);
    if (isOpen) return;
    originRef.current = latest.current.currentPage;
    shownPageRef.current = 0;
    setIsOpen(true);
    void scan(pdf);
  }, [isOpen, scan]);

  const close = useCallback((): void => {
    reset();
    setIsOpen(false);
    setIsScanning(false);
    setQueryText('');
    setActive(null);
    setSpans([]);
  }, [reset]);

  const setQuery = useCallback((next: string): void => {
    setQueryText(next);
    needleRef.current = next;
    // the pages still hold the old query's matches until search() runs
    wantsFirstRef.current = false;
    window.clearTimeout(typingRef.current);
    typingRef.current = window.setTimeout(search, TYPING_PAUSE_MS);
  }, [search]);

  const step = useCallback((dir: 1 | -1): void => {
    // Enter right after typing asks for the first match, not the second
    if (typingRef.current !== undefined) return search();
    const counts = spansRef.current.map((page) => page?.length);
    if (!counts.some((count) => count)) return;
    const page = latest.current.currentPage;
    // the reader may have turned the page since: go on from what is on screen
    const from = active?.page === page ? active : { page, index: dir === 1 ? -1 : 0 };
    const next = stepMatch(counts, from, dir);
    if (next === 'pending') return;
    wantsFirstRef.current = false;
    originRef.current = next.page;
    show(next);
  }, [active, search, show]);

  const goTo = useCallback((page: number): void => {
    wantsFirstRef.current = false;
    originRef.current = page;
    show({ page, index: 0 });
  }, [show]);

  const perPage = useMemo(() => spans.map((page) => page?.length ?? 0), [spans]);
  const spansOn = useCallback((page: number): TextSpan[] => spans[page - 1] ?? NO_SPANS, [spans]);

  const before = active ? spans.slice(0, active.page - 1).reduce((sum, page) => sum + (page?.length ?? 0), 0) : 0;
  return {
    isOpen,
    focusRequest,
    query,
    active,
    position: active ? before + active.index + 1 : 0,
    total: spans.reduce((sum, page) => sum + (page?.length ?? 0), 0),
    isScanning,
    hasText: isScanning || pagesRef.current.some((page) => page && page.text !== ''),
    spansOn,
    perPage,
    open,
    close,
    setQuery,
    step,
    goTo,
  };
}

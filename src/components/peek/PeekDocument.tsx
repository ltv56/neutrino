import React, { useEffect, useRef, useState } from 'react';
import { loadDocument, mountPage, renderPage } from '@/components/pdf/pagePreview';
import { peekPage } from '@/lib/peek';
import { documentService } from '@/services';
import PeekHeader from './PeekHeader';

interface PeekDocumentProps {
  documentId: string;
  onOpen: () => void;
  /** Told once the outcome is known: a message needs less height than a page. */
  onSettled: (isMessage: boolean) => void;
}

// Going down a list with the arrow held must not open every file on the way
const FOLLOW_MS = 120;
const LOADING_TEXT_MS = 400;

const wait = (ms: number): Promise<void> => new Promise((resolve) => window.setTimeout(resolve, ms));

const failureText = (err: unknown): string =>
  err instanceof Error && err.name === 'MissingPDFException'
    ? 'The PDF file is missing from the library folder.'
    : 'Preview unavailable';

const PeekDocument: React.FC<PeekDocumentProps> = ({ documentId, onOpen, onSettled }) => {
  const frameRef = useRef<HTMLDivElement>(null);
  const isFirstRef = useRef(true);
  const [title, setTitle] = useState('');
  const [page, setPage] = useState<number | null>(null);
  const [status, setStatus] = useState<'loading' | 'slow' | 'ready'>('loading');
  const [failure, setFailure] = useState<string | null>(null);

  useEffect(() => {
    const frame = frameRef.current!;
    let isStale = false;
    const slow = window.setTimeout(() => setStatus('slow'), LOADING_TEXT_MS);
    const load = async (): Promise<void> => {
      setStatus('loading');
      setPage(null);
      try {
        const doc = await documentService.getById(documentId);
        if (isStale) return;
        setTitle(doc.title);
        if (!isFirstRef.current) await wait(FOLLOW_MS);
        if (isStale) return;
        isFirstRef.current = false;
        const { numPages } = await loadDocument(documentId);
        if (isStale) return;
        const at = peekPage(doc.reading_progress, numPages);
        const preview = await renderPage({ key: `${documentId}:${at}`, documentId, page: at });
        if (isStale) return;
        const sheet = document.createElement('div');
        sheet.className = 'quote-peek-page peek-page';
        sheet.append(preview.canvas);
        setFailure(null);
        onSettled(false);
        frame.replaceChildren(sheet);
        mountPage(sheet, preview, sheet.clientWidth / preview.focus.width);
        setPage(at);
      } catch (err) {
        if (isStale) return;
        console.error('[peek]', err);
        frame.replaceChildren();
        setFailure(failureText(err));
        onSettled(true);
      }
      window.clearTimeout(slow);
      setStatus('ready');
    };
    void load();
    return () => {
      isStale = true;
      window.clearTimeout(slow);
    };
  }, [documentId, onSettled]);

  return (
    <>
      <PeekHeader title={title} detail={page === null ? undefined : `p.${page}`} onOpen={onOpen} />
      <div className="peek-body" data-stale={status !== 'ready' || undefined}>
        <div ref={frameRef} className="peek-frame" />
        {(failure ?? (status === 'slow' ? 'Loading…' : null)) && (
          <div className="peek-message">{status === 'slow' ? 'Loading…' : failure}</div>
        )}
      </div>
    </>
  );
};

export default PeekDocument;

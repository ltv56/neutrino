import React, { useEffect, useRef, useState } from 'react';
import PeekHeader from './PeekHeader';
import { peekDocument } from './peekDocument';
import { peekNote } from './peekNote';
import { PeekMessage, type PeekContent, type PeekItem } from './peekItem';

interface PeekCardProps {
  /** "document:<id>", "document:<id>#<page>", "document:<id>#<page>@<highlight>", "note:<id>" or "missing:<name>" */
  target: string;
  onOpen?: () => void;
  openKey: string;
  /** How tall the content is, or null when it can fill any card. */
  onHeight: (height: number | null) => void;
}

// Going down a list with the arrow held must not open every file on the way
const FOLLOW_MS = 120;
const LOADING_TEXT_MS = 400;
const MESSAGE_HEIGHT = 84;

const peekMissing = async (title: string): Promise<PeekItem> => ({
  title,
  draw: () => Promise.reject(new PeekMessage('No note or document has this name yet.')),
});

const LOADERS: Record<string, (id: string) => Promise<PeekItem>> = {
  document: peekDocument,
  note: peekNote,
  missing: peekMissing,
};

const wait = (ms: number): Promise<void> => new Promise((resolve) => window.setTimeout(resolve, ms));

const PeekCard: React.FC<PeekCardProps> = ({ target, onOpen, openKey, onHeight }) => {
  const frameRef = useRef<HTMLDivElement>(null);
  const isFirstRef = useRef(true);
  const contentRef = useRef<PeekContent | null>(null);
  const [title, setTitle] = useState('');
  const [detail, setDetail] = useState<string>();
  const [status, setStatus] = useState<'loading' | 'slow' | 'ready'>('loading');
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    const frame = frameRef.current!;
    let isStale = false;
    const slow = window.setTimeout(() => setStatus('slow'), LOADING_TEXT_MS);
    const swap = (content: PeekContent | null): void => {
      frame.replaceChildren(...(content ? [content.element] : []));
      contentRef.current?.destroy?.();
      contentRef.current = content;
      content?.onMounted?.();
    };
    const load = async (): Promise<void> => {
      setStatus('loading');
      setDetail(undefined);
      try {
        const [kind, id] = target.split(/:(.*)/s);
        const item = await LOADERS[kind](id);
        if (isStale) return;
        setTitle(item.title);
        if (!isFirstRef.current) await wait(FOLLOW_MS);
        if (isStale) return;
        const content = await item.draw();
        if (isStale) return content.destroy?.();
        swap(content);
        setMessage(null);
        setDetail(content.detail);
        onHeight(content.body ? content.body.offsetHeight : null);
      } catch (err) {
        if (isStale) return;
        if (!(err instanceof PeekMessage)) console.error('[peek]', err);
        swap(null);
        setMessage(err instanceof PeekMessage ? err.message : 'Preview unavailable');
        onHeight(MESSAGE_HEIGHT);
      }
      isFirstRef.current = false;
      window.clearTimeout(slow);
      setStatus('ready');
    };
    void load();
    return () => {
      isStale = true;
      window.clearTimeout(slow);
    };
  }, [target, onHeight]);

  // Pictures and diagrams of a note arrive late
  useEffect(() => {
    const body = contentRef.current?.body;
    if (status !== 'ready' || !body) return;
    const observer = new ResizeObserver(() => onHeight(body.offsetHeight));
    observer.observe(body);
    return () => observer.disconnect();
  }, [status, onHeight]);

  useEffect(
    () => () => {
      contentRef.current?.destroy?.();
      contentRef.current = null;
    },
    []
  );

  const text = status === 'slow' ? 'Loading…' : message;
  return (
    <>
      <PeekHeader title={title} detail={detail} onOpen={onOpen} openKey={openKey} />
      <div className="peek-body" data-stale={status !== 'ready' || undefined}>
        <div ref={frameRef} className="peek-frame" />
        {text && <div className="peek-message">{text}</div>}
      </div>
    </>
  );
};

export default PeekCard;

import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Check, CircleAlert, Info, X } from 'lucide-react';
import { captureCardService, type CaptureNotice } from '@/services/captureCard';

type Notice = CaptureNotice | { kind: 'done'; message: string } | { kind: 'undo-failed'; noteId: string };

const LINGER_MS = 4000;
const LINGER_DONE_MS = 1600;
const LINGER_AFTER_HOVER_MS = 1200;
const DOUBLE_CLICK_MS = 400;
const LONG_PASSAGE_WORDS = 200;

const ICONS = {
  saved: <Check size={14} strokeWidth={2.2} className="shrink-0" color="var(--link-text)" />,
  info: <Info size={14} className="shrink-0" color="var(--fg-secondary)" />,
  problem: <CircleAlert size={14} className="shrink-0" color="var(--danger)" />,
};

function applyTheme(): void {
  if (localStorage.getItem('neutrino-theme') === 'light') document.documentElement.setAttribute('data-theme', 'light');
  else document.documentElement.removeAttribute('data-theme');
}

function isFailed(notice: Notice | null): boolean {
  return notice?.kind === 'failed' || notice?.kind === 'undo-failed';
}

const Action: React.FC<{ label: string; main?: boolean; onClick: () => void }> = ({ label, main = false, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    className="h-6 shrink-0 rounded-[5px] px-2 font-medium hover:bg-[var(--bg-popup-hover)]"
    style={{ color: main ? 'var(--link-text)' : 'var(--fg-primary)' }}
  >
    {label}
  </button>
);

/** Says what the capture shortcut did. Its window never takes the focus from the app being read. */
export const CaptureCard: React.FC = () => {
  const [notice, setNotice] = useState<Notice | null>(null);
  const [hovered, setHovered] = useState(false);
  const wasHovered = useRef(false);
  const cardRef = useRef<HTMLDivElement>(null);
  const busy = useRef(false);
  const latest = useRef<Notice | null>(null);
  const hiding = useRef(Promise.resolve());
  const [minWidth, setMinWidth] = useState(0);

  const show = useCallback((next: Notice | null) => {
    applyTheme();
    latest.current = next;
    setMinWidth(0);
    // the window can hide under the mouse, and then no leave event comes
    wasHovered.current = false;
    setHovered(false);
    setNotice(next);
  }, []);

  useEffect(() => {
    const listening = captureCardService.onNotice(show);
    // the capture that opened this window came before the listener
    listening
      .then(() => captureCardService.current())
      .then((first) => first && show(first))
      .catch((err) => console.error('Capture card could not start:', err));
    return () => void listening.then((stop) => stop());
  }, [show]);

  useLayoutEffect(() => {
    const card = cardRef.current;
    if (!card) return;
    const place = (): void => {
      const { width, height } = card.getBoundingClientRect();
      // shown again while it is still being hidden: the hiding must not come last
      hiding.current
        .then(() => captureCardService.place(width, height))
        .catch((err) => console.error('Capture card not shown:', err));
    };
    place();
    // the first time, the font loads after the text is there and makes it wider
    const resized = new ResizeObserver(place);
    resized.observe(card);
    return () => resized.disconnect();
  }, [notice]);

  const close = useCallback(() => {
    latest.current = null;
    setNotice(null);
    hiding.current = captureCardService.hide().catch((err) => console.error('Capture card not hidden:', err));
  }, []);

  useEffect(() => {
    // a passage that is not saved yet would be lost with its card
    const listening = captureCardService.onLeft(() => latest.current && !isFailed(latest.current) && close());
    return () => void listening.then((stop) => stop());
  }, [close]);

  const staysOpen = isFailed(notice);
  useEffect(() => {
    if (!notice || staysOpen || hovered) return;
    const rest = notice.kind === 'done' ? LINGER_DONE_MS : LINGER_MS;
    const timer = setTimeout(
      // a new notice can arrive just before its render stops this timer
      () => latest.current === notice && close(),
      wasHovered.current ? LINGER_AFTER_HOVER_MS : rest,
    );
    return () => clearTimeout(timer);
  }, [notice, staysOpen, hovered, close]);

  if (!notice) return null;

  const act = async (action: () => Promise<Notice>, failed: Notice): Promise<void> => {
    if (busy.current) return;
    busy.current = true;
    const result = await action().catch(() => failed);
    // the second click of a double click would hit the button that comes next
    setTimeout(() => (busy.current = false), DOUBLE_CLICK_MS);
    const width = cardRef.current?.offsetWidth ?? 0;
    show(result);
    // a smaller card would let the second click of a double click fall into the app below
    setMinWidth(width);
  };
  const undo = (noteId: string): void => {
    void act(() => captureCardService.undo(noteId).then(() => ({ kind: 'done', message: 'Removed' })), { kind: 'undo-failed', noteId });
  };
  const retry = (): void => {
    void act(() => captureCardService.retry(), { kind: 'failed' });
  };
  const copy = (): void => {
    void act(() => captureCardService.copyText().then(() => ({ kind: 'done', message: 'Text copied' })), { kind: 'failed' });
  };

  return (
    <div
      ref={cardRef}
      role={staysOpen ? 'alert' : 'status'}
      onPointerMove={() => {
        wasHovered.current = true;
        setHovered(true);
      }}
      onPointerLeave={() => setHovered(false)}
      className="flex h-[34px] w-max max-w-[380px] select-none items-center gap-2 pl-2.5 pr-1.5 text-xs"
      style={{ backgroundColor: 'var(--bg-popup)', color: 'var(--fg-primary)', minWidth }}
    >
      {notice.kind === 'saved' && (
        <>
          {ICONS.saved}
          <span className="flex min-w-0 gap-1">
            <span className="shrink-0">
              {notice.words >= LONG_PASSAGE_WORDS ? `Saved ${notice.words.toLocaleString('en-US')} words to` : 'Saved to'}
            </span>
            <span className="truncate font-semibold">{notice.session}</span>
          </span>
          <Action label="Undo" main onClick={() => undo(notice.noteId)} />
        </>
      )}
      {(notice.kind === 'info' || notice.kind === 'done') && (
        <>
          {notice.kind === 'done' ? ICONS.saved : ICONS.info}
          <span className="pr-1">{notice.message}</span>
        </>
      )}
      {staysOpen && (
        <>
          {ICONS.problem}
          <span className="pr-1">{notice.kind === 'failed' ? 'Not saved' : 'Not removed'}</span>
          <Action label="Try again" main onClick={() => (notice.kind === 'undo-failed' ? undo(notice.noteId) : retry())} />
          {notice.kind === 'failed' && <Action label="Copy text" onClick={copy} />}
        </>
      )}
      {notice.kind !== 'done' && (
        <button
          type="button"
          aria-label="Close"
          onClick={close}
          className="grid h-6 w-6 shrink-0 place-items-center rounded-[5px] text-[var(--fg-secondary)] hover:bg-[var(--bg-popup-hover)] hover:text-[var(--fg-primary)]"
        >
          <X size={13} />
        </button>
      )}
    </div>
  );
};

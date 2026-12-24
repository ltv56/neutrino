import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Check, CircleAlert, Info, X } from 'lucide-react';
import { captureCardService, type CaptureNotice } from '@/services/captureCard';
import { SessionPicker } from './SessionPicker';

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

interface ActionProps {
  label: string;
  main?: boolean;
  /** Keeps its place, so the buttons after it do not move under the mouse. */
  hidden?: boolean;
  onClick: () => void;
}

const Action: React.FC<ActionProps> = ({ label, main = false, hidden = false, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    className={`h-6 shrink-0 rounded-[5px] px-2 font-medium hover:bg-[var(--bg-popup-hover)] ${hidden ? 'invisible' : ''}`}
    style={{ color: main ? 'var(--link-text)' : 'var(--fg-primary)' }}
  >
    {label}
  </button>
);

/** Says what the capture shortcut did. Its window takes the focus only when the user wants to type a thought. */
export const CaptureCard: React.FC = () => {
  const [notice, setNotice] = useState<Notice | null>(null);
  const [hovered, setHovered] = useState(false);
  const wasHovered = useRef(false);
  const cardRef = useRef<HTMLDivElement>(null);
  const busy = useRef(false);
  const lastClick = useRef(-Infinity);
  const latest = useRef<Notice | null>(null);
  const windowCalls = useRef(Promise.resolve());
  const [minSize, setMinSize] = useState({ width: 0, height: 0 });
  const [focused, setFocused] = useState(false);
  const [opened, setOpened] = useState(false);
  const [draft, setDraft] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const latestDraft = useRef('');
  /** Close as soon as what was typed is saved. */
  const leaving = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);

  /** One at a time: calls sent together can arrive in another order, and an old size or a hide would come last. */
  const inOrder = useCallback((call: () => Promise<void>): Promise<void> => {
    windowCalls.current = windowCalls.current.then(call).catch((err) => console.error('Capture card window:', err));
    return windowCalls.current;
  }, []);

  const type = (text: string): void => {
    latestDraft.current = text;
    setDraft(text);
  };

  const show = useCallback((next: Notice | null) => {
    applyTheme();
    latest.current = next;
    leaving.current = false;
    setMinSize({ width: 0, height: 0 });
    // the window can hide under the mouse, and then no leave event comes
    wasHovered.current = false;
    setHovered(false);
    // new cards come without the keyboard, and after an action it has gone back
    setFocused(false);
    setProblem(null);
    type(next?.kind === 'saved' ? next.thought : '');
    setOpened(next?.kind === 'saved' && next.open);
    setNotice(next);
  }, []);

  /** After a click: a smaller card would let the second click of a double click fall into the app below. */
  const showInPlace = useCallback(
    (next: Notice): void => {
      const { offsetWidth: width = 0, offsetHeight: height = 0 } = cardRef.current ?? {};
      show(next);
      setMinSize({ width, height });
      setTimeout(() => setMinSize((size) => ({ ...size, height: 0 })), DOUBLE_CLICK_MS);
    },
    [show],
  );

  const takeFocus = useCallback((): void => {
    captureCardService
      .focus()
      .then((got) => {
        // the page's own focus event also comes when only the mouse is here and the keyboard is not
        setFocused(got);
        inputRef.current?.focus();
      })
      .catch((err) => console.error('Capture card did not get the focus:', err));
  }, []);

  const close = useCallback(() => {
    latest.current = null;
    setNotice(null);
    setFocused(false);
    void inOrder(() => captureCardService.hide());
  }, [inOrder]);

  const keepThought = useCallback(
    async (shown: (next: Notice) => void): Promise<void> => {
      const saved = latest.current;
      const thought = latestDraft.current.trim();
      if (saved?.kind !== 'saved' || thought === saved.thought || busy.current) return;
      busy.current = true;
      try {
        await captureCardService.setThought(saved.noteId, thought);
        if (latest.current !== saved) return;
        if (leaving.current) close();
        else shown({ kind: 'done', message: thought ? 'Thought added' : 'Thought removed' });
      } catch {
        if (latest.current === saved) setProblem('Not saved. Try again');
      } finally {
        busy.current = false;
      }
    },
    [close],
  );

  /** Only Esc drops what was typed. */
  const leave = useCallback((): void => {
    leaving.current = true;
    const now = latest.current;
    if (now?.kind === 'saved' && latestDraft.current.trim() !== now.thought) void keepThought(show);
    else if (now) close();
  }, [close, keepThought, show]);

  useEffect(() => {
    const listening = captureCardService.onNotice(show);
    // the capture that opened this window came before the listener
    listening
      .then(() => captureCardService.current())
      .then((first) => first && show(first))
      .catch((err) => console.error('Capture card could not start:', err));
    return () => void listening.then((stop) => stop());
  }, [show]);

  useEffect(() => {
    // a passage that is not saved yet would be lost with its card
    const listening = captureCardService.onLeft(() => !isFailed(latest.current) && leave());
    return () => void listening.then((stop) => stop());
  }, [leave]);

  useLayoutEffect(() => {
    const card = cardRef.current;
    if (!card) return;
    const place = (): Promise<void> =>
      inOrder(async () => {
        const { width, height } = card.getBoundingClientRect();
        // the card can be closed by now
        if (width > 0) await captureCardService.place(width, height);
      });
    const asksForThought = notice?.kind === 'saved' && notice.open;
    void place().then(() => asksForThought && takeFocus());
    // the first time, the font loads after the text is there and makes it wider
    const resized = new ResizeObserver(() => void place());
    resized.observe(card);
    return () => resized.disconnect();
  }, [notice, takeFocus, inOrder]);

  useEffect(() => {
    const lost = (): void => {
      setFocused(false);
      wasHovered.current = true;
      // going back to reading without Enter must not lose what was typed
      void keepThought(show);
    };
    const escape = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('blur', lost);
    window.addEventListener('keydown', escape);
    return () => {
      window.removeEventListener('blur', lost);
      window.removeEventListener('keydown', escape);
    };
  }, [close, keepThought, show]);

  const isFailure = isFailed(notice);
  const staysOpen = isFailure || problem !== null || focused;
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
    busy.current = false;
    showInPlace(result);
  };
  const move = async (sessionId: string): Promise<void> => {
    if (notice.kind !== 'saved') return;
    setProblem(null);
    try {
      const session = await captureCardService.move(notice.noteId, sessionId);
      if (latest.current !== notice) return;
      // not a new notice: what is being typed stays
      const moved = { ...notice, sessionId, session, open: false };
      latest.current = moved;
      setNotice(moved);
    } catch {
      if (latest.current === notice) setProblem('Not moved. Try again');
    }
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
  const addThought = (): void => {
    setOpened(true);
    takeFocus();
  };
  const finish = (shown: (next: Notice) => void): void => {
    if (notice.kind === 'saved' && draft.trim() !== notice.thought) void keepThought(shown);
    else close();
  };
  const dismiss = (
    <button
      type="button"
      aria-label="Close"
      onClick={isFailure || problem ? close : leave}
      className="grid h-6 w-6 shrink-0 place-items-center rounded-[5px] text-[var(--fg-secondary)] hover:bg-[var(--bg-popup-hover)] hover:text-[var(--fg-primary)]"
    >
      <X size={13} />
    </button>
  );

  return (
    <div
      ref={cardRef}
      role={isFailure ? 'alert' : 'status'}
      onPointerMove={() => {
        wasHovered.current = true;
        setHovered(true);
      }}
      onPointerLeave={() => setHovered(false)}
      onClickCapture={(e) => {
        // the card changes under the mouse: the second click of a double click must not press what is there now
        // (keys click too, with detail 0)
        if (e.detail === 0) return;
        if (e.timeStamp - lastClick.current < DOUBLE_CLICK_MS) e.stopPropagation();
        else lastClick.current = e.timeStamp;
      }}
      className="w-max max-w-[420px] select-none text-xs"
      style={{
        backgroundColor: 'var(--bg-popup)',
        color: 'var(--fg-primary)',
        minWidth: minSize.width,
        minHeight: minSize.height,
      }}
    >
      {notice.kind === 'saved' ? (
        <SessionPicker
          sessionId={notice.sessionId}
          session={notice.session}
          onPick={(id) => void move(id)}
          lead={
            <>
              {ICONS.saved}
              <span className="shrink-0">
                {notice.words >= LONG_PASSAGE_WORDS ? `Saved ${notice.words.toLocaleString('en-US')} words to` : 'Saved to'}
              </span>
            </>
          }
        >
          <Action label="Add thought" hidden={opened} onClick={addThought} />
          <Action label="Undo" main onClick={() => undo(notice.noteId)} />
          {dismiss}
        </SessionPicker>
      ) : (
        <div className="flex h-[34px] items-center gap-2 pl-2.5 pr-1.5">
          {isFailure ? ICONS.problem : notice.kind === 'info' ? ICONS.info : ICONS.saved}
          {(notice.kind === 'info' || notice.kind === 'done') && <span className="pr-1">{notice.message}</span>}
          {isFailure && (
            <>
              <span className="pr-1">{notice.kind === 'failed' ? 'Not saved' : 'Not removed'}</span>
              <Action label="Try again" main onClick={() => (notice.kind === 'undo-failed' ? undo(notice.noteId) : retry())} />
              {notice.kind === 'failed' && <Action label="Copy text" onClick={copy} />}
            </>
          )}
          {notice.kind !== 'done' && dismiss}
        </div>
      )}
      {notice.kind === 'saved' && opened && (
        <div className="border-t border-[var(--border)] p-2">
          <div className="flex h-8 items-center rounded-md border border-[var(--pane-focus)] bg-[var(--bg-primary)] pr-[3px] focus-within:border-[var(--fg-tertiary)]">
            <input
              ref={inputRef}
              value={draft}
              maxLength={500}
              placeholder="Add a thought…"
              aria-label="Add a thought"
              onChange={(e) => type(e.target.value)}
              onPointerDown={takeFocus}
              onKeyDown={(e) => {
                if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
                e.preventDefault();
                finish(show);
              }}
              // the frame is around the field and its button, not twice
              className="h-full w-0 flex-1 border-0 bg-transparent px-2 outline-none placeholder:text-[var(--fg-tertiary)]"
            />
            <button
              type="button"
              disabled={draft.trim() === notice.thought}
              onClick={() => finish(showInPlace)}
              className="h-6 shrink-0 rounded-[4px] bg-[var(--accent)] px-2.5 font-medium text-[var(--on-accent)] transition-[opacity,background-color] duration-150 hover:bg-[var(--accent-hover)] disabled:cursor-default disabled:opacity-40 disabled:hover:bg-[var(--accent)]"
            >
              Save
            </button>
          </div>
        </div>
      )}
      {problem && <p className="px-2.5 pb-2 text-[var(--danger)]">{problem}</p>}
    </div>
  );
};

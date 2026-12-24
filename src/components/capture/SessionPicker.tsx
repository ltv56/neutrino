import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Check, ChevronsUpDown } from 'lucide-react';
import { useSlidingHover } from '@/lib/useSlidingHover';
import { captureCardService } from '@/services/captureCard';

interface SessionPickerProps {
  sessionId: string;
  session: string;
  onPick: (sessionId: string) => void;
  /** What stands before the name of the session. */
  lead: React.ReactNode;
  /** The buttons at the end of the line. */
  children: React.ReactNode;
}

const Menu: React.FC<{ sessions: { id: string; title: string }[]; sessionId: string; onPick: (id: string) => void }> = ({
  sessions,
  sessionId,
  onPick,
}) => {
  const menuRef = useRef<HTMLDivElement>(null);
  const hoverRef = useRef<HTMLDivElement>(null);
  useSlidingHover(menuRef, hoverRef, '[role="menuitemradio"]');

  useLayoutEffect(() => {
    menuRef.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus();
  }, []);

  const move = (e: React.KeyboardEvent): void => {
    const rows = [...(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitemradio"]') ?? [])];
    const at = rows.indexOf(document.activeElement as HTMLElement);
    const next = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: rows.length - 1 }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    rows[(next + rows.length) % rows.length]?.focus();
  };

  return (
    <div
      ref={menuRef}
      role="menu"
      aria-label="Session"
      data-sliding-hover="true"
      onKeyDown={move}
      // long names must not make the card wider
      className="custom-scrollbar relative max-h-[148px] w-0 min-w-full overflow-y-auto border-t border-[var(--border)] p-1"
    >
      <div ref={hoverRef} className="sliding-hover-indicator" aria-hidden="true" />
      {sessions.map(({ id, title }) => (
        <button
          key={id}
          type="button"
          role="menuitemradio"
          aria-checked={id === sessionId}
          tabIndex={-1}
          onClick={() => onPick(id)}
          className="relative flex h-7 w-full items-center gap-2 rounded-md px-2 text-left outline-none focus-visible:bg-[var(--bg-popup-hover)]"
        >
          <span className={`min-w-0 flex-1 truncate ${id === sessionId ? 'font-medium' : ''}`}>{title}</span>
          {id === sessionId && <Check size={13} strokeWidth={2.2} className="shrink-0" color="var(--link-text)" />}
        </button>
      ))}
    </div>
  );
};

/**
 * The first line of the card, with the session as a button.
 * The list is part of the card: a floating menu would be cut off at the edge of the small window.
 */
export const SessionPicker: React.FC<SessionPickerProps> = ({ sessionId, session, onPick, lead, children }) => {
  const [sessions, setSessions] = useState<{ id: string; title: string }[] | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const isOpen = sessions !== null;

  useEffect(() => {
    if (!isOpen) return;
    const closeOutside = ({ target }: PointerEvent): void => {
      const isInside = [listRef, buttonRef].some((ref) => ref.current?.contains(target as Node));
      if (!isInside) setSessions(null);
    };
    document.addEventListener('pointerdown', closeOutside);
    return () => document.removeEventListener('pointerdown', closeOutside);
  }, [isOpen]);

  const close = (): void => {
    setSessions(null);
    buttonRef.current?.focus();
  };
  const toggle = (): void => {
    if (isOpen) return close();
    captureCardService.sessions().then(setSessions, (err) => console.error('Sessions not loaded:', err));
  };

  return (
    <div
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || !isOpen) return;
        // Esc closes the list first, the card next
        e.stopPropagation();
        close();
      }}
    >
      <div className="flex h-[34px] items-center gap-2 pl-2.5 pr-1.5">
        <span className="flex min-w-0 flex-1 items-center gap-2">
          {lead}
          <button
            ref={buttonRef}
            type="button"
            aria-label={`Session: ${session}`}
            aria-haspopup="menu"
            aria-expanded={isOpen}
            onClick={toggle}
            className={`-ml-1.5 flex h-6 min-w-0 items-center gap-1 rounded-[5px] px-1.5 font-semibold hover:bg-[var(--bg-popup-hover)] ${isOpen ? 'bg-[var(--bg-popup-hover)]' : ''}`}
          >
            <span className="truncate">{session}</span>
            <ChevronsUpDown size={12} strokeWidth={1.75} className="shrink-0 text-[var(--fg-secondary)]" />
          </button>
        </span>
        <span className="flex shrink-0 items-center">{children}</span>
      </div>
      {sessions && (
        <div ref={listRef}>
          <Menu
            sessions={sessions}
            sessionId={sessionId}
            onPick={(id) => {
              close();
              if (id !== sessionId) onPick(id);
            }}
          />
        </div>
      )}
    </div>
  );
};

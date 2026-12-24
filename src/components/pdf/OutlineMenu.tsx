import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { TableOfContents } from 'lucide-react';
import { FOCUS_RING_CLASS } from '@/constants/sidebar';
import type { PdfOutline } from '@/hooks/usePdfOutline';
import { currentEntry, type OutlineEntry, type VisiblePart } from '@/lib/pdfOutline';
import type { Spot } from '@/lib/pdfLinks';
import { useExitFade } from '@/lib/useExitFade';
import { stripButton } from './stripButton';

interface OutlineMenuProps {
  outline: PdfOutline;
  /** What the viewer shows now, to mark the section being read. */
  getVisible: () => VisiblePart | undefined;
  onPick: (entry: OutlineEntry) => void;
  viewerWidth: number;
  viewerHeight: number;
}

const WIDTH = 260;
const MAX_HEIGHT = 360;
const MARGIN = 24;
// Below this the page controls need the room, so the button is only an icon
const TEXT_MIN_WIDTH = 520;
const MAX_INDENT = 4;

const STEPS: Record<string, (at: number, count: number) => number> = {
  ArrowDown: (at, count) => (at + 1) % count,
  ArrowUp: (at, count) => (at <= 0 ? count - 1 : at - 1),
  Home: () => 0,
  End: (_, count) => count - 1,
};

/** The Contents button and the list it opens. */
const OutlineMenu: React.FC<OutlineMenuProps> = ({ outline, getVisible, onPick, viewerWidth, viewerHeight }) => {
  const { entries, locate } = outline;
  const [isOpen, setIsOpen] = useState(false);
  const [spots, setSpots] = useState<(Spot | null)[]>([]);
  const [current, setCurrent] = useState(-1);
  const pickedRef = useRef(-1);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const exitFadeRef = useExitFade<HTMLDivElement>(menuRef);
  const getVisibleRef = useRef(getVisible);
  useEffect(() => {
    getVisibleRef.current = getVisible;
  });

  const items = (): HTMLButtonElement[] => Array.from(menuRef.current?.querySelectorAll('button') ?? []);

  useEffect(() => {
    if (!isOpen) return;
    let isStale = false;
    menuRef.current?.focus();
    void locate().then((found) => {
      if (isStale) return;
      const visible = getVisibleRef.current();
      setSpots(found);
      setCurrent(visible ? currentEntry(found, visible, pickedRef.current) : -1);
    });

    const onDown = (e: MouseEvent): void => {
      if (!rootRef.current?.contains(e.target as Node)) setIsOpen(false);
    };
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      setIsOpen(false);
      buttonRef.current?.focus();
    };
    window.document.addEventListener('mousedown', onDown);
    window.document.addEventListener('keydown', onKey, true);
    return () => {
      isStale = true;
      window.document.removeEventListener('mousedown', onDown);
      window.document.removeEventListener('keydown', onKey, true);
    };
  }, [isOpen, locate]);

  // The section being read is in the middle of the list, and where the arrow keys start
  useLayoutEffect(() => {
    const menu = menuRef.current;
    const item = items()[current];
    if (!isOpen || !menu || !item) return;
    menu.scrollTop = item.offsetTop - (menu.clientHeight - item.offsetHeight) / 2;
    if (window.document.activeElement === menu) item.focus({ preventScroll: true });
  }, [isOpen, current]);

  const handleKeyDown = (e: React.KeyboardEvent): void => {
    if (e.key === 'Tab') {
      setIsOpen(false);
      return;
    }
    const step = STEPS[e.key];
    if (!step || e.ctrlKey || e.altKey || e.metaKey) return;
    e.preventDefault();
    const all = items();
    all[step(all.indexOf(window.document.activeElement as HTMLButtonElement), all.length)]?.focus();
  };

  const pick = (index: number): void => {
    pickedRef.current = index;
    setIsOpen(false);
    onPick(entries[index]);
  };

  const hasText = viewerWidth >= TEXT_MIN_WIDTH;

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={buttonRef}
        type="button"
        aria-label="Contents"
        aria-haspopup="menu"
        aria-expanded={isOpen}
        data-tooltip={hasText ? undefined : 'Contents'}
        onClick={() => setIsOpen(!isOpen)}
        className={`${stripButton} grid place-items-center ${hasText ? '' : 'w-7 px-0'} ${isOpen ? 'bg-[var(--bg-active)]' : ''}`}
        style={{ color: isOpen ? 'var(--fg-primary)' : 'var(--fg-secondary)' }}
      >
        {hasText ? 'Contents' : <TableOfContents size={14} strokeWidth={1.75} />}
      </button>

      {isOpen && (
        <div
          ref={exitFadeRef}
          role="menu"
          aria-label="Contents"
          tabIndex={-1}
          onKeyDown={handleKeyDown}
          className="absolute bottom-full left-0 mb-2 p-1.5 rounded-lg overflow-y-auto outline-none motion-popover origin-bottom-left"
          style={{
            // Above the highlight hover toolbar (999) and comment cards (1000) in the page area.
            zIndex: 1100,
            width: Math.min(WIDTH, viewerWidth - MARGIN),
            maxHeight: Math.min(MAX_HEIGHT, viewerHeight - MARGIN),
            backgroundColor: 'var(--bg-popup)',
            border: '1px solid var(--pane-focus)',
            boxShadow: 'var(--shadow-popup)',
          }}
        >
          {entries.map((entry, i) => (
            <button
              key={i}
              type="button"
              role="menuitem"
              tabIndex={-1}
              aria-current={i === current ? 'location' : undefined}
              onClick={() => pick(i)}
              className={`w-full flex items-center gap-2.5 py-1 pr-2 rounded-md text-xs text-left cursor-pointer hover:bg-[var(--bg-popup-hover)] ${
                i === current ? 'bg-[var(--bg-popup-hover)] font-medium text-[var(--fg-primary)]' : 'text-[var(--fg-secondary)]'
              } ${FOCUS_RING_CLASS}`}
              style={{ paddingLeft: 8 + 12 * Math.min(entry.level, MAX_INDENT) }}
            >
              <span data-tooltip={entry.title} data-tooltip-truncated data-tooltip-placement="right" className="flex-1 min-w-0 truncate">
                {entry.title}
              </span>
              <span className="tabular-nums text-[var(--fg-tertiary)]">{spots[i]?.page}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

export default OutlineMenu;

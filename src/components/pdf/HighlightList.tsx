import React, { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link2 } from 'lucide-react';
import { FOCUS_RING_CLASS } from '@/constants/sidebar';
import { useNoteTitles } from '@/hooks/useNoteTitles';
import { highlightAccent } from '@/lib/highlightAccent';
import { groupByPage, nearestGroup, quoteOf, type ListNotice } from '@/lib/highlightList';
import { moveMenuFocus } from '@/lib/menuKeys';
import type { Highlight } from '@/types';

interface HighlightListProps {
  /** Of the whole document, already filtered, in reading order. */
  highlights: Highlight[];
  fadedIds: ReadonlySet<string>;
  currentPage: number;
  /** The one picked last, while its page is on screen. */
  selectedId: string | undefined;
  isLoaded: boolean;
  hasFailed: boolean;
  onRetry: () => void;
  notice: ListNotice | null;
  onNotice: (action: ListNotice['action']) => void;
  sourceOf: (highlight: Highlight) => string | undefined;
  onPick: (highlight: Highlight) => void;
  onOpenNote: (noteId: string, title: string) => void;
}

const HEADER_HEIGHT = 28;

const TextButton: React.FC<{ onClick: () => void; children: React.ReactNode }> = ({ onClick, children }) => (
  <button type="button" onClick={onClick} className={`shrink-0 rounded px-1 hover:underline ${FOCUS_RING_CLASS}`} style={{ color: 'var(--link-text)' }}>
    {children}
  </button>
);

interface RowProps {
  highlight: Highlight;
  isSelected: boolean;
  isFaded: boolean;
  isTabStop: boolean;
  noteTitle: string | undefined;
  source: string | undefined;
  onPick: (highlight: Highlight) => void;
  onOpenNote: (noteId: string, title: string) => void;
}

// The viewer renders on every step of a zoom, and a paper can have hundreds of rows
const Row = memo<RowProps>(function Row({ highlight, isSelected, isFaded, isTabStop, noteTitle, source, onPick, onOpenNote }) {
  const comment = highlight.note?.trim();
  const noteId = highlight.linked_note_id;
  const tabIndex = isTabStop ? 0 : -1;
  return (
    <div
      className={`mx-1.5 rounded-md transition-colors duration-[120ms] hover:bg-[var(--bg-active)] ${isSelected ? 'bg-[var(--bg-active)]' : ''}`}
      style={{ opacity: isFaded ? 0.55 : undefined }}
    >
      <button
        type="button"
        data-row-id={highlight.id}
        aria-current={isSelected || undefined}
        tabIndex={tabIndex}
        // a click must not take the arrow keys away from the page
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => onPick(highlight)}
        className={`flex w-full gap-2.5 rounded-md px-2 py-1.5 text-left ${FOCUS_RING_CLASS}`}
      >
        <span aria-hidden className="mt-[5px] h-[7px] w-[7px] shrink-0 rounded-full" style={{ backgroundColor: highlightAccent(highlight) }} />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5 break-words text-[13px] leading-snug" style={{ color: 'var(--fg-primary)' }}>
          <span className={comment ? 'truncate text-[11px]' : 'line-clamp-2'} style={comment ? { color: 'var(--fg-tertiary)' } : undefined}>
            {quoteOf(highlight)}
          </span>
          {comment && <span className="line-clamp-4 whitespace-pre-line">{comment}</span>}
          {source && (
            <span className="truncate text-[11px]" style={{ color: 'var(--fg-tertiary)' }}>
              {source}
            </span>
          )}
        </span>
      </button>
      {noteId && noteTitle && (
        <button
          type="button"
          tabIndex={tabIndex}
          data-tooltip="Open note"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onOpenNote(noteId, noteTitle)}
          className={`-mt-1 mb-1 ml-[21px] flex max-w-[calc(100%-1.75rem)] items-center gap-1 rounded px-1 py-0.5 text-[11px] hover:underline ${FOCUS_RING_CLASS}`}
          style={{ color: 'var(--info-text)' }}
        >
          <Link2 size={11} className="shrink-0" />
          <span className="truncate">{noteTitle}</span>
        </button>
      )}
    </div>
  );
});

/** Every highlight and comment of the paper. Follows the page being read, and a click goes to the passage. */
const HighlightList: React.FC<HighlightListProps> = ({
  highlights,
  fadedIds,
  currentPage,
  selectedId,
  isLoaded,
  hasFailed,
  onRetry,
  notice,
  onNotice,
  sourceOf,
  onPick,
  onOpenNote,
}) => {
  const listRef = useRef<HTMLDivElement>(null);
  const actionsRef = useRef({ onPick, onOpenNote });
  useLayoutEffect(() => {
    actionsRef.current = { onPick, onOpenNote };
  });
  const pick = useCallback((highlight: Highlight) => actionsRef.current.onPick(highlight), []);
  const openNote = useCallback((noteId: string, title: string) => actionsRef.current.onOpenNote(noteId, title), []);
  const hasScrolledRef = useRef(false);
  const groups = useMemo(() => groupByPage(highlights), [highlights]);
  const titles = useNoteTitles(highlights.flatMap((h) => h.linked_note_id ?? []));
  const nearest = nearestGroup(groups, currentPage);
  const nearestPage = nearest?.page;
  // Tab goes from the row the arrow keys are on to its note
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const tabStop = [focusedId, selectedId].find((id) => highlights.some((h) => h.id === id)) ?? nearest?.highlights[0]?.id;

  useEffect(() => {
    const list = listRef.current;
    // not under the reader's hands
    if (!list || nearestPage === undefined || (hasScrolledRef.current && (list.matches(':hover') || list.querySelector(':focus-visible')))) return;
    const row = selectedId ? list.querySelector<HTMLElement>(`[data-row-id="${CSS.escape(selectedId)}"]`) : null;
    const group = list.querySelector<HTMLElement>(`[data-page="${nearestPage}"]`);
    let top = group?.offsetTop ?? 0;
    if (row) {
      const above = row.offsetTop - HEADER_HEIGHT;
      const below = row.offsetTop + row.offsetHeight - list.clientHeight;
      top = Math.min(above, Math.max(below, list.scrollTop));
    }
    // scrollIntoView would also move the pane while the panel slides in
    list.scrollTo({ top, behavior: hasScrolledRef.current ? 'smooth' : 'auto' });
    hasScrolledRef.current = true;
  }, [nearestPage, selectedId]);

  return (
    <div
      ref={listRef}
      className="relative min-h-0 flex-1 overflow-y-auto pb-2"
      onKeyDown={(e) => moveMenuFocus(e, '[data-row-id]')}
      onFocus={(e) => {
        const { rowId } = e.target.dataset;
        if (rowId) setFocusedId(rowId);
      }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setFocusedId(null);
      }}
    >
      {hasFailed && (
        <div role="alert" className="flex items-baseline justify-between gap-2 px-3.5 pt-2.5 text-xs" style={{ color: 'var(--fg-primary)' }}>
          Couldn&apos;t load the highlights
          <TextButton onClick={onRetry}>Try again</TextButton>
        </div>
      )}
      {notice && (
        <div className="flex items-baseline justify-between gap-2 px-3.5 pt-2.5 text-[11px]" style={{ color: 'var(--fg-tertiary)' }}>
          {notice.text}
          <TextButton onClick={() => onNotice(notice.action)}>{notice.action === 'show' ? 'Show' : 'Hide'}</TextButton>
        </div>
      )}
      {isLoaded && !hasFailed && !notice && groups.length === 0 && (
        <div className="px-6 py-7 text-center text-xs" style={{ color: 'var(--fg-secondary)' }}>
          <p className="mb-1 text-[13px] font-medium" style={{ color: 'var(--fg-primary)' }}>
            No highlights yet
          </p>
          Select text in the PDF, then choose a color or Comment.
        </div>
      )}
      {groups.map(({ page, highlights: inPage }) => {
        const isOnScreen = page === currentPage;
        return (
          <section key={page} data-page={page} aria-label={`Page ${page}`}>
            <div
              className="sticky top-0 z-[1] flex items-end justify-between px-3.5 pb-1 text-[11px] font-semibold"
              style={{ height: HEADER_HEIGHT, backgroundColor: 'var(--bg-panel)', color: isOnScreen ? 'var(--fg-primary)' : 'var(--fg-tertiary)' }}
            >
              Page {page}
              {isOnScreen && (
                <span className="font-normal" style={{ color: 'var(--fg-tertiary)' }}>
                  on screen
                </span>
              )}
            </div>
            {inPage.map((h) => (
              <Row
                key={h.id}
                highlight={h}
                isSelected={h.id === selectedId}
                isFaded={fadedIds.has(h.id)}
                isTabStop={h.id === tabStop}
                noteTitle={h.linked_note_id && titles.get(h.linked_note_id)}
                source={sourceOf(h)}
                onPick={pick}
                onOpenNote={openNote}
              />
            ))}
          </section>
        );
      })}
    </div>
  );
};

export default HighlightList;

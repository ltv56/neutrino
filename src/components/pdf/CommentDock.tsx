import React, { useEffect, useRef } from 'react';
import { Link2 } from 'lucide-react';
import type { Highlight } from '@/types';
import CommentCard from './CommentCard';
import { highlightAccent } from '@/lib/highlightAccent';
import { formatCommentTime } from '@/lib/formatCommentTime';
import { hasComment, isFigure } from '@/lib/comments';
import { anchorRects } from '@/lib/highlightGeometry';
import { useExitFade, type ExitOptions } from '@/lib/useExitFade';
import type { Pulse } from '@/hooks/useHighlights';

interface CommentDockProps {
  highlights: Highlight[];
  activeId: string | null;
  editingId: string | null;
  pulse: Pulse;
  onActivate: (id: string | null) => void;
  // a row was clicked, or the open one again: the page brings its highlight into view or lets it go
  onPick: (id: string) => void;
  onStartEdit: (id: string) => void;
  onSave: (highlight: Highlight, note: string, linkedNoteId: string | undefined) => Promise<void>;
  onCancel: (highlight: Highlight) => void;
  onDraftChange?: (id: string, note: string, linkedNoteId: string | undefined) => void;
  onDelete: (highlight: Highlight) => void;
}

// Sinks back the way it rose; the clone stays pinned while the page grows into the freed room.
const DOCK_EXIT: ExitOptions = {
  ms: 160,
  overlay: true,
  keyframes: [
    { transform: 'translateY(0)', opacity: 1 },
    { transform: 'translateY(14px)', opacity: 0 },
  ],
};

const noHeight = (): void => {};

// Comment list under the page for panes too narrow for the column: nothing covers the text.
const CommentDock: React.FC<CommentDockProps> = ({
  highlights,
  activeId,
  editingId,
  pulse,
  onActivate,
  onPick,
  onStartEdit,
  onSave,
  onCancel,
  onDraftChange,
  onDelete,
}) => {
  const exitRef = useExitFade<HTMLDivElement>(undefined, DOCK_EXIT);
  const listRef = useRef<HTMLDivElement>(null);
  // top of the page first, like the cards beside a wide page
  const rows = highlights
    .filter((h) => hasComment(h) || h.id === editingId)
    .sort((a, b) => (anchorRects(a.position_data)[0]?.y ?? 0) - (anchorRects(b.position_data)[0]?.y ?? 0));

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (editingId) return;
      if ((e.target as Element).closest('[data-comment-dock],[role="menu"]')) return;
      onActivate(null);
    };
    // preventDefault tells the layout not to close the split view as well
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || editingId || !activeId) return;
      e.preventDefault();
      onActivate(null);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [editingId, activeId, onActivate]);

  // A highlight picked on the page brings its row into view
  useEffect(() => {
    if (!activeId) return;
    listRef.current?.querySelector(`[data-row-id="${CSS.escape(activeId)}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [activeId]);

  return (
    <div
      ref={exitRef}
      data-comment-dock
      className="comment-dock-in mx-2 mb-1 flex shrink-0 flex-col overflow-hidden rounded-2xl"
      style={{
        // a fixed height: a dock that grew with its rows moved the page every time a comment opened or the page turned
        height: 'min(184px, 40%)',
        backgroundColor: 'var(--bg-card)',
        border: '1px solid color-mix(in srgb, var(--fg-primary) 7%, transparent)',
        boxShadow: '0 -6px 24px rgba(0,0,0,0.28)',
      }}
    >
      <div className="flex shrink-0 items-center gap-2 px-3.5 pb-1 pt-2.5 text-[11px] font-medium" style={{ color: 'var(--fg-tertiary)' }}>
        <span>Comments on this page</span>
        <span
          className="rounded-full px-1.5 tabular-nums"
          style={{ backgroundColor: 'color-mix(in srgb, var(--fg-primary) 9%, transparent)', color: 'var(--fg-secondary)' }}
        >
          {rows.length}
        </span>
      </div>

      <div ref={listRef} className="comment-dock-list min-h-0 flex-1 overflow-y-auto px-1.5 pb-1.5">
        {rows.length === 0 && (
          <div className="px-2 py-3 text-xs" style={{ color: 'var(--fg-tertiary)' }}>
            No comments on this page yet. Select text and choose Comment.
          </div>
        )}
        {rows.map((h) =>
          h.id === activeId || h.id === editingId ? (
            <div
              key={h.id}
              data-row-id={h.id}
              className="motion-fade py-0.5"
              onClick={(e) => {
                if (h.id === editingId || (e.target as Element).closest('button,a,textarea,input,[role="menu"]')) return;
                onPick(h.id);
              }}
            >
              <CommentCard
                highlight={h}
                active
                pulseN={pulse.id === h.id ? pulse.n : 0}
                editing={h.id === editingId}
                onActivate={() => onActivate(h.id)}
                onStartEdit={() => onStartEdit(h.id)}
                onSave={(note, linkedNoteId) => onSave(h, note, linkedNoteId)}
                onCancel={() => onCancel(h)}
                onDraftChange={onDraftChange ? (note, linkedNoteId) => onDraftChange(h.id, note, linkedNoteId) : undefined}
                onDelete={() => onDelete(h)}
                onHeight={noHeight}
              />
            </div>
          ) : (
            <DockRow key={h.id} highlight={h} onPick={() => onPick(h.id)} />
          )
        )}
      </div>
    </div>
  );
};

const DockRow: React.FC<{ highlight: Highlight; onPick: () => void }> = ({ highlight, onPick }) => (
  <div
    role="button"
    tabIndex={0}
    data-row-id={highlight.id}
    onClick={onPick}
    onKeyDown={(e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        onPick();
      }
    }}
    className="group flex cursor-pointer gap-2.5 rounded-xl px-2.5 py-2 transition-colors duration-150 hover:bg-[color-mix(in_srgb,var(--fg-primary)_7%,transparent)] focus-visible:bg-[color-mix(in_srgb,var(--fg-primary)_7%,transparent)] focus-visible:outline-none"
  >
    <span aria-hidden className="mt-0.5 w-[3px] shrink-0 self-stretch rounded-full" style={{ backgroundColor: highlightAccent(highlight), opacity: 0.85 }} />
    <div className="min-w-0 flex-1">
      <div className="truncate text-[11px]" style={{ color: 'var(--fg-tertiary)' }}>
        {highlight.content ?? (isFigure(highlight) ? 'Figure' : null)}
      </div>
      <div
        className="mt-0.5 line-clamp-2 break-words text-[13px] leading-snug"
        style={{ color: highlight.note ? 'var(--fg-primary)' : 'var(--fg-tertiary)' }}
      >
        {highlight.note || 'No comment'}
      </div>
    </div>
    <div className="flex shrink-0 flex-col items-end gap-1 text-[10px]" style={{ color: 'var(--fg-tertiary)' }}>
      <span className="whitespace-nowrap">{formatCommentTime(highlight.created_at)}</span>
      {highlight.linked_note_id && <Link2 size={11} style={{ color: 'var(--info)' }} aria-label="Linked note" />}
    </div>
  </div>
);

export default CommentDock;

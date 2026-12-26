import React, { useEffect, useRef, useState } from 'react';
import { Link2, Ellipsis, Pencil, Trash } from 'lucide-react';
import type { Highlight } from '@/types';
import type { CommentDraft } from '@/hooks/useHighlights';
import { useNoteTitles } from '@/hooks/useNoteTitles';
import { useToast } from '@/contexts/ToastContext';
import { highlightAccent } from '@/lib/highlightAccent';
import { isFigure } from '@/lib/comments';
import { formatCommentTime } from '@/lib/formatCommentTime';
import AnchoredMenu from '@/components/layout/sidebar/AnchoredMenu';
import { FOCUS_RING_CLASS } from '@/constants/sidebar';
import HighlightColorRow from './HighlightColorRow';
import NoteLinkPicker from './NoteLinkPicker';

interface CommentCardProps {
  highlight: Highlight;
  active: boolean;
  pulseN: number; // changes each time the anchor on the page is clicked
  editing: boolean;
  onActivate: () => void;
  onStartEdit: () => void;
  onSave: (note: string, linkedNoteId: string | undefined) => Promise<void>;
  onCancel: () => void;
  onDraftChange?: (note: string, linkedNoteId: string | undefined) => void;
  /** What was typed before the card moved to another place. */
  draft?: CommentDraft;
  onDelete: () => void;
  onColor: (color: string) => void;
  /** The other session it was made in. */
  source?: string;
  onOpenNote: (noteId: string, title: string) => void;
  onHeight: (id: string, height: number) => void;
}

const QUOTE_MAX = 90;

const CommentCard: React.FC<CommentCardProps> = ({
  highlight,
  active,
  pulseN,
  editing,
  onActivate,
  onStartEdit,
  onSave,
  onCancel,
  onDraftChange,
  draft,
  onDelete,
  onColor,
  source,
  onOpenNote,
  onHeight,
}) => {
  const toast = useToast();
  const rootRef = useRef<HTMLDivElement>(null);
  const [note, setNote] = useState((editing ? draft?.note : undefined) ?? highlight.note ?? '');
  const [linkedNoteId, setLinkedNoteId] = useState(editing && draft ? draft.linkedNoteId : highlight.linked_note_id);
  const [saving, setSaving] = useState(false);
  const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);

  useEffect(() => {
    if (!editing) {
      setNote(highlight.note ?? '');
      setLinkedNoteId(highlight.linked_note_id);
    }
  }, [editing, highlight.note, highlight.linked_note_id]);

  useEffect(() => {
    if (editing) {
      onDraftChange?.(note, linkedNoteId);
    }
  }, [editing, note, linkedNoteId, onDraftChange]);

  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const report = () => onHeight(highlight.id, el.offsetHeight);
    const observer = new ResizeObserver(report);
    observer.observe(el);
    report();
    return () => observer.disconnect();
  }, [onHeight, highlight.id]);

  useEffect(() => {
    if (pulseN === 0) return;
    rootRef.current?.animate(
      [
        { boxShadow: '0 0 0 0 var(--info)', transform: 'scale(1)' },
        { boxShadow: '0 0 0 3px var(--info)', transform: 'scale(1.03)' },
        { boxShadow: '0 0 0 0 transparent', transform: 'scale(1)' },
      ],
      { duration: 600, easing: 'ease-out' }
    );
  }, [pulseN]);

  useEffect(() => {
    if (!active || editing) setMenuAnchor(null);
  }, [active, editing]);

  const save = async () => {
    setSaving(true);
    try {
      await onSave(note.trim(), linkedNoteId);
    } catch (err) {
      console.error('Failed to save note:', err);
      toast.error(`Failed to save note: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setSaving(false);
    }
  };

  const quote = highlight.content
    ? highlight.content.length > QUOTE_MAX
      ? `${highlight.content.slice(0, QUOTE_MAX)}...`
      : highlight.content
    : isFigure(highlight)
      ? 'Figure'
      : null;
  const accent = highlightAccent(highlight);

  return (
    <div
      ref={rootRef}
      data-comment-card
      onMouseDown={onActivate}
      style={{
        padding: '10px 12px',
        backgroundColor: active || editing ? 'var(--bg-active)' : 'var(--bg-card)',
        border: `1px solid ${editing ? 'color-mix(in srgb, var(--fg-secondary) 35%, transparent)' : 'transparent'}`,
        borderRadius: 12,
        boxShadow: active || editing ? '0 4px 14px rgba(0,0,0,0.45)' : 'none',
        color: active || editing ? 'var(--fg-primary)' : 'var(--fg-secondary)',
        fontSize: 13,
        lineHeight: 1.5,
        transition: 'background-color 120ms ease-out, border-color 120ms ease-out, box-shadow 120ms ease-out, color 120ms ease-out',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', minHeight: 24, marginBottom: 4 }}>
        <span className="min-w-0 truncate" style={{ fontSize: 11, color: 'var(--fg-tertiary)' }}>
          {formatCommentTime(highlight.created_at)}
          {source && ` · ${source}`}
        </span>
        {active && !editing && (
          <div style={{ display: 'flex', gap: 2 }}>
            <CardButton onClick={onStartEdit} icon title="Edit"><Pencil size={12} strokeWidth={1.75} /></CardButton>
            <CardButton
              onClick={(e) => setMenuAnchor(menuAnchor ? null : e.currentTarget)}
              icon
              title="More actions"
              hasPopup
              expanded={menuAnchor !== null}
            >
              <Ellipsis size={12} strokeWidth={1.75} />
            </CardButton>
            {menuAnchor && (
              <AnchoredMenu anchor={menuAnchor} onClose={() => setMenuAnchor(null)}>
                <HighlightColorRow
                  highlight={highlight}
                  onPick={(color) => {
                    setMenuAnchor(null);
                    onColor(color);
                  }}
                />
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuAnchor(null);
                    onDelete();
                  }}
                  className={`w-full px-3 py-1.5 text-left text-xs flex items-center gap-2 whitespace-nowrap ${FOCUS_RING_CLASS}`}
                  style={{ color: 'var(--danger)' }}
                >
                  <Trash size={12} strokeWidth={1.75} />
                  <span>Delete</span>
                </button>
              </AnchoredMenu>
            )}
          </div>
        )}
      </div>

      {quote && (
        <div style={{ display: 'flex', gap: 6, fontSize: 11, lineHeight: 1.4, color: 'var(--fg-secondary)', marginBottom: 6 }}>
          <span
            aria-hidden
            style={{ flexShrink: 0, width: 6, height: 6, marginTop: 4, borderRadius: '50%', background: accent }}
          />
          <span>{quote}</span>
        </div>
      )}

      {editing ? (
        <>
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                e.preventDefault();
                save();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                onCancel();
              }
            }}
            placeholder="Comment... (Ctrl+Enter to save, Esc to cancel)"
            autoFocus
            rows={3}
            style={{
              width: '100%',
              resize: 'vertical',
              padding: '6px 8px',
              fontSize: 13,
              border: '1px solid var(--border)',
              borderRadius: 4,
              backgroundColor: 'var(--bg-primary)',
              color: 'var(--fg-primary)',
              marginBottom: 8,
            }}
          />
          <NoteLinkPicker linkedNoteId={linkedNoteId} onChange={setLinkedNoteId} />
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6, marginTop: 8 }}>
            <CardButton onClick={onCancel} disabled={saving}>Cancel</CardButton>
            <CardButton onClick={save} disabled={saving} primary>{saving ? 'Saving...' : 'Save'}</CardButton>
          </div>
        </>
      ) : (
        <>
          {highlight.note ? (
            <div style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{highlight.note}</div>
          ) : (
            <div style={{ color: 'var(--fg-tertiary)' }}>No comment</div>
          )}
          {highlight.linked_note_id && <LinkedNote id={highlight.linked_note_id} onOpen={onOpenNote} />}
        </>
      )}
    </div>
  );
};

/** Nothing until the title is known, or when the note is gone. */
const LinkedNote: React.FC<{ id: string; onOpen: (noteId: string, title: string) => void }> = ({ id, onOpen }) => {
  const title = useNoteTitles([id]).get(id);
  return title ? (
    <button
      type="button"
      onClick={() => onOpen(id, title)}
      data-tooltip="Open note"
      className={`mt-1.5 flex max-w-full items-center gap-1 rounded text-[11px] hover:underline ${FOCUS_RING_CLASS}`}
      style={{ color: 'var(--info-text)' }}
    >
      <Link2 size={11} className="shrink-0" />
      <span className="truncate">{title}</span>
    </button>
  ) : null;
};

interface CardButtonProps {
  onClick: (e: React.MouseEvent<HTMLButtonElement>) => void;
  disabled?: boolean;
  primary?: boolean;
  icon?: boolean;
  title?: string;
  hasPopup?: boolean;
  expanded?: boolean;
  children: React.ReactNode;
}

const CardButton: React.FC<CardButtonProps> = ({
  onClick,
  disabled,
  primary,
  icon,
  title,
  hasPopup,
  expanded,
  children,
}) => (
  <button
    type="button"
    data-tooltip={title}
    aria-label={icon ? title : undefined}
    aria-haspopup={hasPopup ? 'menu' : undefined}
    aria-expanded={hasPopup ? expanded : undefined}
    disabled={disabled}
    onClick={(e) => {
      e.stopPropagation();
      onClick(e);
    }}
    className={`transition-colors ${
      disabled ? '' : primary ? 'hover:brightness-110' : 'hover:bg-[color-mix(in_srgb,var(--fg-primary)_10%,transparent)]'
    }`}
    style={{
      display: 'inline-flex',
      alignItems: 'center',
      height: 24,
      padding: icon ? '0 6px' : '0 10px',
      fontSize: 12,
      border: primary || icon ? 'none' : '1px solid var(--border)',
      borderRadius: 4,
      cursor: disabled ? 'default' : 'pointer',
      // No inline transparent: it would override the hover class.
      background: primary ? 'var(--accent)' : undefined,
      color: primary ? 'white' : 'var(--fg-secondary)',
      opacity: disabled ? 0.6 : 1,
    }}
  >
    {children}
  </button>
);

export default CommentCard;

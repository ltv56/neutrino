import React, { useState } from 'react';
import { BookOpen, FileText, Highlighter, Trash2, Undo2 } from 'lucide-react';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { FOCUS_RING_CLASS } from '@/constants/sidebar';
import { useToast } from '@/contexts/ToastContext';
import { setPendingPulse } from '@/lib/pendingPulse';
import { daysLeft, deletedLabel } from '@/lib/trash';
import { noteService } from '@/services/notes';
import { trashService, type TrashItem } from '@/services/trash';
import { useTrashItems } from './useTrashItems';

const BUTTON_CLASS = `h-6 px-2 shrink-0 rounded-md text-xs border border-[var(--border)] bg-[var(--bg-secondary)] hover:bg-[var(--bg-active)] transition-colors ${FOCUS_RING_CLASS}`;
const BACKUP_NOTE = 'Older backups may still contain';

const FILTERS = [
  { value: 'all', label: 'All' },
  { value: 'document', label: 'Documents' },
  { value: 'note', label: 'Notes' },
  { value: 'highlight', label: 'Highlights' },
] as const;

type Filter = (typeof FILTERS)[number]['value'];

type Pending = { kind: 'one'; item: TrashItem } | { kind: 'all'; count: number; withFiles: boolean };

const KINDS = {
  document: { icon: BookOpen, label: 'Document' },
  note: { icon: FileText, label: 'Note' },
  highlight: { icon: Highlighter, label: 'Highlight' },
} as const;

const deleteForeverMessage = ({ kind, title }: TrashItem): string =>
  kind === 'document'
    ? `"${title}", its PDF file, highlights and comments will be permanently deleted. ${BACKUP_NOTE} the highlights.`
    : `"${title}" will be permanently deleted. ${BACKUP_NOTE} it.`;

const daysLeftLabel = (days: number): string => `${days} ${days === 1 ? 'day' : 'days'} left`;
const itemsLabel = (count: number): string => `${count} ${count === 1 ? 'item' : 'items'}`;

const openHighlight = ({ id, document_id: documentId, document_title: title, page }: TrashItem): void => {
  if (!documentId) return;
  // for a viewer that has to mount first; the event below reaches one already there
  setPendingPulse(documentId, id);
  window.dispatchEvent(new CustomEvent('workspace:open-document', { detail: { documentId, title, page, reuse: true } }));
  setTimeout(() => {
    window.dispatchEvent(new CustomEvent('pdf:jump-to-page', { detail: { documentId, page, highlightId: id } }));
  }, 0);
};

const TrashTab: React.FC = () => {
  const { items, keepDays, error } = useTrashItems();
  const [pending, setPending] = useState<Pending | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const toast = useToast();
  const now = new Date();

  const fail = (what: string, err: unknown): void => {
    console.error(`${what}:`, err);
    toast.error(`${what}: ${err instanceof Error ? err.message : String(err)}`);
  };

  const restore = async (item: TrashItem): Promise<void> => {
    try {
      if (item.kind === 'document') {
        await trashService.restoreDocument(item.id);
        toast.success('Restored', 6000, {
          label: 'Open',
          onClick: () =>
            window.dispatchEvent(
              new CustomEvent('workspace:open-document', { detail: { documentId: item.id, title: item.title, reuse: true } })
            ),
        });
        return;
      }
      if (item.kind === 'highlight') {
        await trashService.restoreHighlight(item.id);
        toast.success('Restored', 6000, { label: 'Open', onClick: () => openHighlight(item) });
        return;
      }
      await trashService.restore(item.id);
      // The title changes when another note took it in the meantime.
      const note = await noteService.getById(item.id).catch(() => null);
      toast.success('Restored', 6000, {
        label: 'Open',
        onClick: () =>
          window.dispatchEvent(
            new CustomEvent('workspace:open-note', { detail: { noteId: item.id, title: note?.title ?? item.title } })
          ),
      });
    } catch (err) {
      fail(`Failed to restore ${item.kind}`, err);
    }
  };

  const confirm = async (): Promise<void> => {
    if (!pending) return;
    const target = pending;
    setPending(null);
    try {
      if (target.kind === 'one') await trashService.deleteForever(target.item.id);
      else await trashService.empty();
    } catch (err) {
      fail('Failed to delete', err);
    }
  };

  const count = items?.length ?? 0;
  const shown = items?.filter((item) => filter === 'all' || item.kind === filter) ?? [];
  const kept = keepDays === null ? 'kept until you delete them' : `removed after ${keepDays} days`;

  return (
    <div className="h-full flex flex-col overflow-hidden">
      <div
        className="shrink-0 px-5 py-3 flex flex-wrap items-center justify-between gap-2.5"
        style={{ borderBottom: '1px solid var(--border-light)' }}
      >
        <div className="flex items-baseline gap-2">
          <h1 className="text-[15px] font-semibold" style={{ color: 'var(--fg-primary)' }}>
            Trash
          </h1>
          {count > 0 && (
            <span className="text-xs tabular-nums" style={{ color: 'var(--fg-tertiary)' }}>
              {itemsLabel(count)} · {kept}
            </span>
          )}
        </div>
        {count > 0 && (
          <div className="flex items-center gap-2.5">
            <div
              role="group"
              aria-label="Show"
              className="inline-flex rounded-md p-0.5 border border-[var(--border)] bg-[var(--bg-secondary)]"
            >
              {FILTERS.map(({ value, label }) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={filter === value}
                  onClick={() => setFilter(value)}
                  className={`h-5 px-2 rounded text-xs transition-colors ${filter === value ? 'bg-[var(--bg-active)] text-[var(--fg-primary)]' : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-tertiary)]'} ${FOCUS_RING_CLASS}`}
                >
                  {label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setPending({ kind: 'all', count, withFiles: items?.some((item) => item.kind === 'document') ?? false })}
              className={BUTTON_CLASS}
              style={{ color: 'var(--danger)' }}
            >
              Empty Trash
            </button>
          </div>
        )}
      </div>

      <div className="@container flex-1 overflow-auto px-3">
        {error && (
          <div className="px-2 py-2 text-xs" style={{ color: 'var(--danger)' }}>
            Could not load Trash: {error}
          </div>
        )}
        {items && count === 0 && (
          <div className="py-12 text-center text-xs" style={{ color: 'var(--fg-tertiary)' }}>
            <div>Trash is empty</div>
            <div className="mt-1">
              {keepDays === null ? 'Deleted items stay here until you remove them.' : `Deleted items stay here for ${keepDays} days.`}
            </div>
          </div>
        )}
        {count > 0 && shown.length === 0 && (
          <div className="py-12 text-center text-xs" style={{ color: 'var(--fg-tertiary)' }}>
            No {filter}s in Trash
          </div>
        )}
        {shown.length > 0 && (
          <table className="w-full table-fixed border-collapse text-left">
            <thead>
              <tr
                className="text-xs"
                style={{ borderBottom: '1px solid var(--border-light)', color: 'var(--fg-tertiary)' }}
              >
                <th className="py-2 pl-2 pr-4 font-medium">Name</th>
                <th className="hidden @min-[640px]:table-cell py-2 px-3 w-[22%] font-medium">Session</th>
                <th className="hidden @min-[480px]:table-cell py-2 px-3 w-28 font-medium">Deleted</th>
                <th className="w-20" aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {shown.map((item) => (
                <tr
                  key={item.id}
                  className="group transition-colors hover:bg-[var(--bg-active)]"
                  style={{ borderBottom: '1px solid var(--border-light)' }}
                >
                  <td className="py-2 pl-2 pr-4">
                    <div className="flex items-start gap-2">
                      {React.createElement(KINDS[item.kind].icon, {
                        size: 14,
                        strokeWidth: 1.75,
                        'aria-label': KINDS[item.kind].label,
                        className: 'mt-0.5 shrink-0 text-[var(--fg-tertiary)]',
                      })}
                      <div className="min-w-0">
                        <div className="truncate text-[13px] text-[var(--fg-primary)]">{item.title}</div>
                        {item.kind === 'highlight' && (
                          <div className="truncate text-xs text-[var(--fg-tertiary)]">
                            {item.document_title} · p. {item.page}
                          </div>
                        )}
                      </div>
                    </div>
                  </td>
                  <td className="hidden @min-[640px]:table-cell py-2 px-3 truncate text-xs" style={{ color: 'var(--fg-secondary)' }}>
                    {item.session_title ?? '—'}
                  </td>
                  <td
                    className="hidden @min-[480px]:table-cell py-2 px-3 text-xs tabular-nums whitespace-nowrap"
                    style={{ color: 'var(--fg-tertiary)' }}
                    data-tooltip={keepDays === null ? undefined : daysLeftLabel(daysLeft(item.deleted_at, keepDays, now))}
                  >
                    {deletedLabel(item.deleted_at, now)}
                  </td>
                  <td className="py-1 pr-2">
                    <div className="flex justify-end gap-1.5 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100">
                      <button
                        type="button"
                        aria-label={`Restore ${item.title}`}
                        data-tooltip="Restore"
                        onClick={() => void restore(item)}
                        className={`w-6 h-6 inline-grid place-items-center rounded-md text-[var(--fg-tertiary)] hover:text-[var(--fg-primary)] hover:bg-[var(--bg-popup-hover)] transition-colors ${FOCUS_RING_CLASS}`}
                      >
                        <Undo2 size={14} strokeWidth={1.75} />
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete ${item.title} permanently`}
                        data-tooltip="Delete permanently"
                        onClick={() => setPending({ kind: 'one', item })}
                        className={`w-6 h-6 inline-grid place-items-center rounded-md text-[var(--fg-tertiary)] hover:text-[var(--danger)] hover:bg-[var(--danger-bg)] transition-colors ${FOCUS_RING_CLASS}`}
                      >
                        <Trash2 size={14} strokeWidth={1.75} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <ConfirmDialog
        isOpen={pending !== null}
        title={pending?.kind === 'all' ? 'Empty Trash?' : 'Delete permanently?'}
        message={
          pending?.kind === 'one'
            ? deleteForeverMessage(pending.item)
            : pending
              ? `${itemsLabel(pending.count)} will be permanently deleted${pending.withFiles ? ', PDF files included' : ''}. ${BACKUP_NOTE} them.`
              : ''
        }
        confirmLabel={pending?.kind === 'all' ? 'Empty Trash' : 'Delete'}
        onConfirm={() => void confirm()}
        onCancel={() => setPending(null)}
        variant="danger"
      />
    </div>
  );
};

export default TrashTab;

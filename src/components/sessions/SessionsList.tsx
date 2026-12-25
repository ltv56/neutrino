import React, { useEffect, useMemo, useState } from 'react';
import { Check, Ellipsis, FileDown, Pencil, Trash, Layers } from 'lucide-react';
import { ExportDialog } from '@/components/export/ExportDialog';
import AnchoredMenu from '@/components/layout/sidebar/AnchoredMenu';
import { FOCUS_RING_CLASS } from '@/constants/sidebar';
import { useSessionsContext } from '@/hooks';
import { useToast } from '@/contexts/ToastContext';
import { documentService, noteService } from '@/services';
import { matchesFilter } from '@/lib/sidebarFilter';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import type { ResearchSession } from '@/types';

interface SessionsListProps {
  sessions?: ResearchSession[];
  query?: string;
  onSelectSession?: (session: ResearchSession) => void;
  onEditSession?: (session: ResearchSession) => void;
  onDeleteSession?: (sessionId: string) => void;
  showActions?: boolean;
}

const formatUpdated = (iso: string): string => {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
};

export const SessionsList: React.FC<SessionsListProps> = ({
  sessions: propSessions,
  query = '',
  onSelectSession,
  onEditSession,
  onDeleteSession,
  showActions = true,
}) => {
  const { sessions: contextSessions, currentSession, selectSession, deleteSession, refetch } = useSessionsContext();
  const toast = useToast();
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const [menuState, setMenuState] = useState<{ anchor: HTMLElement; session: ResearchSession } | null>(null);
  const [exporting, setExporting] = useState<ResearchSession | null>(null);
  const [counts, setCounts] = useState<Record<string, { papers: number; notes: number }>>({});

  const sessions = propSessions ?? contextSessions;

  const visibleSessions = useMemo(() => {
    return [...sessions]
      .filter((s) => matchesFilter(`${s.title} ${s.goal ?? ''}`, query))
      .sort((a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime());
  }, [sessions, query]);

  useEffect(() => {
    let stale = false;
    const loadCounts = async () => {
      const entries = await Promise.all(
        sessions.map(async (s) => {
          try {
            const [docs, notes] = await Promise.all([
              documentService.getBySession(s.id),
              noteService.getAll(s.id),
            ]);
            return [s.id, { papers: docs.length, notes: notes.length }] as const;
          } catch {
            return [s.id, { papers: 0, notes: 0 }] as const;
          }
        })
      );
      if (!stale) setCounts(Object.fromEntries(entries));
    };
    if (sessions.length > 0) void loadCounts();
    return () => {
      stale = true;
    };
  }, [sessions]);

  const handleSelect = (session: ResearchSession) => {
    selectSession(session);
    onSelectSession?.(session);
  };

  const handleDelete = (sessionId: string) => {
    if (onDeleteSession) {
      onDeleteSession(sessionId);
      return;
    }
    setPendingDeleteId(sessionId);
  };

  const confirmDelete = async () => {
    const sessionId = pendingDeleteId;
    setPendingDeleteId(null);
    if (!sessionId) return;
    try {
      await deleteSession(sessionId);
      if (currentSession?.id === sessionId) {
        const otherSession = sessions.find((s) => s.id !== sessionId);
        selectSession(otherSession ?? null);
      }
      window.dispatchEvent(new Event('session:documents-changed'));
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      toast.error(`Failed to delete session: ${msg}`);
    } finally {
      await refetch();
    }
  };

  if (sessions.length === 0) {
    return (
      <div className="py-16 text-center space-y-2">
        <Layers size={36} strokeWidth={1.5} className="mx-auto" style={{ color: 'var(--fg-tertiary)' }} />
        <p className="text-sm font-medium" style={{ color: 'var(--fg-primary)' }}>
          No sessions yet
        </p>
        <p className="text-xs" style={{ color: 'var(--fg-tertiary)' }}>
          Create your first research session to group papers and notes.
        </p>
      </div>
    );
  }

  if (visibleSessions.length === 0) {
    return (
      <div className="py-12 text-center text-sm" style={{ color: 'var(--fg-secondary)' }}>
        No sessions match “{query}”.
      </div>
    );
  }

  return (
    <>
      <table className="w-full border-collapse text-left">
        <thead>
          <tr className="text-xs" style={{ borderBottom: '1px solid var(--border)', color: 'var(--fg-tertiary)' }}>
            <th className="py-2 pr-4 font-medium">Session</th>
            <th className="py-2 px-3 w-24 font-medium">Papers</th>
            <th className="py-2 px-3 w-24 font-medium">Notes</th>
            <th className="py-2 px-3 w-32 font-medium">Updated</th>
            {showActions && <th className="py-2 pl-2 w-10" aria-label="Actions" />}
          </tr>
        </thead>
        <tbody>
          {visibleSessions.map((session) => {
            const isCurrent = currentSession?.id === session.id;
            const c = counts[session.id];
            return (
              <tr
                key={session.id}
                onClick={() => handleSelect(session)}
                className="group cursor-pointer transition-colors hover:bg-[var(--bg-secondary)]"
                style={{ borderBottom: '1px solid var(--border-light)' }}
              >
                <td className="py-2 pl-2 pr-4">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      aria-hidden="true"
                      className="w-1.5 h-1.5 rounded-full shrink-0"
                      style={{
                        backgroundColor: isCurrent ? 'var(--accent-glyph)' : 'transparent',
                        border: isCurrent ? 'none' : '1px solid var(--border)',
                      }}
                    />
                    <span className="text-[13px] font-medium truncate" style={{ color: 'var(--fg-primary)' }}>
                      {session.title}
                    </span>
                    {isCurrent && (
                      <span
                        className="px-1.5 py-0.5 text-[10px] font-medium rounded-full shrink-0"
                        style={{
                          backgroundColor: 'color-mix(in srgb, var(--accent-glyph) 14%, transparent)',
                          color: 'var(--accent-glyph)',
                        }}
                      >
                        Current
                      </span>
                    )}
                  </div>
                  {session.goal && (
                    <p className="text-xs mt-0.5 pl-3.5 line-clamp-1" style={{ color: 'var(--fg-secondary)' }}>
                      {session.goal}
                    </p>
                  )}
                </td>
                <td className="py-2 px-3 text-xs tabular-nums" style={{ color: 'var(--fg-secondary)' }}>
                  {c ? c.papers : '—'}
                </td>
                <td className="py-2 px-3 text-xs tabular-nums" style={{ color: 'var(--fg-secondary)' }}>
                  {c ? c.notes : '—'}
                </td>
                <td className="py-2 px-3 text-xs tabular-nums whitespace-nowrap" style={{ color: 'var(--fg-tertiary)' }}>
                  {formatUpdated(session.updated_at)}
                </td>
                {showActions && onEditSession && (
                  <td className="py-2 pl-2 pr-2 text-right" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      aria-label={`Actions for ${session.title}`}
                      aria-haspopup="menu"
                      aria-expanded={menuState?.session.id === session.id}
                      onClick={(e) =>
                        setMenuState(menuState?.session.id === session.id ? null : { anchor: e.currentTarget, session })
                      }
                      className={`w-6 h-6 inline-grid place-items-center rounded text-[var(--fg-tertiary)] hover:text-[var(--fg-primary)] hover:bg-[var(--bg-active)] transition-colors ${FOCUS_RING_CLASS}`}
                    >
                      <Ellipsis size={14} strokeWidth={1.75} />
                    </button>
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>

      {menuState && (
        <AnchoredMenu anchor={menuState.anchor} onClose={() => setMenuState(null)}>
          {currentSession?.id !== menuState.session.id && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                const target = menuState.session;
                setMenuState(null);
                handleSelect(target);
              }}
              className={`w-full px-2.5 py-1.5 rounded-md text-left text-[13px] font-normal flex items-center gap-2.5 whitespace-nowrap transition-colors ${FOCUS_RING_CLASS}`}
              style={{ color: 'var(--fg-primary)' }}
            >
              <Check size={14} strokeWidth={1.65} style={{ color: 'var(--fg-secondary)' }} />
              <span>Switch to session</span>
            </button>
          )}
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              const target = menuState.session;
              setMenuState(null);
              onEditSession?.(target);
            }}
            className={`w-full px-2.5 py-1.5 rounded-md text-left text-[13px] font-normal flex items-center gap-2.5 whitespace-nowrap transition-colors ${FOCUS_RING_CLASS}`}
            style={{ color: 'var(--fg-primary)' }}
          >
            <Pencil size={14} strokeWidth={1.65} style={{ color: 'var(--fg-secondary)' }} />
            <span>Edit</span>
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setExporting(menuState.session);
              setMenuState(null);
            }}
            className={`w-full px-2.5 py-1.5 rounded-md text-left text-[13px] font-normal flex items-center gap-2.5 whitespace-nowrap transition-colors ${FOCUS_RING_CLASS}`}
            style={{ color: 'var(--fg-primary)' }}
          >
            <FileDown size={14} strokeWidth={1.65} style={{ color: 'var(--fg-secondary)' }} />
            <span>Export session…</span>
          </button>
          {menuState.session.title !== 'Quick Notes' && (
            <>
              <div className="my-1" style={{ borderTop: '1px solid var(--border-light)' }} />
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const id = menuState.session.id;
                  setMenuState(null);
                  handleDelete(id);
                }}
                className={`w-full px-2.5 py-1.5 rounded-md text-left text-[13px] font-normal hover:bg-[var(--danger-bg)] flex items-center gap-2.5 whitespace-nowrap transition-colors ${FOCUS_RING_CLASS}`}
                style={{ color: 'var(--danger)' }}
              >
                <Trash size={14} strokeWidth={1.65} />
                <span>Delete</span>
              </button>
            </>
          )}
        </AnchoredMenu>
      )}

      {exporting && <ExportDialog session={exporting} onClose={() => setExporting(null)} />}

      <ConfirmDialog
        isOpen={pendingDeleteId !== null}
        title="Delete session"
        message="Delete this session? Its notes move to Quick Notes. This cannot be undone."
        confirmLabel="Delete"
        onConfirm={confirmDelete}
        onCancel={() => setPendingDeleteId(null)}
        variant="danger"
      />
    </>
  );
};

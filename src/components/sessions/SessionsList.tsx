import React, { useMemo, useState } from 'react';
import { Pencil, Trash, Layers } from 'lucide-react';
import { useSessionsContext } from '@/hooks';
import Tooltip from '@/components/common/Tooltip';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import type { ResearchSession } from '@/types';

interface SessionsListProps {
  sessions?: ResearchSession[]; // Optional: override sessions from context
  onSelectSession?: (session: ResearchSession) => void;
  onEditSession?: (session: ResearchSession) => void;
  onDeleteSession?: (sessionId: string) => void;
  showActions?: boolean;
}

export const SessionsList: React.FC<SessionsListProps> = ({
  sessions: sessionsProp,
  onSelectSession,
  onEditSession,
  onDeleteSession,
  showActions = true,
}) => {
  const { sessions: sessionsFromContext, currentSession, selectSession, deleteSession } = useSessionsContext();

  // Use prop sessions if provided, otherwise use context sessions
  const sessions = sessionsProp || sessionsFromContext;

  // Sort sessions by updated_at (newest first)
  const sortedSessions = useMemo(() => {
    return [...sessions].sort((a, b) =>
      new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime()
    );
  }, [sessions]);

  const handleSelectSession = (session: ResearchSession) => {
    if (onSelectSession) {
      onSelectSession(session);
    } else {
      selectSession(session);
    }
  };

  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);

  const handleDelete = (sessionId: string) => {
    setPendingDeleteId(sessionId);
  };

  const confirmDelete = async () => {
    const sessionId = pendingDeleteId;
    setPendingDeleteId(null);
    if (!sessionId) return;
    if (onDeleteSession) {
      onDeleteSession(sessionId);
      return;
    }
    // If deleting current session, switch to another one first
    if (currentSession?.id === sessionId) {
      const otherSession = sortedSessions.find((s) => s.id !== sessionId);
      selectSession(otherSession ?? null);
    }
    await deleteSession(sessionId);
  };

  const deleteDialog = (
    <ConfirmDialog
      isOpen={pendingDeleteId !== null}
      title="Delete session"
      message="Delete this session? This cannot be undone."
      confirmLabel="Delete"
      onConfirm={confirmDelete}
      onCancel={() => setPendingDeleteId(null)}
    />
  );

  const handleEdit = (session: ResearchSession) => {
    if (onEditSession) {
      onEditSession(session);
    }
  };

  if (sortedSessions.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center h-full py-12">
        <Layers size={64} strokeWidth={1.75} style={{ color: 'var(--fg-tertiary)', marginBottom: '16px' }} />
        <p className="text-lg font-medium" style={{ color: 'var(--fg-secondary)' }}>
          No sessions yet
        </p>
        <p className="text-sm mt-2" style={{ color: 'var(--fg-tertiary)' }}>
          Create your first research session to get started
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {sortedSessions.map((session) => (
        <div
          key={session.id}
          className="rounded-lg p-4 transition-all hover:bg-[var(--bg-tertiary)] cursor-pointer"
          style={{
            backgroundColor: currentSession?.id === session.id ? 'var(--bg-secondary)' : 'transparent',
            border: `1px solid ${
              currentSession?.id === session.id ? 'var(--fg-tertiary)' : 'var(--border)'
            }`,
          }}
          onClick={() => handleSelectSession(session)}
        >
          <div className="flex items-start justify-between gap-4">
            {/* Left: Session Info */}
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 mb-1">
                <h3
                  className="text-base font-semibold truncate"
                  style={{ color: 'var(--fg-primary)' }}
                >
                  {session.title}
                </h3>
                {currentSession?.id === session.id && (
                  <span
                    className="px-2 py-0.5 text-xs font-medium rounded shrink-0"
                    style={{
                      backgroundColor: 'var(--bg-active)',
                      color: 'var(--fg-primary)',
                    }}
                  >
                    Current
                  </span>
                )}
              </div>

              {/* Session Goal */}
              {session.goal && (
                <p
                  className="text-sm mb-2 line-clamp-1"
                  style={{ color: 'var(--fg-secondary)' }}
                >
                  {session.goal}
                </p>
              )}

              {/* Session Meta */}
              <div className="flex items-center gap-3 text-xs" style={{ color: 'var(--fg-tertiary)' }}>
                <span>Phase: {session.phase}</span>
                <span>•</span>
                <span>Updated {new Date(session.updated_at).toLocaleDateString()}</span>
              </div>
            </div>

            {/* Right: Actions */}
            {showActions && onEditSession && (
              <div className="flex items-center gap-1 shrink-0">
                <Tooltip content="Edit">
                  <button
                    aria-label="Edit"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleEdit(session);
                    }}
                    className="p-1.5 rounded hover:bg-[var(--bg-active)] transition-colors"
                  >
                    <Pencil size={14} strokeWidth={1.75} style={{ color: 'var(--fg-secondary)' }} />
                  </button>
                </Tooltip>
                <Tooltip content="Delete">
                  <button
                    aria-label="Delete"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDelete(session.id);
                    }}
                    className="p-1.5 rounded hover:bg-red-500/20 transition-colors"
                  >
                    <Trash size={14} strokeWidth={1.75} style={{ color: 'var(--fg-secondary)' }} />
                  </button>
                </Tooltip>
              </div>
            )}
          </div>
        </div>
      ))}
      {deleteDialog}
    </div>
  );
};
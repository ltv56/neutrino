import React, { useState } from 'react';
import { Plus, Search, X } from 'lucide-react';
import { useSessionsContext } from '@/hooks';
import { SessionForm } from '@/components/sessions/SessionForm';
import { SessionsList } from '@/components/sessions/SessionsList';
import { FOCUS_RING_CLASS } from '@/constants/sidebar';
import type { ResearchSession } from '@/types';

const SessionsPage: React.FC = () => {
  const { sessions, createSession, updateSession, selectSession } = useSessionsContext();
  const [query, setQuery] = useState('');
  const [showSessionForm, setShowSessionForm] = useState(false);
  const [editingSession, setEditingSession] = useState<ResearchSession | null>(null);

  return (
    <div className="h-full flex flex-col overflow-hidden" style={{ backgroundColor: 'var(--bg-primary)' }}>
      {/* Header matching LibraryTab */}
      <div
        className="shrink-0 px-5 py-3 flex flex-wrap items-center justify-between gap-2.5"
        style={{ borderBottom: '1px solid var(--border-light)' }}
      >
        <div className="flex items-baseline gap-2">
          <h1 className="text-[15px] font-semibold" style={{ color: 'var(--fg-primary)' }}>
            Sessions
          </h1>
          <span className="text-xs tabular-nums" style={{ color: 'var(--fg-tertiary)' }}>
            {sessions.length} {sessions.length === 1 ? 'session' : 'sessions'}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <div className="relative">
            <Search
              size={13}
              strokeWidth={1.75}
              className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2"
              style={{ color: 'var(--fg-tertiary)' }}
            />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter…"
              aria-label="Filter sessions"
              className="h-7 w-40 pl-7 pr-6 text-xs rounded-md"
              style={{
                backgroundColor: 'var(--bg-secondary)',
                border: '1px solid var(--border)',
                color: 'var(--fg-primary)',
              }}
            />
            {query && (
              <button
                type="button"
                aria-label="Clear filter"
                onClick={() => setQuery('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 rounded hover:bg-[var(--bg-active)]"
                style={{ color: 'var(--fg-tertiary)' }}
              >
                <X size={12} strokeWidth={1.75} />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => {
              setEditingSession(null);
              setShowSessionForm(true);
            }}
            className={`h-7 px-2.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 transition-colors bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--on-accent)] whitespace-nowrap ${FOCUS_RING_CLASS}`}
          >
            <Plus size={13} strokeWidth={1.75} />
            <span>New session</span>
          </button>
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-auto px-5 pt-1 pb-3">
        <SessionsList
          query={query}
          onSelectSession={selectSession}
          onEditSession={(session) => {
            setEditingSession(session);
            setShowSessionForm(true);
          }}
          showActions={true}
        />
      </div>

      <SessionForm
        isOpen={showSessionForm}
        onClose={() => {
          setShowSessionForm(false);
          setEditingSession(null);
        }}
        onCreate={async (title, goal) => {
          const newSession = await createSession(title, goal);
          if (newSession) selectSession(newSession);
          return newSession;
        }}
        onUpdate={updateSession}
        editSession={editingSession}
      />
    </div>
  );
};

export default SessionsPage;

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useImportPdf, useSessionsContext } from '@/hooks';
import { documentService, highlightService, noteService } from '@/services';
import { formatAgo, pageCount, recentNotes, recentPapers } from '@/lib/home';
import { isCommentOnly } from '@/lib/comments';
import InboxCard from '@/components/inbox/InboxCard';
import type { Document } from '@/types';
import { INBOX_CHANGED, inboxService } from '@/services/inbox';
import type { Note } from '@/services/notes';

const RELOAD_EVENTS = [
  'vault:reload-documents',
  'session:documents-changed',
  'note-created',
  'note-saved',
  'note-deleted',
  'document-deleted',
  INBOX_CHANGED,
];

interface HomeData {
  current: Document | null;
  highlightCount: number | null;
  papers: Document[];
  notes: Note[];
}

async function loadHome(sessionId?: string): Promise<HomeData> {
  const [documents, notes, waiting] = await Promise.all([
    sessionId ? documentService.getBySession(sessionId) : documentService.getAll(),
    noteService.getAll(sessionId),
    inboxService.list().catch(() => []),
  ]);
  const { current, others } = recentPapers(documents);
  const highlightCount = current
    ? await highlightService
        .getByDocument(current.id)
        .then((all) => all.filter((h) => !isCommentOnly(h)).length)
        .catch(() => null)
    : null;
  return { current, highlightCount, papers: others, notes: recentNotes(notes, waiting) };
}

const openDocument = (document: Document): void => {
  window.dispatchEvent(new CustomEvent('workspace:open-document', {
    detail: { documentId: document.id, title: document.title },
  }));
};

const openNote = (note: Note): void => {
  window.dispatchEvent(new CustomEvent('workspace:open-note', {
    detail: { noteId: note.id, title: note.title },
  }));
};

const SectionTitle: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <h2 className="mb-1.5 text-[11px] font-medium uppercase tracking-wider text-[var(--fg-tertiary)]">
    {children}
  </h2>
);

interface RowProps {
  title: string;
  meta: string;
  onClick: () => void;
}

const Row: React.FC<RowProps> = ({ title, meta, onClick }) => (
  <button
    onClick={onClick}
    className="flex w-full items-baseline justify-between gap-3 rounded px-2 py-1.5 text-left text-sm cursor-pointer transition-colors hover:bg-[var(--bg-active)]"
  >
    <span className="truncate text-[var(--fg-primary)]">{title}</span>
    <span className="shrink-0 text-xs text-[var(--fg-tertiary)]">{meta}</span>
  </button>
);

interface ContinueCardProps {
  document: Document;
  highlightCount: number | null;
}

const ContinueCard: React.FC<ContinueCardProps> = ({ document, highlightCount }) => {
  const total = pageCount(document.metadata);
  const page = document.reading_progress;
  const details = [
    total ? `Page ${page} of ${total}` : `Page ${page}`,
    highlightCount ? `${highlightCount} highlight${highlightCount > 1 ? 's' : ''}` : null,
    `read ${formatAgo(document.updated_at)}`,
  ].filter(Boolean);

  return (
    <button
      onClick={() => openDocument(document)}
      className="block w-full rounded-lg border border-[var(--border)] bg-[var(--bg-card)] p-3 text-left cursor-pointer transition-colors hover:bg-[var(--bg-active)]"
    >
      <span className="block truncate text-sm font-semibold text-[var(--fg-primary)]">{document.title}</span>
      <span className="mt-1 block text-xs text-[var(--fg-secondary)]">{details.join(' · ')}</span>
      {total && (
        <span className="mt-2.5 block h-[3px] overflow-hidden rounded-full bg-[var(--border)]" aria-hidden="true">
          <span
            className="block h-full bg-[var(--accent-glyph)]"
            style={{ width: `${Math.min(100, (page / total) * 100)}%` }}
          />
        </span>
      )}
    </button>
  );
};

interface ActionProps {
  label: string;
  shortcut: string;
  onClick: () => void;
}

const Action: React.FC<ActionProps> = ({ label, shortcut, onClick }) => (
  <button
    onClick={onClick}
    className="flex w-full items-center justify-between gap-3 border-b border-[var(--border)] px-2 py-2 text-left text-sm text-[var(--fg-primary)] cursor-pointer transition-colors hover:bg-[var(--bg-active)]"
  >
    <span>{label}</span>
    <kbd className="shrink-0 rounded border border-[var(--border)] px-1.5 text-[11px] text-[var(--fg-secondary)]">
      {shortcut}
    </kbd>
  </button>
);

const HomeTab: React.FC = () => {
  const { currentSession } = useSessionsContext();
  const importPdf = useImportPdf();
  const [data, setData] = useState<HomeData | null>(null);
  const latestRequest = useRef(0);
  const sessionId = currentSession?.id;

  const reload = useCallback(async () => {
    const request = ++latestRequest.current;
    try {
      const next = await loadHome(sessionId);
      // a slower, older request must not win
      if (request === latestRequest.current) setData(next);
    } catch (error) {
      console.error('[Home] Failed to load:', error);
    }
  }, [sessionId]);

  useEffect(() => {
    void reload();
    RELOAD_EVENTS.forEach((name) => window.addEventListener(name, reload));
    return () => RELOAD_EVENTS.forEach((name) => window.removeEventListener(name, reload));
  }, [reload]);

  const hasRecent = data !== null && (data.current !== null || data.papers.length > 0 || data.notes.length > 0);

  return (
    <div className="@container flex h-full flex-col overflow-y-auto">
      {/* auto margins center it and still let a tall page scroll from the top */}
      <div
        className={`m-auto grid w-full shrink-0 gap-8 px-6 py-8 ${
          hasRecent ? 'max-w-3xl @xl:grid-cols-[1.4fr_1fr]' : 'max-w-sm'
        }`}
      >
        {hasRecent && (
          <div className="min-w-0 space-y-5">
            {data.current && (
              <section>
                <SectionTitle>Continue reading</SectionTitle>
                <ContinueCard document={data.current} highlightCount={data.highlightCount} />
              </section>
            )}
            {data.papers.length > 0 && (
              <section>
                <SectionTitle>Recent papers</SectionTitle>
                {data.papers.map((paper) => (
                  <Row
                    key={paper.id}
                    title={paper.title}
                    meta={
                      paper.reading_progress > 0
                        ? `p. ${paper.reading_progress} · ${formatAgo(paper.updated_at)}`
                        : 'not opened'
                    }
                    onClick={() => openDocument(paper)}
                  />
                ))}
              </section>
            )}
            {data.notes.length > 0 && (
              <section>
                <SectionTitle>Recent notes</SectionTitle>
                {data.notes.map((note) => (
                  <Row
                    key={note.id}
                    title={note.title}
                    meta={`edited ${formatAgo(note.updated_at)}`}
                    onClick={() => openNote(note)}
                  />
                ))}
              </section>
            )}
          </div>
        )}

        <div className="min-w-0 space-y-6">
          <section>
            <SectionTitle>Start</SectionTitle>
            <Action
              label="New note"
              shortcut="Ctrl N"
              onClick={() => window.dispatchEvent(new CustomEvent('workspace:create-note'))}
            />
            <Action label="Import PDF…" shortcut="Ctrl O" onClick={() => void importPdf()} />
            <Action
              label="Search everything"
              shortcut="Ctrl K"
              onClick={() => window.dispatchEvent(new CustomEvent('command-palette:toggle'))}
            />
            <p className="mt-3 px-2 text-xs text-[var(--fg-tertiary)]">
              Drop PDFs anywhere to add them to your library.
            </p>
          </section>
          <InboxCard />
        </div>
      </div>
    </div>
  );
};

export default HomeTab;

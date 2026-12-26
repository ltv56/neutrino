import React from 'react';
import { BookOpen, FilePenLine, FileText, Layers } from 'lucide-react';
import { CommandItem } from './CommandItem';
import { stripMarkdown } from '@/lib/stripMarkdown';
import type { RecentPaletteItem } from '@/lib/commandPalette';
import type { CommandItem as CommandItemType } from './types';
import type { DocumentSearchResult } from '@/services/documents';
import type { PageHit } from '@/services/documentPages';
import type { NoteSearchResult } from '@/services/notes';
import type { ResearchSession } from '@/types';

interface ResultsSectionProps {
  query: string;
  searchText: string;
  recentItems: RecentPaletteItem[];
  suggestions: Array<{ label: string; value: string; description: string }>;
  documents: {
    currentSession: DocumentSearchResult[];
    otherSessions: DocumentSearchResult[];
    vault: DocumentSearchResult[];
  };
  pages: PageHit[];
  notes: NoteSearchResult[];
  sessions: ResearchSession[];
  staticCommands: CommandItemType[];
  selectedIndex: number;
  filteredCommands: CommandItemType[];
  onDocumentClick: (id: string, title: string, page?: number) => void;
  onNoteClick: (id: string, title: string) => void;
  isSearching: boolean;
}

export const ResultsSection: React.FC<ResultsSectionProps> = ({
  query,
  searchText,
  recentItems,
  suggestions,
  documents,
  pages,
  notes,
  sessions,
  staticCommands,
  selectedIndex,
  filteredCommands,
  onDocumentClick,
  onNoteClick,
  isSearching,
}) => {
  if (filteredCommands.length === 0) {
    return (
      <div className="px-4 py-8 text-center text-sm" style={{ color: 'var(--fg-secondary)' }}>
        {isSearching ? 'Searching...' : query.trim().length === 0 ? 'Type to search...' : 'No results found'}
      </div>
    );
  }

  return (
    <div className="py-2">
      {query.trim().length === 0 && recentItems.length > 0 && (
        <>
          <div className="mb-1">
            <div className="px-4 py-1 text-xs font-semibold" style={{ color: 'var(--fg-secondary)' }}>
              Recent
            </div>
          </div>
          {recentItems.map((item) => {
            const cmdId = `recent-${item.kind}-${item.id}`;
            const globalIndex = filteredCommands.findIndex(c => c.id === cmdId);
            return (
              <div key={cmdId} data-command-index={globalIndex}>
                <CommandItem
                  icon={
                    item.kind === 'document'
                      ? <BookOpen size={17} strokeWidth={1.75} />
                      : <FilePenLine size={17} strokeWidth={1.75} />
                  }
                  title={item.title}
                  subtitle={item.subtitle}
                  isSelected={globalIndex === selectedIndex}
                  peek={`${item.kind}:${item.id}`}
                  onClick={() =>
                    item.kind === 'document'
                      ? onDocumentClick(item.id, item.title)
                      : onNoteClick(item.id, item.title)
                  }
                />
              </div>
            );
          })}
        </>
      )}

      {suggestions.length > 0 && (
        <>
          <div className="mb-1">
            <div className="px-4 py-1 text-xs font-semibold" style={{ color: 'var(--fg-secondary)' }}>
              Suggestions
            </div>
          </div>
          {filteredCommands.filter(cmd => cmd.id.startsWith('suggestion-')).map((cmd) => {
            const globalIndex = filteredCommands.findIndex(c => c.id === cmd.id);
            return (
              <div key={cmd.id} data-command-index={globalIndex}>
                <CommandItem
                  icon={cmd.icon}
                  title={cmd.title}
                  subtitle={cmd.subtitle}
                  highlightQuery={searchText}
                  isSelected={globalIndex === selectedIndex}
                  onClick={cmd.action}
                />
              </div>
            );
          })}
        </>
      )}

      {query.trim().length >= 1 && documents.currentSession.length > 0 && (
        <>
          <div className="mb-1">
            <div className="px-4 py-1 text-xs font-semibold" style={{ color: 'var(--fg-secondary)' }}>
              Current Session ({documents.currentSession.length})
            </div>
          </div>
          {documents.currentSession.map((doc) => {
            const globalIndex = filteredCommands.findIndex(c => c.id === `doc-${doc.id}`);
            return (
              <div key={`doc-${doc.id}`} data-command-index={globalIndex}>
                <CommandItem
                  icon={<BookOpen size={18} strokeWidth={1.75} />}
                  title={doc.title}
                  subtitle={doc.content_type.toUpperCase()}
                  highlightQuery={searchText}
                  isSelected={globalIndex === selectedIndex}
                  peek={`document:${doc.id}`}
                  onClick={() => onDocumentClick(doc.id, doc.title)}
                />
              </div>
            );
          })}
        </>
      )}

      {query.trim().length >= 1 && (documents.vault.length > 0 || documents.otherSessions.length > 0) && (
        <>
          <div className="mb-1 mt-2">
            <div className="px-4 py-1 text-xs font-semibold" style={{ color: 'var(--fg-secondary)' }}>
              Other Documents ({documents.vault.length + documents.otherSessions.length})
            </div>
          </div>
          {documents.vault.map((doc) => {
            const globalIndex = filteredCommands.findIndex(c => c.id === `doc-${doc.id}`);
            return (
              <div key={`doc-${doc.id}`} data-command-index={globalIndex}>
                <CommandItem
                  icon={<BookOpen size={18} strokeWidth={1.75} />}
                  title={doc.title}
                  subtitle={`${doc.content_type.toUpperCase()} • Library`}
                  highlightQuery={searchText}
                  isSelected={globalIndex === selectedIndex}
                  peek={`document:${doc.id}`}
                  onClick={() => onDocumentClick(doc.id, doc.title)}
                />
              </div>
            );
          })}
          {documents.otherSessions.map((doc) => {
            const globalIndex = filteredCommands.findIndex(c => c.id === `doc-${doc.id}`);
            const sessionName = doc.session_name || 'Unknown Session';
            return (
              <div key={`doc-${doc.id}`} data-command-index={globalIndex}>
                <CommandItem
                  icon={<BookOpen size={18} strokeWidth={1.75} />}
                  title={doc.title}
                  subtitle={`${doc.content_type.toUpperCase()} • ${sessionName}`}
                  highlightQuery={searchText}
                  isSelected={globalIndex === selectedIndex}
                  peek={`document:${doc.id}`}
                  onClick={() => onDocumentClick(doc.id, doc.title)}
                />
              </div>
            );
          })}
        </>
      )}

      {query.trim().length >= 1 && pages.length > 0 && (
        <>
          <div className="mb-1 mt-2">
            <div className="px-4 py-1 text-xs font-semibold" style={{ color: 'var(--fg-secondary)' }}>
              In PDFs ({pages.length})
            </div>
          </div>
          {pages.map((hit) => {
            const cmdId = `page-${hit.document_id}-${hit.page_number}`;
            const globalIndex = filteredCommands.findIndex(c => c.id === cmdId);
            return (
              <div key={cmdId} data-command-index={globalIndex}>
                <CommandItem
                  icon={<FileText size={18} strokeWidth={1.75} />}
                  title={`${hit.document_title} · p.${hit.page_number}`}
                  subtitle={hit.snippet}
                  highlightQuery={searchText}
                  isSelected={globalIndex === selectedIndex}
                  peek={`document:${hit.document_id}#${hit.page_number}`}
                  onClick={() => onDocumentClick(hit.document_id, hit.document_title, hit.page_number)}
                />
              </div>
            );
          })}
        </>
      )}

      {query.trim().length >= 1 && notes.length > 0 && (
        <>
          <div className="mb-1 mt-2">
            <div className="px-4 py-1 text-xs font-semibold" style={{ color: 'var(--fg-secondary)' }}>
              Notes ({notes.length})
            </div>
          </div>
          {notes.map((note) => {
            const globalIndex = filteredCommands.findIndex(c => c.id === `note-${note.id}`);
            const subtitle = stripMarkdown(note.content_preview || '');
            return (
              <div key={`note-${note.id}`} data-command-index={globalIndex}>
                <CommandItem
                  icon={<FilePenLine size={18} strokeWidth={1.75} />}
                  title={note.title}
                  subtitle={subtitle}
                  highlightQuery={searchText}
                  isSelected={globalIndex === selectedIndex}
                  peek={`note:${note.id}`}
                  onClick={() => onNoteClick(note.id, note.title)}
                />
              </div>
            );
          })}
        </>
      )}

      {query.trim().length >= 1 && sessions.length > 0 && (
        <>
          <div className="mb-1 mt-2">
            <div className="px-4 py-1 text-xs font-semibold" style={{ color: 'var(--fg-secondary)' }}>
              Sessions ({sessions.length})
            </div>
          </div>
          {sessions.map((session) => {
            const globalIndex = filteredCommands.findIndex(c => c.id === `session-${session.id}`);
            const cmd = filteredCommands.find(c => c.id === `session-${session.id}`);
            return (
              <div key={`session-${session.id}`} data-command-index={globalIndex}>
                <CommandItem
                  icon={cmd?.icon || <Layers size={18} strokeWidth={1.75} />}
                  title={cmd?.title || session.title}
                  subtitle={cmd?.subtitle}
                  highlightQuery={searchText}
                  isSelected={globalIndex === selectedIndex}
                  onClick={() => cmd?.action()}
                />
              </div>
            );
          })}
        </>
      )}

      {staticCommands.length > 0 && (
        <>
          {query.trim().length >= 1 && (
            <div className="mb-1 mt-2">
              <div className="px-4 py-1 text-xs font-semibold" style={{ color: 'var(--fg-secondary)' }}>
                Commands ({staticCommands.length})
              </div>
            </div>
          )}
          {staticCommands.map((cmd) => {
            const globalIndex = filteredCommands.findIndex(c => c.id === cmd.id);
            return (
              <div key={cmd.id} data-command-index={globalIndex}>
                <CommandItem
                  icon={cmd.icon}
                  title={cmd.title}
                  subtitle={cmd.subtitle}
                  highlightQuery={searchText}
                  isSelected={globalIndex === selectedIndex}
                  onClick={cmd.action}
                />
              </div>
            );
          })}
        </>
      )}
    </div>
  );
};

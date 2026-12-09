import React, { useState, useEffect } from 'react';
import { ExternalLink, BookOpen, FilePenLine, Highlighter } from 'lucide-react';
import { noteLinkService, highlightService, documentService } from '@/services';
import type { BacklinksResult, Highlight } from '@/types';
import { stripMarkdown } from '@/lib/stripMarkdown';
import PanelSection from './PanelSection';
import PanelItem from './PanelItem';

interface LinksPanelProps {
  noteId?: string;
  documentId?: string;
  onNoteSelect?: (noteId: string, title: string) => void;
  onDocumentSelect?: (documentId: string, title: string) => void;
}

// Strip .md extension from titles for clean display
const stripMdExtension = (title: string): string => {
  return title.endsWith('.md') ? title.slice(0, -3) : title;
};

export const LinksPanel: React.FC<LinksPanelProps> = ({
  noteId,
  documentId,
  onNoteSelect,
  onDocumentSelect,
}) => {
  const [activeEntity, setActiveEntity] = useState<{ id: string; type: 'note' | 'document' } | null>(() => {
    if (noteId) return { id: noteId, type: 'note' };
    if (documentId) return { id: documentId, type: 'document' };
    return null;
  });
  const [backlinks, setBacklinks] = useState<BacklinksResult | null>(null);
  const [linkedHighlights, setLinkedHighlights] = useState<Array<Highlight & { documentTitle?: string }>>([]);
  const [loading, setLoading] = useState(false);

  // Bind directly to explicit noteId/documentId props when provided (split-view safe)
  useEffect(() => {
    if (noteId) {
      setActiveEntity({ id: noteId, type: 'note' });
      return;
    }
    if (documentId) {
      setActiveEntity({ id: documentId, type: 'document' });
      return;
    }

    const lastNoteEvent = window.__lastNoteActivated;
    const lastDocEvent = window.__lastDocumentActivated;

    if (lastNoteEvent) {
      setActiveEntity({ id: lastNoteEvent.noteId, type: 'note' });
    } else if (lastDocEvent) {
      setActiveEntity({ id: lastDocEvent.documentId, type: 'document' });
    }
  }, [noteId, documentId]);

  // Listen for active note/document changes only when unbound; always refresh on links-updated
  useEffect(() => {
    const isBound = Boolean(noteId || documentId);

    const handleNoteActivated = (e: CustomEvent) => {
      window.__lastNoteActivated = e.detail;
      window.__lastDocumentActivated = null;
      if (!isBound) {
        setActiveEntity({ id: e.detail.noteId, type: 'note' });
      }
    };

    const handleDocumentActivated = (e: CustomEvent) => {
      window.__lastDocumentActivated = e.detail;
      window.__lastNoteActivated = null;
      if (!isBound) {
        setActiveEntity({ id: e.detail.documentId, type: 'document' });
      }
    };

    const handleLinksUpdated = () => {
      setActiveEntity((prev) => (prev ? { ...prev } : prev));
    };

    window.addEventListener('note-activated', handleNoteActivated as EventListener);
    window.addEventListener('document-activated', handleDocumentActivated as EventListener);
    window.addEventListener('links-updated', handleLinksUpdated as EventListener);

    return () => {
      window.removeEventListener('note-activated', handleNoteActivated as EventListener);
      window.removeEventListener('document-activated', handleDocumentActivated as EventListener);
      window.removeEventListener('links-updated', handleLinksUpdated as EventListener);
    };
  }, [noteId, documentId]);

  // Load backlinks when active entity changes
  useEffect(() => {
    if (!activeEntity) {
      setBacklinks(null);
      setLinkedHighlights([]);
      return;
    }

    const loadBacklinks = async () => {
      setLoading(true);
      try {
        const result = activeEntity.type === 'note'
          ? await noteLinkService.getBacklinks(activeEntity.id)
          : await noteLinkService.getDocumentBacklinks(activeEntity.id);
        setBacklinks(result);
      } catch (err) {
        console.error('[LinksPanel] Failed to load backlinks:', err);
        setBacklinks(null);
      } finally {
        setLoading(false);
      }
    };

    loadBacklinks();
  }, [activeEntity]);

  // Load linked highlights for notes
  useEffect(() => {
    if (!activeEntity || activeEntity.type !== 'note') {
      setLinkedHighlights([]);
      return;
    }

    const loadLinkedHighlights = async () => {
      try {
        const highlights = await highlightService.getByLinkedNote(activeEntity.id);

        // Fetch document titles for each highlight
        const highlightsWithTitles = await Promise.all(
          highlights.map(async (h) => {
            try {
              const doc = await documentService.getById(h.document_id);
              return { ...h, documentTitle: doc?.title || 'Unknown Document' };
            } catch {
              return { ...h, documentTitle: 'Unknown Document' };
            }
          })
        );

        setLinkedHighlights(highlightsWithTitles);
      } catch (err) {
        console.error('[LinksPanel] Failed to load linked highlights:', err);
        setLinkedHighlights([]);
      }
    };

    loadLinkedHighlights();
  }, [activeEntity]);

  if (!activeEntity) {
    return (
      <div className="flex flex-col items-center justify-center gap-2 p-6">
        <ExternalLink size={24} style={{ color: 'var(--fg-tertiary)' }} />
        <p className="text-center text-xs" style={{ color: 'var(--fg-secondary)' }}>
          Open a note or document to see its connections
        </p>
      </div>
    );
  }

  const outgoing = backlinks?.outgoing ?? [];
  const incoming = backlinks?.incoming ?? [];
  const isNote = activeEntity.type === 'note';

  const isEmpty = outgoing.length === 0 && incoming.length === 0 && linkedHighlights.length === 0;

  return (
    <div className="flex flex-col">
      {isEmpty && !loading && (
        <p className="px-3.5 py-2 text-xs" style={{ color: 'var(--fg-tertiary)' }}>
          {isNote ? 'No links yet. Type [[ to link another note.' : 'No note links to this document yet.'}
        </p>
      )}
      {isNote && (
        <PanelSection title="Referenced" count={outgoing.length}>
          {outgoing.map(({ link, target_title, target_type }) => {
            const isNoteLink = target_type === 'note';
            const resolved = isNoteLink || target_type === 'document';
            const open = (): void => {
              if (isNoteLink && link.target_note_id) onNoteSelect?.(link.target_note_id, target_title || '');
              else if (link.target_document_id) onDocumentSelect?.(link.target_document_id, target_title || '');
            };
            return (
              <PanelItem
                key={link.id}
                icon={resolved ? (isNoteLink ? FilePenLine : BookOpen) : ExternalLink}
                title={stripMdExtension(target_title || link.link_text)}
                meta={resolved ? undefined : 'Not found'}
                disabled={!resolved}
                onClick={open}
              />
            );
          })}
        </PanelSection>
      )}

      {isNote && (
        <PanelSection title="Linked highlights" count={linkedHighlights.length}>
          {linkedHighlights.map((highlight) => (
            <PanelItem
              key={highlight.id}
              icon={Highlighter}
              title={highlight.documentTitle || 'Unknown document'}
              snippet={highlight.content ? `“${stripMarkdown(highlight.content)}”` : undefined}
              meta={`Page ${highlight.page_number}${highlight.note ? ` · ${highlight.note}` : ''}`}
              onClick={() => {
                window.dispatchEvent(new CustomEvent('jump-to-highlight', {
                  detail: { documentId: highlight.document_id, highlightId: highlight.id, pageNumber: highlight.page_number },
                }));
                onDocumentSelect?.(highlight.document_id, highlight.documentTitle || 'Unknown');
              }}
            />
          ))}
        </PanelSection>
      )}

      <PanelSection
        title="Backlinks"
        count={incoming.length}
      >
        {incoming.map(({ link, source_title, source_content_preview }) => (
          <PanelItem
            key={link.id}
            icon={FilePenLine}
            title={stripMdExtension(source_title)}
            snippet={stripMarkdown(source_content_preview)}
            onClick={() => onNoteSelect?.(link.source_note_id, source_title)}
          />
        ))}
      </PanelSection>
    </div>
  );
};

export default LinksPanel;

import React, { useState, useEffect, useCallback, useDeferredValue } from 'react';
import { BookOpen, Ellipsis, Eye, Plus, X } from 'lucide-react';
import { documentService, pdfService, alreadyInLibraryMessage } from '@/services';
import { useToast } from '@/contexts/ToastContext';
import { useSessionsContext, useSidebarGroupCollapsed, useNewIds } from '@/hooks';
import { matchesFilter } from '@/lib/sidebarFilter';
import { FOCUS_RING_CLASS } from '@/constants/sidebar';
import SidebarGroupHeader, { HeaderAction } from '@/components/layout/sidebar/SidebarGroupHeader';
import SidebarRow, { SidebarRowAction } from '@/components/layout/sidebar/SidebarRow';
import GroupMessage from '@/components/layout/sidebar/GroupMessage';
import AnchoredMenu from '@/components/layout/sidebar/AnchoredMenu';
import type { Document } from '@/types';

interface SessionDocumentsListProps {
  query: string;
  activeDocumentId?: string | null;
  onDocumentSelect?: (documentId: string, title: string) => void;
  onTotalChange?: (total: number) => void;
}

const SessionDocumentsList: React.FC<SessionDocumentsListProps> = ({
  query,
  activeDocumentId,
  onDocumentSelect,
  onTotalChange,
}) => {
  const toast = useToast();
  const { currentSession } = useSessionsContext();
  const { collapsed, toggle } = useSidebarGroupCollapsed('papers');
  const rowsHidden = useDeferredValue(collapsed);
  const [documents, setDocuments] = useState<Document[]>([]);
  const [loading, setLoading] = useState(true);
  // Which session's list is on screen; a reload of the same one keeps its rows instead of blanking them.
  const [loadedScope, setLoadedScope] = useState<string | null>(null);
  const scope = currentSession?.id ?? '';
  const listReady = loadedScope === scope;
  const freshDocs = useNewIds(documents.map((d) => d.id), scope, listReady);
  const [openMenu, setOpenMenu] = useState<{ doc: Document; anchor: HTMLElement } | null>(null);

  const loadDocuments = useCallback(async () => {
    if (!currentSession?.id) {
      setDocuments([]);
      setLoadedScope('');
      setLoading(false);
      return;
    }

    try {
      setLoading(true);
      const docs = await documentService.getBySession(currentSession.id);
      setDocuments(docs);
      setLoadedScope(currentSession.id);
    } catch (error) {
      console.error('Failed to load session documents:', error);
      toast.error('Failed to load documents');
    } finally {
      setLoading(false);
    }
  }, [currentSession?.id, toast]);

  useEffect(() => {
    loadDocuments();
  }, [loadDocuments]);

  useEffect(() => {
    onTotalChange?.(documents.length);
  }, [documents.length, onTotalChange]);

  // Adds and removals announce changes here so every list stays in sync.
  useEffect(() => {
    window.addEventListener('session:documents-changed', loadDocuments);
    return () => window.removeEventListener('session:documents-changed', loadDocuments);
  }, [loadDocuments]);

  // The Library panel hit-tests the drop target and only then fires this event.
  useEffect(() => {
    const handleDocumentDrop = async (e: Event) => {
      const event = e as CustomEvent<{ documentId: string; title: string }>;
      const { documentId, title } = event.detail;

      if (!currentSession?.id) {
        toast.error('No active session');
        return;
      }

      try {
        if (documents.some(doc => doc.id === documentId)) {
          toast.info('Document already in this session');
          return;
        }

        await documentService.addToSession(currentSession.id, documentId);
        window.dispatchEvent(new Event('session:documents-changed'));
        toast.success(`Added "${title}" to session`);
      } catch (error) {
        console.error('[Session] Failed to add document:', error);
        const errorMessage = error instanceof Error ? error.message : String(error);
        toast.error(`Failed to add document: ${errorMessage}`);
      }
    };

    window.addEventListener('session:document-drop', handleDocumentDrop);
    return () => window.removeEventListener('session:document-drop', handleDocumentDrop);
  }, [currentSession, documents, toast]);

  const handleDocumentClick = (doc: Document) => {
    onDocumentSelect?.(doc.id, doc.title);
  };

  const handleRemoveDocument = async (documentId: string) => {
    if (!currentSession?.id) return;

    try {
      await documentService.removeFromSession(currentSession.id, documentId);
      window.dispatchEvent(new Event('session:documents-changed'));
      toast.success('Document removed from session');
    } catch (error) {
      console.error('Failed to remove document:', error);
      toast.error('Failed to remove document');
    }
  };

  const handleAddPdf = async () => {
    if (!currentSession?.id) return;

    try {
      const selected = await pdfService.openFilePicker(false);
      if (!selected || Array.isArray(selected)) return;

      const outcome = await documentService.importPDF(selected, currentSession.id);
      if (!outcome) return;
      window.dispatchEvent(new Event('session:documents-changed'));
      window.dispatchEvent(new Event('vault:reload-documents'));
      if (outcome.created) toast.success(`Added to ${currentSession.title}`);
      else toast.info(alreadyInLibraryMessage(outcome));
    } catch (error) {
      console.error('Failed to add PDF to session:', error);
      const errorMessage = error instanceof Error ? error.message : String(error);
      toast.error(`Failed to add PDF: ${errorMessage}`);
    }
  };

  const visible = documents.filter(doc => matchesFilter(doc.title, query));

  const renderBody = (): React.ReactNode => {
    if (!currentSession) return <GroupMessage text="No active session" />;
    if (loading && !listReady) return <GroupMessage text="Loading…" />;
    if (documents.length === 0) return <GroupMessage text="No papers yet. Drag one from Library or use +." />;
    if (visible.length === 0) return <GroupMessage text="No matches" />;

    return (
      <div className="py-1">
        {visible.map((doc) => (
          <SidebarRow
            key={doc.id}
            title={doc.title}
            peek={`document:${doc.id}`}
            enter={freshDocs.has(doc.id)}
            selected={activeDocumentId === doc.id}
            onClick={() => handleDocumentClick(doc)}
            meta={doc.reading_progress > 0 ? `p.${doc.reading_progress}` : undefined}
            actions={
              <SidebarRowAction
                label={`Actions for ${doc.title}`}
                menuOpen={openMenu?.doc.id === doc.id}
                onClick={(e) =>
                  setOpenMenu(
                    openMenu?.doc.id === doc.id ? null : { doc, anchor: e.currentTarget as HTMLElement }
                  )
                }
              >
                <Ellipsis size={13} strokeWidth={1.75} />
              </SidebarRowAction>
            }
          />
        ))}
        {openMenu && (
          <AnchoredMenu anchor={openMenu.anchor} onClose={() => setOpenMenu(null)}>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                const target = openMenu.doc;
                setOpenMenu(null);
                handleDocumentClick(target);
              }}
              className={`w-full px-3 py-1.5 text-left text-xs flex items-center gap-2 whitespace-nowrap ${FOCUS_RING_CLASS}`}
              style={{ color: 'var(--fg-primary)' }}
            >
              <BookOpen size={12} strokeWidth={1.75} />
              <span>Open</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                const from = openMenu.anchor;
                setOpenMenu(null);
                window.dispatchEvent(new CustomEvent('peek:open', { detail: { from } }));
              }}
              className={`w-full px-3 py-1.5 text-left text-xs flex items-center gap-2 whitespace-nowrap ${FOCUS_RING_CLASS}`}
              style={{ color: 'var(--fg-primary)' }}
            >
              <Eye size={12} strokeWidth={1.75} />
              <span>Peek</span>
              <span className="ml-auto text-[11px] text-[var(--fg-tertiary)]">Space</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                const id = openMenu.doc.id;
                setOpenMenu(null);
                void handleRemoveDocument(id);
              }}
              className={`w-full px-3 py-1.5 text-left text-xs flex items-center gap-2 whitespace-nowrap ${FOCUS_RING_CLASS}`}
              style={{ color: 'var(--danger)' }}
            >
              <X size={12} strokeWidth={1.75} />
              <span>Remove from session</span>
            </button>
          </AnchoredMenu>
        )}
      </div>
    );
  };

  return (
    <div>
      <SidebarGroupHeader title="Papers" count={visible.length} collapsed={collapsed} onToggle={toggle}>
        {currentSession && <HeaderAction icon={Plus} label="Add PDF to this session" onClick={handleAddPdf} />}
      </SidebarGroupHeader>
      {!rowsHidden && <div className="motion-fade">{renderBody()}</div>}
    </div>
  );
};

export default SessionDocumentsList;

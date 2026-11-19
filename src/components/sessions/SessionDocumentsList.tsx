import React, { useState, useEffect, useCallback } from 'react';
import { FileText, Plus, X } from 'lucide-react';
import { documentService, pdfService, alreadyInLibraryMessage } from '@/services';
import { useToast } from '@/contexts/ToastContext';
import { useSessionsContext, useSidebarGroupCollapsed } from '@/hooks';
import { matchesFilter } from '@/lib/sidebarFilter';
import SidebarGroupHeader, { HeaderAction } from '@/components/layout/sidebar/SidebarGroupHeader';
import SidebarRow, { SidebarRowAction } from '@/components/layout/sidebar/SidebarRow';
import GroupMessage from '@/components/layout/sidebar/GroupMessage';
import type { Document } from '@/types';

interface SessionDocumentsListProps {
  query: string;
  onDocumentSelect?: (documentId: string, title: string) => void;
  onTotalChange?: (total: number) => void;
}

const SessionDocumentsList: React.FC<SessionDocumentsListProps> = ({
  query,
  onDocumentSelect,
  onTotalChange,
}) => {
  const toast = useToast();
  const { currentSession } = useSessionsContext();
  const { collapsed, toggle } = useSidebarGroupCollapsed('papers');
  const [documents, setDocuments] = useState<Document[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedDocId, setSelectedDocId] = useState<string | null>(null);

  const loadDocuments = useCallback(async () => {
    if (!currentSession?.id) {
      setDocuments([]);
      setLoading(false);
      return;
    }

    try {
      setLoading(true);
      const docs = await documentService.getBySession(currentSession.id);
      setDocuments(docs);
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
    setSelectedDocId(doc.id);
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
    if (loading) return <GroupMessage text="Loading…" />;
    if (documents.length === 0) return <GroupMessage text="No papers yet. Drag one from Library or use +." />;
    if (visible.length === 0) return <GroupMessage text="No matches" />;

    return (
      <div className="py-1">
        {visible.map((doc) => (
          <SidebarRow
            key={doc.id}
            icon={FileText}
            title={doc.title}
            selected={selectedDocId === doc.id}
            onClick={() => handleDocumentClick(doc)}
            meta={doc.reading_progress > 0 ? `p.${doc.reading_progress}` : undefined}
            actions={
              <SidebarRowAction label="Remove from session" onClick={() => handleRemoveDocument(doc.id)}>
                <X size={12} />
              </SidebarRowAction>
            }
          />
        ))}
      </div>
    );
  };

  return (
    <div>
      <SidebarGroupHeader title="Papers" count={visible.length} collapsed={collapsed} onToggle={toggle}>
        {currentSession && <HeaderAction icon={Plus} label="Add PDF to this session" onClick={handleAddPdf} />}
      </SidebarGroupHeader>
      {!collapsed && renderBody()}
    </div>
  );
};

export default SessionDocumentsList;

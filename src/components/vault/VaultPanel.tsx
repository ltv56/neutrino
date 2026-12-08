import React, { useEffect, useState, useRef, useMemo, useCallback } from 'react';
import { BookOpen, FileUp, ArrowUpDown, ArrowUp, ArrowDown, Check, Trash, Plus } from 'lucide-react';
import { documentService, pdfService, alreadyInLibraryMessage } from '@/services';
import { useToast } from '@/contexts/ToastContext';
import { useSessionsContext } from '@/hooks';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import SidebarGroupHeader, { HeaderAction } from '@/components/layout/sidebar/SidebarGroupHeader';
import SidebarRow, { SidebarRowAction } from '@/components/layout/sidebar/SidebarRow';
import SidebarFilter from '@/components/layout/sidebar/SidebarFilter';
import GroupMessage from '@/components/layout/sidebar/GroupMessage';
import { FOCUS_RING_CLASS } from '@/constants/sidebar';
import type { Document } from '@/types';
import { matchesFilter } from '@/lib/sidebarFilter';

type SortType = 'name' | 'date' | 'type' | 'progress';
type SortOrder = 'asc' | 'desc';

const SORT_OPTIONS: { type: SortType; label: string }[] = [
  { type: 'name', label: 'Name' },
  { type: 'date', label: 'Date' },
  { type: 'type', label: 'Type' },
  { type: 'progress', label: 'Progress' },
];

interface VaultPanelProps {
  onOpenDocument?: (documentId: string, title: string) => void;
  isDraggingFiles?: boolean;
}

// Only a release over the session list adds the document; anywhere else cancels the drag.
const isOverSessionDropTarget = (e: MouseEvent): boolean =>
  document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-drop-target="session"]') != null;

const VaultPanel: React.FC<VaultPanelProps> = ({ onOpenDocument, isDraggingFiles = false }) => {
  const toast = useToast();
  const { currentSession } = useSessionsContext();
  const [documents, setDocuments] = useState<Document[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedDocId, setSelectedDocId] = useState<string | null>(null);
  const [showSortMenu, setShowSortMenu] = useState(false);
  const [sortType, setSortType] = useState<SortType>('date');
  const [sortOrder, setSortOrder] = useState<SortOrder>('desc');
  const [isDragging, setIsDragging] = useState(false);
  const [draggedDoc, setDraggedDoc] = useState<Document | null>(null);
  const [dragPreviewPos, setDragPreviewPos] = useState<{ x: number; y: number } | null>(null);
  const [confirmDialog, setConfirmDialog] = useState<{
    isOpen: boolean;
    documentId: string;
    documentTitle: string;
  }>({ isOpen: false, documentId: '', documentTitle: '' });
  const sortAnchorRef = useRef<HTMLDivElement>(null);
  const dropZoneRef = useRef<HTMLDivElement>(null);
  const dragStartPos = useRef<{ x: number; y: number } | null>(null);
  const isOverSessionRef = useRef(false);
  const [sessionDocIds, setSessionDocIds] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState('');

  useEffect(() => {
    loadDocuments();
  }, []);

  const loadDocuments = async () => {
    try {
      setLoading(true);
      const docs = await documentService.getAll();
      setDocuments(docs);
    } catch (error) {
      console.error('Failed to load documents:', error);
    } finally {
      setLoading(false);
    }
  };

  const sessionId = currentSession?.id;

  const loadSessionDocIds = useCallback(async () => {
    if (!sessionId) {
      setSessionDocIds(new Set());
      return;
    }
    try {
      const docs = await documentService.getBySession(sessionId);
      setSessionDocIds(new Set(docs.map(d => d.id)));
    } catch (error) {
      console.error('Failed to load session documents:', error);
    }
  }, [sessionId]);

  useEffect(() => {
    loadSessionDocIds();
    window.addEventListener('session:documents-changed', loadSessionDocIds);
    return () => window.removeEventListener('session:documents-changed', loadSessionDocIds);
  }, [loadSessionDocIds]);

  const handleDocumentClick = (doc: Document) => {
    setSelectedDocId(doc.id);
    onOpenDocument?.(doc.id, doc.title);
  };

  // Library only: the file is not added to the current session.
  const handleImport = async () => {
    try {
      const selected = await pdfService.openFilePicker(false);
      if (!selected || Array.isArray(selected)) return;

      const outcome = await documentService.importPDF(selected, null);
      window.dispatchEvent(new Event('vault:reload-documents'));
      if (outcome.created) toast.success('PDF imported successfully');
      else toast.info(alreadyInLibraryMessage(outcome));
    } catch (error) {
      console.error('Failed to import PDF:', error);
      const errorMessage = error instanceof Error ? error.message : String(error);
      toast.error(`Failed to import PDF: ${errorMessage}`);
    }
  };

  // The session list owns the add logic and listens for this event, same as a drag drop.
  const handleAddToSession = (doc: Document) => {
    window.dispatchEvent(new CustomEvent('session:document-drop', {
      detail: { documentId: doc.id, title: doc.title }
    }));
  };

  const handleDeleteDocument = (documentId: string, documentTitle: string) => {
    setConfirmDialog({ isOpen: true, documentId, documentTitle });
  };

  const confirmDelete = async () => {
    const { documentId } = confirmDialog;

    try {
      await documentService.delete(documentId);
      // Reloads this list and the footer count.
      window.dispatchEvent(new Event('vault:reload-documents'));

      if (selectedDocId === documentId) {
        setSelectedDocId(null);
      }

      // Notify to close the tab
      window.dispatchEvent(new CustomEvent('document-deleted', {
        detail: { documentId }
      }));

      setConfirmDialog({ isOpen: false, documentId: '', documentTitle: '' });
      toast.success('Document deleted successfully');
    } catch (err) {
      console.error('Failed to delete document:', err);
      const errorMessage = err instanceof Error ? err.message : String(err);
      toast.error(`Failed to delete document: ${errorMessage}`);
      setConfirmDialog({ isOpen: false, documentId: '', documentTitle: '' });
    }
  };

  const cancelDelete = () => {
    setConfirmDialog({ isOpen: false, documentId: '', documentTitle: '' });
  };

  // Custom drag implementation using mouse events (workaround for Tauri WebView limitation)
  const handleMouseDown = (e: React.MouseEvent, doc: Document) => {
    e.stopPropagation(); // Prevent titlebar drag
    dragStartPos.current = { x: e.clientX, y: e.clientY };
    setDraggedDoc(doc);
  };

  useEffect(() => {
    if (!draggedDoc) return;

    const handleMouseMove = (e: MouseEvent) => {
      if (!dragStartPos.current) return;

      // Update drag preview position
      const previewPos = { x: e.clientX, y: e.clientY };
      setDragPreviewPos(previewPos);

      // Check if moved more than 5px (drag threshold)
      const dx = e.clientX - dragStartPos.current.x;
      const dy = e.clientY - dragStartPos.current.y;
      const distance = Math.sqrt(dx * dx + dy * dy);

      if (distance > 5 && !isDragging) {
        setIsDragging(true);
      }

      if (distance > 5) {
        // Highlight the session list only while the pointer is over it
        const isOver = isOverSessionDropTarget(e);
        if (isOver !== isOverSessionRef.current) {
          isOverSessionRef.current = isOver;
          window.dispatchEvent(new Event(isOver ? 'session:drag-over' : 'session:drag-leave'));
        }
      }
    };

    const handleMouseUp = (e: MouseEvent) => {
      if (isDragging && draggedDoc && isOverSessionDropTarget(e)) {
        window.dispatchEvent(new CustomEvent('session:document-drop', {
          detail: { documentId: draggedDoc.id, title: draggedDoc.title }
        }));
      }

      // Clear visual feedback
      isOverSessionRef.current = false;
      window.dispatchEvent(new Event('session:drag-leave'));

      // Reset drag state
      dragStartPos.current = null;
      setDraggedDoc(null);
      setDragPreviewPos(null);
      setTimeout(() => setIsDragging(false), 100);
    };

    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);

    return () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
    };
  }, [draggedDoc, isDragging]);

  // Sort documents based on selected criteria
  const sortedDocuments = useMemo(() => {
    const sorted = [...documents].sort((a, b) => {
      let comparison = 0;

      switch (sortType) {
        case 'name':
          comparison = a.title.localeCompare(b.title);
          break;
        case 'date':
          comparison = new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
          break;
        case 'type':
          comparison = a.content_type.localeCompare(b.content_type);
          break;
        case 'progress':
          comparison = a.reading_progress - b.reading_progress;
          break;
      }

      return sortOrder === 'asc' ? comparison : -comparison;
    });

    return sorted.filter((doc) => matchesFilter(doc.title, query));
  }, [documents, sortType, sortOrder, query]);

  const handleSort = (type: SortType) => {
    if (sortType === type) {
      // Toggle order if same type
      setSortOrder(sortOrder === 'asc' ? 'desc' : 'asc');
    } else {
      setSortType(type);
      setSortOrder('desc'); // Default to descending for new sort type
    }
    setShowSortMenu(false);
  };

  // Close sort menu on outside click or Escape
  useEffect(() => {
    if (!showSortMenu) return;

    const handleClickOutside = (e: MouseEvent) => {
      if (sortAnchorRef.current && !sortAnchorRef.current.contains(e.target as Node)) {
        setShowSortMenu(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      setShowSortMenu(false);
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [showSortMenu]);

  // Listen for document reload event from Layout (after drag & drop import)
  useEffect(() => {
    const handleReload = () => {
      loadDocuments();
    };

    window.addEventListener('vault:reload-documents', handleReload);
    return () => window.removeEventListener('vault:reload-documents', handleReload);
  }, []);

  return (
    <>
      <div
        ref={dropZoneRef}
        className="flex flex-col flex-1 min-h-0 relative"
        data-no-drag
        style={{
          backgroundColor: 'var(--bg-secondary)',
          // Outline, not border: takes no space, so rows line up with the session list and nothing shifts on drag.
          outline: isDraggingFiles ? '2px dashed var(--fg-secondary)' : 'none',
          outlineOffset: '-2px',
          transition: 'border-color 0.2s, opacity 0.2s',
        }}
      >
        {/* Drop Zone Overlay */}
        {isDraggingFiles && (
          <div
            className="absolute inset-0 z-50 flex items-center justify-center pointer-events-none"
            style={{
              backgroundColor: 'rgba(0, 0, 0, 0.05)',
              backdropFilter: 'blur(2px)',
            }}
          >
            <div
              className="px-6 py-4 rounded-lg"
              style={{
                backgroundColor: 'var(--bg-secondary)',
                border: '2px dashed var(--fg-secondary)',
                boxShadow: '0 4px 16px rgba(0, 0, 0, 0.1)',
              }}
            >
              <FileUp size={32} strokeWidth={1.75} style={{ color: 'var(--fg-primary)', margin: '0 auto', display: 'block' }} />
              <p className="text-sm mt-2 font-medium" style={{ color: 'var(--fg-primary)' }}>
                Drop PDF files here
              </p>
            </div>
          </div>
        )}

      <SidebarGroupHeader title="Library" count={sortedDocuments.length}>
        <div className="relative" ref={sortAnchorRef}>
          <HeaderAction icon={ArrowUpDown} label="Sort" menuOpen={showSortMenu} onClick={() => setShowSortMenu(!showSortMenu)} />

          {showSortMenu && (
            <div
              role="menu"
              data-sidebar-menu="true"
              className="absolute top-full right-0 mt-1 w-40 rounded-lg shadow-xl overflow-hidden z-10 motion-popover origin-top-right"
              style={{
                backgroundColor: 'var(--bg-secondary)',
                border: '1px solid var(--border)',
              }}
            >
              <div className="py-1">
                {SORT_OPTIONS.map(({ type, label }) => (
                  <button
                    key={type}
                    onClick={() => handleSort(type)}
                    className={`w-full px-3 py-1.5 text-left text-xs hover:bg-(--bg-active) flex items-center justify-between ${FOCUS_RING_CLASS}`}
                    style={{ color: 'var(--fg-primary)' }}
                  >
                    <span>{label}</span>
                    {sortType === type && <Check size={12} style={{ color: 'var(--fg-primary)' }} />}
                  </button>
                ))}
                <div className="border-t my-1" style={{ borderColor: 'var(--border)' }}></div>
                <button
                  onClick={() => {
                    setSortOrder(sortOrder === 'asc' ? 'desc' : 'asc');
                    setShowSortMenu(false);
                  }}
                  className={`w-full px-3 py-1.5 text-left text-xs hover:bg-(--bg-active) flex items-center gap-2 ${FOCUS_RING_CLASS}`}
                  style={{ color: 'var(--fg-secondary)' }}
                >
                  {sortOrder === 'asc' ? <ArrowUp size={12} /> : <ArrowDown size={12} />}
                  {sortOrder === 'asc' ? 'Ascending' : 'Descending'}
                </button>
              </div>
            </div>
          )}
        </div>
        <HeaderAction icon={Plus} label="Import to Library" onClick={handleImport} />
      </SidebarGroupHeader>

      {documents.length > 0 && (
        <SidebarFilter value={query} onChange={setQuery} placeholder="Filter library…" ariaLabel="Filter library" />
      )}

      {/* Document List */}
      <div className="custom-scrollbar flex-1 overflow-y-auto min-h-0">
        {loading ? (
          <GroupMessage text="Loading…" />
        ) : documents.length === 0 ? (
          <GroupMessage text="Your Library is empty. Use + to import PDFs." />
        ) : sortedDocuments.length === 0 ? (
          <GroupMessage text="No matches" />
        ) : (
          <div className="py-1">
            {sortedDocuments.map((doc) => {
              const isBeingDragged = isDragging && draggedDoc?.id === doc.id;
              return (
                <SidebarRow
                  key={doc.id}
                  icon={BookOpen}
                  title={doc.title}
                  selected={selectedDocId === doc.id}
                  onClick={() => {
                    if (!isDragging) {
                      handleDocumentClick(doc);
                    }
                  }}
                  onMouseDown={(e) => handleMouseDown(e, doc)}
                  style={{
                    // Same pointer as every other row; grabbing only while a drag is live.
                    cursor: isBeingDragged ? 'grabbing' : 'pointer',
                    opacity: isBeingDragged ? 0.4 : 1,
                    userSelect: 'none',
                    WebkitUserSelect: 'none',
                  }}
                  meta={
                    sessionDocIds.has(doc.id) ? (
                      <span
                        role="img"
                        aria-label="In this session"
                        title="In this session"
                        className="inline-flex"
                        style={{ color: 'var(--fg-primary)' }}
                      >
                        <Check size={13} />
                      </span>
                    ) : undefined
                  }
                  actions={
                    <>
                      {currentSession && !sessionDocIds.has(doc.id) && (
                        <SidebarRowAction label="Add to this session" onClick={() => handleAddToSession(doc)}>
                          <Plus size={12} />
                        </SidebarRowAction>
                      )}
                      <SidebarRowAction label="Delete from Library" danger onClick={() => handleDeleteDocument(doc.id, doc.title)}>
                        <Trash size={12} strokeWidth={1.75} />
                      </SidebarRowAction>
                    </>
                  }
                />
              );
            })}
          </div>
        )}
      </div>
      </div>

      {/* Drag Preview Ghost */}
      {isDragging && draggedDoc && dragPreviewPos && (
        <div
          style={{
            position: 'fixed',
            left: dragPreviewPos.x - 15,
            top: dragPreviewPos.y - 60,
            pointerEvents: 'none',
            zIndex: 9999,
            backgroundColor: 'var(--bg-secondary)',
            border: '2px solid var(--fg-tertiary)',
            borderRadius: '8px',
            padding: '6px 10px',
            boxShadow: '0 8px 24px rgba(0, 0, 0, 0.2)',
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            maxWidth: '220px',
            opacity: 0.95,
          }}
        >
          <BookOpen size={14} strokeWidth={1.75} style={{ color: 'var(--fg-primary)', flexShrink: 0 }} />
          <span
            className="text-xs font-medium truncate"
            style={{ color: 'var(--fg-primary)' }}
          >
            {draggedDoc.title}
          </span>
        </div>
      )}

      {/* Confirm Delete Dialog */}
      <ConfirmDialog
        isOpen={confirmDialog.isOpen}
        title="Delete document"
        message={`Are you sure you want to delete "${confirmDialog.documentTitle}"? This action cannot be undone.`}
        confirmLabel="Delete"
        cancelLabel="Cancel"
        onConfirm={confirmDelete}
        onCancel={cancelDelete}
        variant="danger"
      />
    </>
  );
};

export default VaultPanel;

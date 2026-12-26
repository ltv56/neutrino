import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, BookOpen, Check, Ellipsis, FileDown, FileUp, FolderInput, Plus, Search, Trash, X } from 'lucide-react';
import { documentService, pdfService, alreadyInLibraryMessage } from '@/services';
import { useSessionsContext } from '@/hooks';
import { useToast } from '@/contexts/ToastContext';
import { filterAndSortLibrary, type LibrarySortDir, type LibrarySortField } from '@/lib/libraryTable';
import { ExportDialog } from '@/components/export/ExportDialog';
import { useImportFolder } from '@/hooks/useImportFolder';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import AnchoredMenu from '@/components/layout/sidebar/AnchoredMenu';
import PeekMenuItem from '@/components/peek/PeekMenuItem';
import { FOCUS_RING_CLASS } from '@/constants/sidebar';
import { nextSidebarIndex } from '@/lib/sidebarNavigation';
import { trashService } from '@/services/trash';
import type { Document } from '@/types';

const formatUpdated = (iso: string): string => {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
};

const LibraryTab: React.FC = () => {
  const toast = useToast();
  const { currentSession } = useSessionsContext();
  const [documents, setDocuments] = useState<Document[]>([]);
  const [isExporting, setIsExporting] = useState(false);
  const [libraryMenu, setLibraryMenu] = useState<HTMLElement | null>(null);
  const importFolder = useImportFolder();
  const [sessionDocIds, setSessionDocIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [sortBy, setSortBy] = useState<LibrarySortField>('updated');
  const [sortDir, setSortDir] = useState<LibrarySortDir>('desc');
  const [menuState, setMenuState] = useState<{ anchor: HTMLElement; doc: Document } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<Document | null>(null);

  const loadDocuments = useCallback(async () => {
    try {
      setLoading(true);
      const docs = await documentService.getAll();
      setDocuments(docs);
    } catch (error) {
      console.error('Failed to load library documents:', error);
      toast.error('Failed to load library');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  const loadSessionDocs = useCallback(async () => {
    if (!currentSession?.id) {
      setSessionDocIds(new Set());
      return;
    }
    try {
      const docs = await documentService.getBySession(currentSession.id);
      setSessionDocIds(new Set(docs.map((d) => d.id)));
    } catch (error) {
      console.error('Failed to load session documents:', error);
    }
  }, [currentSession?.id]);

  useEffect(() => {
    void loadDocuments();
  }, [loadDocuments]);

  useEffect(() => {
    void loadSessionDocs();
  }, [loadSessionDocs]);

  useEffect(() => {
    const reloadDocs = () => void loadDocuments();
    const reloadSession = () => void loadSessionDocs();
    window.addEventListener('vault:reload-documents', reloadDocs);
    window.addEventListener('session:documents-changed', reloadSession);
    return () => {
      window.removeEventListener('vault:reload-documents', reloadDocs);
      window.removeEventListener('session:documents-changed', reloadSession);
    };
  }, [loadDocuments, loadSessionDocs]);

  const rows = useMemo(
    () => filterAndSortLibrary(documents, { query, sortBy, sortDir, sessionDocIds }),
    [documents, query, sortBy, sortDir, sessionDocIds]
  );

  const toggleSort = (field: LibrarySortField) => {
    if (sortBy === field) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(field);
      setSortDir(field === 'title' ? 'asc' : 'desc');
    }
  };

  const openDocument = (doc: Document) => {
    window.dispatchEvent(
      new CustomEvent('workspace:open-document', {
        detail: { documentId: doc.id, title: doc.title },
      })
    );
  };

  const handleRowKeyDown = (e: React.KeyboardEvent<HTMLTableRowElement>, doc: Document): void => {
    // Keys from the buttons in the row are theirs. Space is the quick preview, see PeekHost.
    if (e.target !== e.currentTarget) return;
    if (e.key === 'Enter') return openDocument(doc);
    const tableRows = [...e.currentTarget.parentElement!.children] as HTMLElement[];
    const next = nextSidebarIndex(tableRows.indexOf(e.currentTarget), tableRows.length, e.key);
    if (next === null) return;
    e.preventDefault();
    tableRows[next].focus();
  };

  const handleImport = async () => {
    try {
      const selected = await pdfService.openFilePicker(true);
      if (!selected) return;
      const paths = Array.isArray(selected) ? selected : [selected];
      let imported = 0;
      let skipped = 0;
      const failedNames: string[] = [];
      for (const path of paths) {
        try {
          const outcome = await documentService.importPDF(path, currentSession?.id ?? null);
          if (!outcome) skipped += 1;
          else if (outcome.created) imported += 1;
          else toast.info(alreadyInLibraryMessage(outcome));
        } catch (err) {
          console.error(`Failed to import ${path}:`, err);
          failedNames.push(path.split(/[\\/]/).pop() || path);
        }
      }
      if (imported > 0) {
        toast.success(`Imported ${imported} PDF${imported > 1 ? 's' : ''}`);
      }
      if (failedNames.length > 0) {
        toast.error(`Failed to import ${failedNames.length} file${failedNames.length > 1 ? 's' : ''}: ${failedNames.join(', ')}`);
      }
      if (failedNames.length + skipped < paths.length) {
        window.dispatchEvent(new Event('vault:reload-documents'));
        if (currentSession?.id) window.dispatchEvent(new Event('session:documents-changed'));
      }
    } catch (error) {
      console.error('Failed to import PDFs:', error);
      toast.error(`Failed to import: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  const handleToggleSession = async (doc: Document) => {
    if (!currentSession?.id) return;
    const inSession = sessionDocIds.has(doc.id);
    try {
      if (inSession) {
        await documentService.removeFromSession(currentSession.id, doc.id);
        toast.success(`Removed "${doc.title}" from ${currentSession.title}`);
      } else {
        await documentService.addToSession(currentSession.id, doc.id);
        toast.success(`Added "${doc.title}" to ${currentSession.title}`);
      }
      window.dispatchEvent(new Event('session:documents-changed'));
    } catch (error) {
      console.error('Failed to update session document:', error);
      toast.error('Failed to update session');
    }
  };

  const handleConfirmDelete = async () => {
    if (!confirmDelete) return;
    const target = confirmDelete;
    setConfirmDelete(null);
    try {
      await trashService.moveDocument(target.id);
      setDocuments((prev) => prev.filter((d) => d.id !== target.id));
      toast.showToast('Moved to Trash', 'trash', 8000, { label: 'Undo', onClick: () => void restoreDocument(target.id) });
    } catch (error) {
      console.error('Failed to delete document:', error);
      toast.error('Failed to delete document');
    }
  };

  const restoreDocument = async (id: string): Promise<void> => {
    try {
      await trashService.restoreDocument(id);
    } catch (error) {
      console.error('Failed to restore document:', error);
      toast.error(`Failed to restore document: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  const sortIndicator = (field: LibrarySortField) => {
    if (sortBy !== field) return null;
    return sortDir === 'asc' ? <ArrowUp size={12} strokeWidth={1.75} /> : <ArrowDown size={12} strokeWidth={1.75} />;
  };

  const thButton = `inline-flex items-center gap-1 text-xs font-medium text-[var(--fg-tertiary)] hover:text-[var(--fg-primary)] transition-colors ${FOCUS_RING_CLASS}`;

  return (
    <div className="h-full flex flex-col overflow-hidden">
      {/* Header */}
      <div
        className="shrink-0 px-5 py-3 flex flex-wrap items-center justify-between gap-2.5"
        style={{ borderBottom: '1px solid var(--border-light)' }}
      >
        <div className="flex items-baseline gap-2">
          <h1 className="text-[15px] font-semibold" style={{ color: 'var(--fg-primary)' }}>
            Library
          </h1>
          <span className="text-xs tabular-nums" style={{ color: 'var(--fg-tertiary)' }}>
            {rows.length === documents.length ? `${documents.length} papers` : `${rows.length} of ${documents.length}`}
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
              aria-label="Filter library"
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
            aria-label="Library actions"
            aria-haspopup="menu"
            aria-expanded={libraryMenu !== null}
            data-tooltip={libraryMenu ? '' : 'More actions'}
            disabled={importFolder.isBusy}
            onClick={(e) => setLibraryMenu(libraryMenu ? null : e.currentTarget)}
            className={`w-7 h-7 inline-grid place-items-center rounded-md text-[var(--fg-secondary)] hover:text-[var(--fg-primary)] hover:bg-[var(--bg-active)] aria-expanded:bg-[var(--bg-active)] transition-colors ${FOCUS_RING_CLASS}`}
          >
            <Ellipsis size={15} strokeWidth={1.75} />
          </button>
          <button
            type="button"
            onClick={handleImport}
            className={`h-7 px-2.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 transition-colors bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--on-accent)] whitespace-nowrap ${FOCUS_RING_CLASS}`}
          >
            <FileUp size={13} strokeWidth={1.75} />
            <span>Import PDF</span>
          </button>
        </div>
      </div>

      {isExporting && <ExportDialog onClose={() => setIsExporting(false)} />}
      {importFolder.dialog}
      {libraryMenu && (
        <AnchoredMenu anchor={libraryMenu} onClose={() => setLibraryMenu(null)}>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setLibraryMenu(null);
              importFolder.start();
            }}
            className={`w-full px-2.5 py-1.5 rounded-md text-left text-[13px] font-normal flex items-center gap-2.5 whitespace-nowrap transition-colors ${FOCUS_RING_CLASS}`}
            style={{ color: 'var(--fg-primary)' }}
          >
            <FolderInput size={14} strokeWidth={1.65} style={{ color: 'var(--fg-secondary)' }} />
            <span>Import exported folder…</span>
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setLibraryMenu(null);
              setIsExporting(true);
            }}
            className={`w-full px-2.5 py-1.5 rounded-md text-left text-[13px] font-normal flex items-center gap-2.5 whitespace-nowrap transition-colors ${FOCUS_RING_CLASS}`}
            style={{ color: 'var(--fg-primary)' }}
          >
            <FileDown size={14} strokeWidth={1.65} style={{ color: 'var(--fg-secondary)' }} />
            <span>Export library…</span>
          </button>
        </AnchoredMenu>
      )}

      {/* Table */}
      <div className="flex-1 min-h-0 overflow-auto px-5 pt-1 pb-3">
        {loading ? (
          <div className="py-12 text-center text-sm" style={{ color: 'var(--fg-secondary)' }}>
            Loading library…
          </div>
        ) : documents.length === 0 ? (
          <div className="py-16 text-center space-y-2">
            <BookOpen size={36} strokeWidth={1.5} className="mx-auto" style={{ color: 'var(--fg-tertiary)' }} />
            <p className="text-sm font-medium" style={{ color: 'var(--fg-primary)' }}>
              Your library is empty
            </p>
            <p className="text-xs" style={{ color: 'var(--fg-tertiary)' }}>
              Import PDF files or drag them anywhere into Neutrino.
            </p>
          </div>
        ) : rows.length === 0 ? (
          <div className="py-12 text-center text-sm" style={{ color: 'var(--fg-secondary)' }}>
            No papers match “{query}”.
          </div>
        ) : (
          <table className="w-full border-collapse text-left">
            <thead>
              <tr style={{ borderBottom: '1px solid var(--border)' }}>
                <th className="py-2 pl-2 pr-4 font-medium">
                  <button type="button" className={thButton} onClick={() => toggleSort('title')}>
                    Title {sortIndicator('title')}
                  </button>
                </th>
                {currentSession && (
                  <th className="py-2 px-3 w-36 font-medium">
                    <button type="button" className={thButton} onClick={() => toggleSort('session')}>
                      Session {sortIndicator('session')}
                    </button>
                  </th>
                )}
                <th className="py-2 px-3 w-24 font-medium">
                  <button type="button" className={thButton} onClick={() => toggleSort('progress')}>
                    Progress {sortIndicator('progress')}
                  </button>
                </th>
                <th className="py-2 px-3 w-32 font-medium">
                  <button type="button" className={thButton} onClick={() => toggleSort('updated')}>
                    Updated {sortIndicator('updated')}
                  </button>
                </th>
                <th className="py-2 pl-2 pr-2 w-10" aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {rows.map((doc) => {
                const inSession = sessionDocIds.has(doc.id);
                return (
                  <tr
                    key={doc.id}
                    tabIndex={0}
                    data-peek={`document:${doc.id}`}
                    onClick={() => openDocument(doc)}
                    onKeyDown={(e) => handleRowKeyDown(e, doc)}
                    className={`group cursor-pointer transition-colors hover:bg-[var(--bg-secondary)] data-peeking:bg-[var(--bg-active)] ${FOCUS_RING_CLASS}`}
                    style={{ borderBottom: '1px solid var(--border-light)' }}
                  >
                    <td className="py-2 pl-2 pr-4">
                      <div className="flex items-center gap-2 min-w-0">
                        <BookOpen size={14} strokeWidth={1.75} className="shrink-0" style={{ color: 'var(--fg-tertiary)' }} />
                        <span className="text-[13px] truncate" style={{ color: 'var(--fg-primary)' }}>
                          {doc.title}
                        </span>
                      </div>
                    </td>
                    {currentSession && (
                      <td className="py-2 px-3" onClick={(e) => e.stopPropagation()}>
                        {inSession ? (
                          <span
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] whitespace-nowrap"
                            style={{ backgroundColor: 'var(--bg-tertiary)', color: 'var(--fg-secondary)' }}
                          >
                            <Check size={11} strokeWidth={2} style={{ color: 'var(--accent-glyph)' }} />
                            In session
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => void handleToggleSession(doc)}
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] text-[var(--fg-tertiary)] hover:text-[var(--fg-primary)] hover:bg-[var(--bg-tertiary)] transition-colors ${FOCUS_RING_CLASS}`}
                          >
                            <Plus size={11} strokeWidth={1.75} />
                            Add
                          </button>
                        )}
                      </td>
                    )}
                    <td className="py-2 px-3 text-xs tabular-nums" style={{ color: 'var(--fg-secondary)' }}>
                      {doc.reading_progress > 0 ? `p.${doc.reading_progress}` : '—'}
                    </td>
                    <td className="py-2 px-3 text-xs tabular-nums" style={{ color: 'var(--fg-tertiary)' }}>
                      {formatUpdated(doc.updated_at)}
                    </td>
                    <td className="py-2 pl-2 pr-2 text-right" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        aria-label={`Actions for ${doc.title}`}
                        aria-haspopup="menu"
                        aria-expanded={menuState?.doc.id === doc.id}
                        onClick={(e) =>
                          setMenuState(menuState?.doc.id === doc.id ? null : { anchor: e.currentTarget, doc })
                        }
                        className={`w-6 h-6 inline-grid place-items-center rounded text-[var(--fg-tertiary)] hover:text-[var(--fg-primary)] hover:bg-[var(--bg-active)] transition-colors ${FOCUS_RING_CLASS}`}
                      >
                        <Ellipsis size={14} strokeWidth={1.75} />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {menuState && (
        <AnchoredMenu anchor={menuState.anchor} onClose={() => setMenuState(null)}>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              const target = menuState.doc;
              setMenuState(null);
              openDocument(target);
            }}
            className={`w-full px-2.5 py-1.5 rounded-md text-left text-[13px] font-normal flex items-center gap-2.5 whitespace-nowrap transition-colors ${FOCUS_RING_CLASS}`}
            style={{ color: 'var(--fg-primary)' }}
          >
            <BookOpen size={14} strokeWidth={1.65} style={{ color: 'var(--fg-secondary)' }} />
            <span>Open</span>
          </button>
          <PeekMenuItem isLarge from={menuState.anchor} onPick={() => setMenuState(null)} />
          {currentSession && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                const target = menuState.doc;
                setMenuState(null);
                void handleToggleSession(target);
              }}
              className={`w-full px-2.5 py-1.5 rounded-md text-left text-[13px] font-normal flex items-center gap-2.5 whitespace-nowrap transition-colors ${FOCUS_RING_CLASS}`}
              style={{ color: 'var(--fg-primary)' }}
            >
              {sessionDocIds.has(menuState.doc.id) ? (
                <>
                  <X size={14} strokeWidth={1.65} style={{ color: 'var(--fg-secondary)' }} />
                  <span>Remove from session</span>
                </>
              ) : (
                <>
                  <Plus size={14} strokeWidth={1.65} style={{ color: 'var(--fg-secondary)' }} />
                  <span>Add to session</span>
                </>
              )}
            </button>
          )}
          <div className="my-1" style={{ borderTop: '1px solid var(--border-light)' }} />
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              const target = menuState.doc;
              setMenuState(null);
              setConfirmDelete(target);
            }}
            className={`w-full px-2.5 py-1.5 rounded-md text-left text-[13px] font-normal hover:bg-[var(--danger-bg)] flex items-center gap-2.5 whitespace-nowrap transition-colors ${FOCUS_RING_CLASS}`}
            style={{ color: 'var(--danger)' }}
          >
            <Trash size={14} strokeWidth={1.65} />
            <span>Delete from library</span>
          </button>
        </AnchoredMenu>
      )}

      <ConfirmDialog
        isOpen={confirmDelete !== null}
        title="Move to Trash?"
        message={confirmDelete ? `"${confirmDelete.title}" leaves your library and sessions. You can restore it from Trash.` : ''}
        confirmLabel="Move to Trash"
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setConfirmDelete(null)}
        variant="danger"
      />
    </div>
  );
};

export default LibraryTab;

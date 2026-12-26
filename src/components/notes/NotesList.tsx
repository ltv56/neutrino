import React, { useState, useEffect, useCallback, useRef, useDeferredValue } from 'react';
import { FilePenLine, FolderInput, Plus, Trash, FolderPlus, Folder as FolderIcon, FolderOpen, Ellipsis, Pencil } from 'lucide-react';
import { noteService, folderService, type Note, type Folder } from '@/services';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { useToast } from '@/contexts/ToastContext';
import { moveNote, NOTE_MOVED } from '@/services/noteMove';
import { trashService } from '@/services/trash';
import { useSidebarGroupCollapsed, useNewIds } from '@/hooks';
import { FOCUS_RING_CLASS } from '@/constants/sidebar';
import { matchesFilter } from '@/lib/sidebarFilter';
import SidebarGroupHeader, { HeaderAction } from '@/components/layout/sidebar/SidebarGroupHeader';
import SidebarRow, { SidebarRowAction } from '@/components/layout/sidebar/SidebarRow';
import GroupMessage from '@/components/layout/sidebar/GroupMessage';
import AnchoredMenu from '@/components/layout/sidebar/AnchoredMenu';
import PeekMenuItem from '@/components/peek/PeekMenuItem';
import MoveToSessionMenu from './MoveToSessionMenu';

const INLINE_INPUT_ROW_CLASS = 'mx-1.5 flex h-7 items-center gap-2 rounded-md px-2';

interface NotesListProps {
  sessionId?: string;
  query: string;
  activeNoteId?: string | null;
  onNoteSelect?: (noteId: string, title: string) => void;
  onTotalChange?: (total: number) => void;
}

export const NotesList: React.FC<NotesListProps> = ({
  sessionId,
  query,
  activeNoteId,
  onNoteSelect,
  onTotalChange,
}) => {
  const toast = useToast();
  const { collapsed: isCollapsed, toggle: toggleCollapsed, expand } = useSidebarGroupCollapsed('notes');
  // The header reacts at once; the rows follow in a later render so the chevron does not wait for them.
  const rowsHidden = useDeferredValue(isCollapsed);
  const [notes, setNotes] = useState<Note[]>([]);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(new Set());
  const [isLoading, setIsLoading] = useState(true);
  // Which session's list is on screen; a reload of the same one keeps its rows instead of blanking them.
  const [loadedScope, setLoadedScope] = useState<string | null>(null);
  const scope = sessionId ?? '';
  const listReady = loadedScope === scope;
  const freshNotes = useNewIds(notes.map((n) => n.id), scope, listReady);
  const freshFolders = useNewIds(folders.map((f) => f.id), scope, listReady);
  const [selectedFolderId, setSelectedFolderId] = useState<string | null>(null);
  const [isCreatingFolder, setIsCreatingFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const folderInputRef = useRef<HTMLInputElement>(null);
  const [openFolderMenu, setOpenFolderMenu] = useState<{ folderId: string; anchor: HTMLElement } | null>(null);
  const [openNoteMenu, setOpenNoteMenu] = useState<{ note: Note; anchor: HTMLElement } | null>(null);
  const [moveMenu, setMoveMenu] = useState<{ note: Note; anchor: HTMLElement } | null>(null);
  const [renamingFolderId, setRenamingFolderId] = useState<string | null>(null);
  const [renameFolderName, setRenameFolderName] = useState('');
  const [originalFolderName, setOriginalFolderName] = useState('');
  const renameFolderInputRef = useRef<HTMLInputElement>(null);
  const [confirmFolderDelete, setConfirmFolderDelete] = useState<{
    isOpen: boolean;
    folderId: string;
    folderName: string;
  }>({ isOpen: false, folderId: '', folderName: '' });

  const cancellingFolderRef = useRef(false);

  const loadNotes = useCallback(async () => {
    setIsLoading(true);
    try {
      const [notesResult, foldersResult] = await Promise.all([
        noteService.getAll(sessionId),
        folderService.getAll(sessionId)
      ]);
      setNotes(notesResult);
      setFolders(foldersResult);
      setLoadedScope(sessionId ?? '');
    } catch (err) {
      console.error('Failed to load notes:', err);
    } finally {
      setIsLoading(false);
    }
  }, [sessionId]);

  useEffect(() => {
    loadNotes();
  }, [loadNotes]);

  useEffect(() => {
    onTotalChange?.(notes.length);
  }, [notes.length, onTotalChange]);

  // Listen for note title changes (optimistic update - no DB reload)
  useEffect(() => {
    const handleNoteTitleChanged = (e: CustomEvent) => {
      const { noteId, title } = e.detail;
      // Update title in local state without reloading from DB
      setNotes(prevNotes =>
        prevNotes.map(note =>
          note.id === noteId ? { ...note, title } : note
        )
      );
    };

    window.addEventListener('note-title-changed', handleNoteTitleChanged as EventListener);
    return () => window.removeEventListener('note-title-changed', handleNoteTitleChanged as EventListener);
  }, []);

  // Listen for note creation to auto-select and reload list
  useEffect(() => {
    const handleNoteCreated = () => {
      setSelectedFolderId(null); // Clear folder selection after creating note
      // Reload list when new note is created
      loadNotes();
    };

    window.addEventListener('note-created', handleNoteCreated as EventListener);
    return () => window.removeEventListener('note-created', handleNoteCreated as EventListener);
  }, [loadNotes]);

  useEffect(() => {
    const events = ['note-deleted', NOTE_MOVED];
    events.forEach((name) => window.addEventListener(name, loadNotes));
    return () => events.forEach((name) => window.removeEventListener(name, loadNotes));
  }, [loadNotes]);

  const handleNoteClick = (noteId: string, title: string) => {
    setSelectedFolderId(null); // Clear folder selection when a note is clicked
    onNoteSelect?.(noteId, title);
  };

  const restoreNote = async (noteId: string): Promise<void> => {
    try {
      await trashService.restore(noteId);
    } catch (err) {
      console.error('Failed to restore note:', err);
      toast.error(`Failed to restore note: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  // No confirm step: Undo brings the note back.
  const handleDeleteNote = async (noteId: string): Promise<void> => {
    try {
      await noteService.delete(noteId);

      // closes its tab and reloads this list
      window.dispatchEvent(new CustomEvent('note-deleted', {
        detail: { noteId }
      }));

      toast.showToast('Moved to Trash', 'trash', 8000, { label: 'Undo', onClick: () => restoreNote(noteId) });
    } catch (err) {
      console.error('Failed to delete note:', err);
      const errorMessage = err instanceof Error ? err.message : String(err);
      toast.error(`Failed to delete note: ${errorMessage}`);
    }
  };

  const handleMoveNote = async (noteId: string, targetSessionId: string): Promise<void> => {
    const fail = (what: string, err: unknown): void => {
      console.error(`${what}:`, err);
      toast.error(`${what}: ${err instanceof Error ? err.message : String(err)}`);
    };
    try {
      const { session, undo } = await moveNote(noteId, targetSessionId);
      toast.success(`Moved to ${session}`, 8000, {
        label: 'Undo',
        onClick: () => void undo().catch((err) => fail('Could not undo', err)),
      });
    } catch (err) {
      fail('Could not move the note', err);
    }
  };

  const handleCreateFolder = async () => {
    if (cancellingFolderRef.current) {
      cancellingFolderRef.current = false;
      return;
    }
    if (!newFolderName.trim()) {
      setIsCreatingFolder(false);
      setNewFolderName('');
      return;
    }

    try {
      await folderService.create(newFolderName.trim(), null, sessionId ?? null);
      setNewFolderName('');
      setIsCreatingFolder(false);
      loadNotes();
      toast.success('Folder created successfully');
    } catch (err) {
      console.error('Failed to create folder:', err);
      const errorMessage = err instanceof Error ? err.message : String(err);
      toast.error(`Failed to create folder: ${errorMessage}`);
    }
  };

  const handleCancelCreateFolder = () => {
    cancellingFolderRef.current = true;
    setIsCreatingFolder(false);
    setNewFolderName('');
  };

  // Focus input when creating folder
  useEffect(() => {
    if (isCreatingFolder && folderInputRef.current) {
      folderInputRef.current.focus();
      folderInputRef.current.select();
    }
  }, [isCreatingFolder]);

  // Focus input when renaming folder
  useEffect(() => {
    if (renamingFolderId && renameFolderInputRef.current) {
      renameFolderInputRef.current.focus();
      renameFolderInputRef.current.select();
    }
  }, [renamingFolderId]);

  const closeFolderMenu = useCallback(() => setOpenFolderMenu(null), []);

  const toggleFolder = (folderId: string) => {
    setExpandedFolders(prev => {
      const next = new Set(prev);
      if (next.has(folderId)) {
        next.delete(folderId);
      } else {
        next.add(folderId);
      }
      return next;
    });
  };

  const handleFolderClick = (folderId: string) => {
    setSelectedFolderId(folderId);
    toggleFolder(folderId);
  };

  const handleRenameFolder = async () => {
    if (!renamingFolderId || !renameFolderName.trim()) {
      setRenamingFolderId(null);
      setRenameFolderName('');
      setOriginalFolderName('');
      return;
    }

    // Check if name actually changed
    if (renameFolderName.trim() === originalFolderName.trim()) {
      setRenamingFolderId(null);
      setRenameFolderName('');
      setOriginalFolderName('');
      return;
    }

    try {
      await folderService.update(renamingFolderId, renameFolderName.trim());
      setRenamingFolderId(null);
      setRenameFolderName('');
      setOriginalFolderName('');
      loadNotes();
      toast.success('Folder renamed successfully');
    } catch (err) {
      console.error('Failed to rename folder:', err);
      const errorMessage = err instanceof Error ? err.message : String(err);
      toast.error(`Failed to rename folder: ${errorMessage}`);
    }
  };

  const handleDeleteFolder = async () => {
    const { folderId } = confirmFolderDelete;

    try {
      await folderService.delete(folderId);
      loadNotes();
      setConfirmFolderDelete({ isOpen: false, folderId: '', folderName: '' });
      toast.success('Folder deleted successfully');
    } catch (err) {
      console.error('Failed to delete folder:', err);
      const errorMessage = err instanceof Error ? err.message : String(err);
      toast.error(`Failed to delete folder: ${errorMessage}`);
      setConfirmFolderDelete({ isOpen: false, folderId: '', folderName: '' });
    }
  };

  const cancelFolderDelete = () => {
    setConfirmFolderDelete({ isOpen: false, folderId: '', folderName: '' });
  };

  const isFiltering = query.trim() !== '';
  const visibleNotes = notes.filter(note => matchesFilter(note.title || 'Untitled', query));

  // Group notes by folder; a folder not listed here (another session's) would hide the note, so use root.
  const listedFolderIds = new Set(folders.map(f => f.id));
  const notesByFolder = visibleNotes.reduce((acc, note) => {
    const folderId = note.folder_id && listedFolderIds.has(note.folder_id) ? note.folder_id : 'root';
    if (!acc[folderId]) {
      acc[folderId] = [];
    }
    acc[folderId].push(note);
    return acc;
  }, {} as Record<string, Note[]>);

  // While filtering, only folders holding a match are shown, opened.
  const visibleFolders = isFiltering ? folders.filter(f => (notesByFolder[f.id] || []).length > 0) : folders;

  const renderNote = (note: Note, depth: number): React.ReactNode => (
    <SidebarRow
      key={note.id}
      title={note.title || 'Untitled'}
      peek={`note:${note.id}`}
      depth={depth}
      enter={freshNotes.has(note.id)}
      selected={activeNoteId === note.id}
      onClick={() => handleNoteClick(note.id, note.title)}
      actions={
        <SidebarRowAction
          label={`Actions for ${note.title || 'Untitled'}`}
          menuOpen={openNoteMenu?.note.id === note.id}
          onClick={(e) =>
            setOpenNoteMenu(
              openNoteMenu?.note.id === note.id ? null : { note, anchor: e.currentTarget as HTMLElement }
            )
          }
        >
          <Ellipsis size={13} strokeWidth={1.75} />
        </SidebarRowAction>
      }
    />
  );

  return (
    <div>
      <SidebarGroupHeader title="Notes" count={visibleNotes.length} collapsed={isCollapsed} onToggle={toggleCollapsed}>
        <HeaderAction
          icon={FolderPlus}
          label="New folder"
          onClick={() => {
            expand();
            setIsCreatingFolder(true);
          }}
        />
        <HeaderAction
          icon={Plus}
          label="New note"
          onClick={() => {
            // Dispatch create note event with folder context
            window.dispatchEvent(new CustomEvent('workspace:create-note', {
              detail: { folderId: selectedFolderId }
            }));
          }}
        />
      </SidebarGroupHeader>

      {/* Notes and Folders list */}
      {!rowsHidden && (
        <div className="motion-fade" onClick={() => setSelectedFolderId(null)}>
          {isLoading && !listReady ? (
            <GroupMessage text="Loading…" />
          ) : notes.length === 0 && folders.length === 0 && !isCreatingFolder ? (
            <GroupMessage text="No notes yet" />
          ) : isFiltering && visibleNotes.length === 0 ? (
            <GroupMessage text="No matches" />
          ) : (
            <div
              className="py-1"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Inline folder creation input */}
              {isCreatingFolder && (
                <div className={INLINE_INPUT_ROW_CLASS} style={{ backgroundColor: 'var(--bg-tertiary)' }}>
                  <FolderIcon size={14} className="shrink-0" style={{ color: 'var(--fg-tertiary)' }} />
                  <input
                    ref={folderInputRef}
                    type="text"
                    value={newFolderName}
                    onChange={(e) => setNewFolderName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        handleCreateFolder();
                      } else if (e.key === 'Escape') {
                        e.preventDefault();
                        handleCancelCreateFolder();
                      }
                    }}
                    onBlur={handleCreateFolder}
                    placeholder="Folder name"
                    aria-label="Folder name"
                    className="min-w-0 flex-1 bg-transparent outline-none text-[13px]"
                    style={{ color: 'var(--fg-primary)', border: 'none', padding: 0 }}
                  />
                </div>
              )}

              {/* Render folders */}
              {visibleFolders.map((folder) => {
                const isExpanded = isFiltering || expandedFolders.has(folder.id);
                const folderNotes = notesByFolder[folder.id] || [];

                return (
                  <div key={folder.id}>
                    {renamingFolderId === folder.id ? (
                      <div className={INLINE_INPUT_ROW_CLASS} style={{ backgroundColor: 'var(--bg-tertiary)' }}>
                        <FolderIcon size={14} className="shrink-0" style={{ color: 'var(--fg-tertiary)' }} />
                        <input
                          ref={renameFolderInputRef}
                          type="text"
                          value={renameFolderName}
                          onChange={(e) => setRenameFolderName(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              handleRenameFolder();
                            } else if (e.key === 'Escape') {
                              e.preventDefault();
                              setRenamingFolderId(null);
                              setRenameFolderName('');
                              setOriginalFolderName('');
                            }
                          }}
                          onBlur={handleRenameFolder}
                          aria-label="Folder name"
                          className="min-w-0 flex-1 bg-transparent outline-none text-[13px]"
                          style={{ color: 'var(--fg-primary)', border: 'none', padding: 0 }}
                        />
                      </div>
                    ) : (
                      <SidebarRow
                        icon={isExpanded ? FolderOpen : FolderIcon}
                        title={folder.name}
                        expanded={isExpanded}
                        enter={freshFolders.has(folder.id)}
                        selected={selectedFolderId === folder.id}
                        onClick={() => handleFolderClick(folder.id)}
                        meta={folderNotes.length}
                        actions={
                          <>
                            <SidebarRowAction
                              label="Folder options"
                              menuOpen={openFolderMenu?.folderId === folder.id}
                              onClick={(e) => {
                                const anchor = e.currentTarget as HTMLElement;
                                setOpenFolderMenu(
                                  openFolderMenu?.folderId === folder.id ? null : { folderId: folder.id, anchor }
                                );
                              }}
                            >
                              <Ellipsis size={13} strokeWidth={1.75} />
                            </SidebarRowAction>

                            {openFolderMenu?.folderId === folder.id && (
                              <AnchoredMenu anchor={openFolderMenu.anchor} onClose={closeFolderMenu}>
                                <button
                                  role="menuitem"
                                  onClick={() => {
                                    setRenamingFolderId(folder.id);
                                    setRenameFolderName(folder.name);
                                    setOriginalFolderName(folder.name);
                                    setOpenFolderMenu(null);
                                  }}
                                  className={`w-full px-3 py-1.5 text-left text-xs flex items-center gap-2 ${FOCUS_RING_CLASS}`}
                                  style={{ color: 'var(--fg-primary)' }}
                                >
                                  <Pencil size={12} strokeWidth={1.75} />
                                  Rename
                                </button>
                                <button
                                  role="menuitem"
                                  onClick={() => {
                                    setConfirmFolderDelete({ isOpen: true, folderId: folder.id, folderName: folder.name });
                                    setOpenFolderMenu(null);
                                  }}
                                  className={`w-full px-3 py-1.5 text-left text-xs flex items-center gap-2 ${FOCUS_RING_CLASS}`}
                                  style={{ color: 'var(--danger)' }}
                                >
                                  <Trash size={12} strokeWidth={1.75} />
                                  Delete
                                </button>
                              </AnchoredMenu>
                            )}
                          </>
                        }
                      />
                    )}

                    {/* Folder notes (when expanded) */}
                    {isExpanded && folderNotes.map((note) => renderNote(note, 1))}
                  </div>
                );
              })}

              {/* Root notes (notes without folder) */}
              {(notesByFolder['root'] || []).length > 0 && (
                <div className="mt-1">
                  {(notesByFolder['root'] || []).map((note) => renderNote(note, 0))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {openNoteMenu && (
        <AnchoredMenu anchor={openNoteMenu.anchor} onClose={() => setOpenNoteMenu(null)}>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              const target = openNoteMenu.note;
              setOpenNoteMenu(null);
              handleNoteClick(target.id, target.title);
            }}
            className={`w-full px-3 py-1.5 text-left text-xs flex items-center gap-2 whitespace-nowrap ${FOCUS_RING_CLASS}`}
            style={{ color: 'var(--fg-primary)' }}
          >
            <FilePenLine size={12} strokeWidth={1.75} />
            <span>Open</span>
          </button>
          <PeekMenuItem from={openNoteMenu.anchor} onPick={() => setOpenNoteMenu(null)} />
          <button
            type="button"
            role="menuitem"
            aria-haspopup="menu"
            onClick={() => {
              setMoveMenu(openNoteMenu);
              setOpenNoteMenu(null);
            }}
            className={`w-full px-3 py-1.5 text-left text-xs flex items-center gap-2 whitespace-nowrap ${FOCUS_RING_CLASS}`}
            style={{ color: 'var(--fg-primary)' }}
          >
            <FolderInput size={12} strokeWidth={1.75} />
            <span>Move to session…</span>
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              const target = openNoteMenu.note;
              setOpenNoteMenu(null);
              handleDeleteNote(target.id);
            }}
            className={`w-full px-3 py-1.5 text-left text-xs flex items-center gap-2 whitespace-nowrap ${FOCUS_RING_CLASS}`}
            style={{ color: 'var(--danger)' }}
          >
            <Trash size={12} strokeWidth={1.75} />
            <span>Delete note</span>
          </button>
        </AnchoredMenu>
      )}

      {moveMenu && (
        <MoveToSessionMenu
          anchor={moveMenu.anchor}
          sessionId={moveMenu.note.session_id ?? null}
          onPick={(target) => {
            setMoveMenu(null);
            void handleMoveNote(moveMenu.note.id, target);
          }}
          onClose={() => setMoveMenu(null)}
        />
      )}

      {/* Confirm Delete Folder Dialog */}
      <ConfirmDialog
        isOpen={confirmFolderDelete.isOpen}
        title="Delete folder"
        message={`Are you sure you want to delete "${confirmFolderDelete.folderName}"? All notes in this folder will be moved to root. This action cannot be undone.`}
        confirmLabel="Delete"
        cancelLabel="Cancel"
        onConfirm={handleDeleteFolder}
        onCancel={cancelFolderDelete}
        variant="danger"
      />
    </div>
  );
};

export default NotesList;

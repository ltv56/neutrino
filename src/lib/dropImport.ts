export type DropTarget = 'session' | 'library';

export interface Point {
  x: number;
  y: number;
}

export interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface DropImportOutcome {
  documentId: string;
  filePath: string;
  created: boolean;
  addedToSession: boolean;
  restored?: boolean;
}

export interface DropUndoPlan {
  removeFromSessionIds: string[];
  deleteDocuments: Array<{ id: string; filePath: string }>;
}

export interface DropSummary {
  message: string;
  type: 'success' | 'info';
  undoPlan: DropUndoPlan | null;
}

export function filterPdfPaths(paths: string[]): string[] {
  return paths.filter((path) => path.toLowerCase().endsWith('.pdf'));
}

// Tauri drag-drop coordinates are physical pixels; scale by DPR to match DOM rects.
export function resolveDropTarget(
  position: Point | undefined,
  libraryZoneRect: Rect | null,
  hasSession: boolean,
  devicePixelRatio = 1
): DropTarget {
  if (!hasSession) return 'library';
  if (!position || !libraryZoneRect) return 'session';

  const dpr = devicePixelRatio > 0 ? devicePixelRatio : 1;
  const x = position.x / dpr;
  const y = position.y / dpr;

  const insideLibrary =
    x >= libraryZoneRect.left &&
    x <= libraryZoneRect.right &&
    y >= libraryZoneRect.top &&
    y <= libraryZoneRect.bottom;

  return insideLibrary ? 'library' : 'session';
}

export function summarizeDropOutcomes(
  outcomes: DropImportOutcome[],
  target: DropTarget,
  sessionTitle?: string
): DropSummary {
  const createdDocs = outcomes.filter((o) => o.created);
  const linkedExisting = outcomes.filter((o) => !o.created && o.addedToSession);
  const removeFromSessionIds = outcomes
    .filter((o) => o.addedToSession)
    .map((o) => o.documentId);
  const deleteDocuments = createdDocs.map((o) => ({
    id: o.documentId,
    filePath: o.filePath,
  }));

  const hasUndoableWork = removeFromSessionIds.length > 0 || deleteDocuments.length > 0;
  const undoPlan: DropUndoPlan | null = hasUndoableWork
    ? { removeFromSessionIds, deleteDocuments }
    : null;

  const restored = outcomes.filter((o) => o.restored);
  if (restored.length > 0) {
    const others = outcomes.filter((o) => !o.restored);
    if (others.length > 0) {
      const base = summarizeDropOutcomes(others, target, sessionTitle);
      return { type: base.type, message: `${base.message}. Restored ${restored.length} from Trash`, undoPlan };
    }
    const what = restored.length === 1 ? 'Restored from Trash' : `Restored ${restored.length} PDFs from Trash`;
    const added = target === 'session' && sessionTitle && removeFromSessionIds.length > 0;
    return { type: 'info', message: added ? `${what}, added to "${sessionTitle}"` : what, undoPlan };
  }

  if (!hasUndoableWork) {
    return {
      type: 'info',
      message:
        outcomes.length === 1
          ? 'Already in your library'
          : 'All PDFs are already in your library',
      undoPlan: null,
    };
  }

  if (target === 'session' && sessionTitle) {
    if (createdDocs.length > 0 && linkedExisting.length === 0) {
      const count = createdDocs.length;
      return {
        type: 'success',
        message: `Added ${count} PDF${count > 1 ? 's' : ''} to "${sessionTitle}"`,
        undoPlan,
      };
    }
    if (createdDocs.length === 0 && linkedExisting.length > 0) {
      const count = linkedExisting.length;
      return {
        type: 'info',
        message:
          count === 1
            ? `Already in library, added to "${sessionTitle}"`
            : `Already in library, added ${count} PDFs to "${sessionTitle}"`,
        undoPlan,
      };
    }
    const total = createdDocs.length + linkedExisting.length;
    return {
      type: 'success',
      message: `Added ${total} PDFs to "${sessionTitle}" (${createdDocs.length} new, ${linkedExisting.length} from library)`,
      undoPlan,
    };
  }

  const count = createdDocs.length;
  return {
    type: 'success',
    message: `Imported ${count} PDF${count > 1 ? 's' : ''} to Library`,
    undoPlan,
  };
}

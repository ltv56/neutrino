export {};

declare global {
  interface Window {
    __lastNoteActivated?: { noteId: string } | null;
    __lastDocumentActivated?: { documentId: string } | null;
    __activeWorkspaceTab?: { type?: string; documentId?: string; noteId?: string } | null;
    __debugCaptureContext?: () => unknown;
    __debugPhasePersistence?: () => unknown;
    __debugSaveTabState?: () => unknown;
  }
}

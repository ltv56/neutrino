import { useCallback } from 'react';
import { useSessionsContext } from './sessions';
import { useToast } from '@/contexts/ToastContext';
import { pdfService, documentService, alreadyInLibraryMessage } from '@/services';

// pick one PDF and add it to the library and the current session
export function useImportPdf(): () => Promise<void> {
  const { currentSession } = useSessionsContext();
  const toast = useToast();
  const sessionId = currentSession?.id;

  return useCallback(async () => {
    try {
      const selected = await pdfService.openFilePicker(false);
      if (!selected || Array.isArray(selected)) return;

      const outcome = await documentService.importPDF(selected, sessionId);
      if (!outcome) return;
      if (outcome.created) toast.success(`Imported "${outcome.document.title}"`);
      else toast.info(alreadyInLibraryMessage(outcome));

      window.dispatchEvent(new Event('vault:reload-documents'));
      window.dispatchEvent(new Event('session:documents-changed'));
    } catch (error) {
      console.error('[ImportPdf] Failed:', error);
      toast.error(`Failed to import: ${error instanceof Error ? error.message : String(error)}`);
    }
  }, [sessionId, toast]);
}

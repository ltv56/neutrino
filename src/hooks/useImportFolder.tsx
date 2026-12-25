import React, { useState } from 'react';
import { ImportDialog } from '@/components/export/ImportDialog';
import { saveToastForReload } from '@/lib/reloadToast';
import { importDone } from '@/lib/importSummary';
import { importService, type ImportPreview, type OnDifferent } from '@/services/imports';

interface ImportFolder {
  /** Opens the system folder picker, then the dialog. */
  start: () => void;
  isBusy: boolean;
  dialog: React.ReactNode;
}

export function useImportFolder(): ImportFolder {
  const [isOpen, setIsOpen] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [error, setError] = useState<string | null>(null);

  const pick = async (): Promise<void> => {
    setIsBusy(true);
    try {
      if (!(await importService.pick())) return;
      setPreview(null);
      setError(null);
      setIsOpen(true);
      setPreview(await importService.preview());
    } catch (err) {
      setPreview(null);
      setError(String(err));
      setIsOpen(true);
    } finally {
      setIsBusy(false);
    }
  };

  const run = async (onDifferent: OnDifferent): Promise<void> => {
    setIsBusy(true);
    setError(null);
    try {
      const report = await importService.run(onDifferent);
      saveToastForReload(importDone(report, onDifferent));
      // every list may have changed, and an open note would save its old text over an imported one
      window.location.reload();
    } catch (err) {
      console.error('Failed to import:', err);
      setError(String(err));
      setIsBusy(false);
    }
  };

  return {
    start: () => void pick(),
    isBusy,
    dialog: isOpen ? (
      <ImportDialog
        preview={preview}
        error={error}
        isBusy={isBusy}
        onPickAgain={() => void pick()}
        onImport={(choice) => void run(choice)}
        onClose={() => setIsOpen(false)}
      />
    ) : null,
  };
}

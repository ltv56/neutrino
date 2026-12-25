import React, { useEffect, useMemo, useState } from 'react';
import { Dialog } from '@/components/ui/Dialog';
import { useToast } from '@/contexts/ToastContext';
import { useHighlightColors } from '@/hooks/useHighlightColors';
import { buildExport, countOf, type ExportChoices, type ExportSource } from '@/lib/exportBundle';
import { colorLabel } from '@/lib/highlightColors';
import { otherSessionOf } from '@/lib/highlightFilter';
import { documentService, highlightService, noteService } from '@/services';
import { exportService } from '@/services/exports';
import { Choice, ChoiceGroup, MAIN_BUTTON, PLAIN_BUTTON } from './dialogParts';

interface ExportDialogProps {
  /** Without one, the whole library. */
  session?: { id: string; title: string };
  onClose: () => void;
}

interface Loaded extends ExportSource {
  pdfBytes: number;
}

async function load(session: ExportDialogProps['session']): Promise<Loaded> {
  const [notes, documents] = await Promise.all([
    noteService.getAll(session?.id),
    session ? documentService.getBySession(session.id) : documentService.getAll(),
  ]);
  const [papers, pdfBytes] = await Promise.all([
    Promise.all(
      documents.map(async ({ id, title }) => {
        const highlights = await highlightService.getByDocument(id);
        // what another session marked on the same paper is not part of this one
        return { id, title, highlights: highlights.filter((h) => !otherSessionOf(h, session?.id)) };
      })
    ),
    exportService.sizeOfPdfs(documents.map((d) => d.id)),
  ]);
  return { title: session?.title ?? 'Neutrino library', notes, papers, pdfBytes };
}

// What the choices above do not say by themselves
function exportHint({ highlights, pdfs, as }: ExportChoices, hasHighlights: boolean): string | null {
  if (pdfs) return `PDF files are copied, not converted to Markdown.${as === 'file' ? ' Everything is saved in one folder.' : ''}`;
  if (as === 'file') return "A single file can't be imported back into Neutrino.";
  return highlights && hasHighlights ? 'To restore highlights on another computer, include the PDF files.' : null;
}

/** Picks what to export and in which shape; the place is asked for next, by the system. */
export const ExportDialog: React.FC<ExportDialogProps> = ({ session, onClose }) => {
  const toast = useToast();
  const preferences = useHighlightColors();
  const [source, setSource] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isWriting, setIsWriting] = useState(false);
  const [choices, setChoices] = useState<ExportChoices>({ notes: true, highlights: true, pdfs: false, as: 'folder' });
  const [sessionAtOpen] = useState(session);

  useEffect(() => {
    let isStale = false;
    load(sessionAtOpen)
      .then((loaded) => !isStale && setSource(loaded))
      .catch((err) => {
        console.error('Failed to read what to export:', err);
        if (!isStale) setError('Could not read what to export.');
      });
    return () => {
      isStale = true;
    };
  }, [sessionAtOpen]);

  const toggle = (key: 'notes' | 'highlights' | 'pdfs') => (): void => setChoices((prev) => ({ ...prev, [key]: !prev[key] }));
  const highlightCount = source?.papers.reduce((sum, p) => sum + p.highlights.length, 0) ?? 0;
  const markedPapers = source?.papers.filter((p) => p.highlights.length > 0).length ?? 0;
  const output = useMemo(
    () => (source ? buildExport(source, choices, (color) => colorLabel(preferences, color)) : null),
    [source, choices, preferences]
  );
  const isEmpty = !output || (output.files.length === 0 && output.documentIds.length === 0);

  const hint = isEmpty ? 'Nothing to export. Select at least one item.' : exportHint(choices, highlightCount > 0);

  const write = async (): Promise<void> => {
    if (!source || !output) return;
    setIsWriting(true);
    setError(null);
    try {
      const done = await exportService.write(source.title, output.files, output.documentIds, {
        sessionId: sessionAtOpen?.id,
        notes: choices.notes,
        highlights: choices.highlights,
      });
      if (!done) return;
      const what = [
        choices.notes && source.notes.length > 0 && countOf(source.notes.length, 'note'),
        choices.highlights && highlightCount > 0 && countOf(highlightCount, 'highlight'),
        choices.pdfs && countOf(source.papers.length - done.missing_pdfs, 'PDF'),
      ].filter(Boolean);
      const missing = done.missing_pdfs > 0 ? `. ${countOf(done.missing_pdfs, 'PDF')} could not be found` : '';
      toast.success(`Exported ${what.join(', ')}${missing}`, 8000, {
        label: 'Open folder',
        onClick: () => void exportService.openLast().catch((err) => toast.error(String(err))),
      });
      onClose();
    } catch (err) {
      console.error('Failed to export:', err);
      setError(String(err));
    } finally {
      setIsWriting(false);
    }
  };

  const title = session ? 'Export session' : 'Export library';
  return (
    <Dialog isOpen onClose={onClose} ariaLabel={title} dismissible={!isWriting} style={{ width: '380px', maxWidth: '90vw' }}>
      <form
        className="p-5"
        onSubmit={(e) => {
          e.preventDefault();
          void write();
        }}
      >
        <h2 className="text-sm font-semibold" style={{ color: 'var(--fg-primary)' }}>
          {title}
        </h2>
        <p className="mb-3 truncate text-xs" style={{ color: 'var(--fg-tertiary)' }}>
          {session?.title ?? 'All notes and papers'}
        </p>
        <ChoiceGroup title="Include">
          <Choice type="checkbox" label="Notes" detail={source ? countOf(source.notes.length, 'note') : undefined} checked={choices.notes} onChange={toggle('notes')} />
          <Choice
            type="checkbox"
            label="Highlights and comments"
            detail={source ? (highlightCount > 0 ? `${countOf(highlightCount, 'highlight')} in ${countOf(markedPapers, 'paper')}` : '0 highlights') : undefined}
            checked={choices.highlights}
            onChange={toggle('highlights')}
          />
          <Choice
            type="checkbox"
            label="PDF files"
            detail={source ? `${countOf(source.papers.length, 'file')}, ${(source.pdfBytes / 1e6).toFixed(1)} MB` : undefined}
            checked={choices.pdfs}
            onChange={toggle('pdfs')}
          />
        </ChoiceGroup>
        <ChoiceGroup title="Format">
          <Choice type="radio" name="export-as" label="Separate Markdown files" checked={choices.as === 'folder'} onChange={() => setChoices((prev) => ({ ...prev, as: 'folder' }))} />
          <Choice type="radio" name="export-as" label="Single Markdown file" checked={choices.as === 'file'} onChange={() => setChoices((prev) => ({ ...prev, as: 'file' }))} />
        </ChoiceGroup>
        {(error || (source && hint)) && (
          <p role="status" className="mb-3 break-words text-xs" style={{ color: error ? 'var(--danger)' : 'var(--fg-tertiary)' }}>
            {error ?? hint}
          </p>
        )}
        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            disabled={isWriting}
            className={PLAIN_BUTTON}
          >
            Cancel
          </button>
          <button type="submit" disabled={isEmpty || isWriting} className={MAIN_BUTTON}>
            Export…
          </button>
        </div>
      </form>
    </Dialog>
  );
};

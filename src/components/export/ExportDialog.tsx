import React, { useEffect, useMemo, useState } from 'react';
import { Dialog } from '@/components/ui/Dialog';
import { FOCUS_RING_CLASS } from '@/constants/sidebar';
import { useToast } from '@/contexts/ToastContext';
import { useHighlightColors } from '@/hooks/useHighlightColors';
import { buildExport, countOf, type ExportChoices, type ExportSource } from '@/lib/exportBundle';
import { colorLabel } from '@/lib/highlightColors';
import { otherSessionOf } from '@/lib/highlightFilter';
import { documentService, highlightService, noteService } from '@/services';
import { exportService } from '@/services/exports';

interface ExportDialogProps {
  /** Without one, the whole library. */
  session?: { id: string; title: string };
  onClose: () => void;
}

interface Loaded extends ExportSource {
  pdfBytes: number;
}

const BUTTON = `h-7 px-3 rounded-md text-xs font-medium transition-colors disabled:opacity-45 disabled:cursor-not-allowed ${FOCUS_RING_CLASS}`;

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

const Choice: React.FC<{ type: 'checkbox' | 'radio'; label: string; detail?: string; checked: boolean; disabled?: boolean; onChange: () => void }> = ({
  type,
  label,
  detail,
  checked,
  disabled,
  onChange,
}) => (
  <label className={`flex items-center gap-2 py-1 text-[13px] ${disabled ? 'opacity-50' : 'cursor-pointer'}`} style={{ color: 'var(--fg-primary)' }}>
    <input
      type={type}
      name={type === 'radio' ? 'export-as' : undefined}
      checked={checked}
      disabled={disabled}
      onChange={onChange}
      style={{ accentColor: 'var(--accent)' }}
    />
    <span>{label}</span>
    {detail && (
      <span className="text-xs tabular-nums" style={{ color: 'var(--fg-tertiary)' }}>
        {detail}
      </span>
    )}
  </label>
);

const Group: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <fieldset className="mb-3">
    <legend className="mb-0.5 text-xs" style={{ color: 'var(--fg-tertiary)' }}>
      {title}
    </legend>
    {children}
  </fieldset>
);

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
        <Group title="Include">
          <Choice type="checkbox" label="Notes" detail={source ? String(source.notes.length) : undefined} checked={choices.notes} onChange={toggle('notes')} />
          <Choice
            type="checkbox"
            label="Highlights and comments"
            detail={source ? (highlightCount > 0 ? `${highlightCount} in ${countOf(markedPapers, 'paper')}` : '0') : undefined}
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
        </Group>
        <Group title="Save as">
          <Choice type="radio" label="Folder of Markdown files" checked={choices.as === 'folder'} onChange={() => setChoices((prev) => ({ ...prev, as: 'folder' }))} />
          <Choice type="radio" label="One Markdown file" checked={choices.as === 'file'} onChange={() => setChoices((prev) => ({ ...prev, as: 'file' }))} />
        </Group>
        {(error || (source && isEmpty)) && (
          <p role="status" className="mb-3 break-words text-xs" style={{ color: error ? 'var(--danger)' : 'var(--fg-tertiary)' }}>
            {error ?? 'Nothing to export with these choices.'}
          </p>
        )}
        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            disabled={isWriting}
            className={`${BUTTON} hover:bg-[var(--bg-active)]`}
            style={{ color: 'var(--fg-secondary)' }}
          >
            Cancel
          </button>
          <button type="submit" disabled={isEmpty || isWriting} className={`${BUTTON} bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--on-accent)]`}>
            Choose where…
          </button>
        </div>
      </form>
    </Dialog>
  );
};

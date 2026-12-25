import React, { useState } from 'react';
import { Dialog } from '@/components/ui/Dialog';
import { countOf } from '@/lib/exportBundle';
import { listNames, summarizeImport } from '@/lib/importSummary';
import type { ImportPreview, OnDifferent } from '@/services/imports';
import { Choice, ChoiceGroup, MAIN_BUTTON, PLAIN_BUTTON } from './dialogParts';

interface ImportDialogProps {
  /** Null while the folder is read, or when it could not be. */
  preview: ImportPreview | null;
  error: string | null;
  isBusy: boolean;
  onPickAgain: () => void;
  onImport: (onDifferent: OnDifferent) => void;
  onClose: () => void;
}

const CHOICES: { value: OnDifferent; label: string; detail: string }[] = [
  { value: 'keep', label: 'Skip', detail: 'Keep the version in your library' },
  { value: 'both', label: 'Keep both', detail: 'Add the imported version as a copy' },
  { value: 'replace', label: 'Replace', detail: 'Use the imported version' },
];

const formatDate = (iso: string): string =>
  new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

/** What importing the folder would do. Nothing is written before Import. */
export const ImportDialog: React.FC<ImportDialogProps> = ({ preview, error, isBusy, onPickAgain, onImport, onClose }) => {
  const [onDifferent, setOnDifferent] = useState<OnDifferent>('keep');
  const isReading = !preview && !error;
  const summary = preview && summarizeImport(preview.report);
  const canImport = !!summary && (summary.added !== null || (summary.different.length > 0 && onDifferent !== 'keep'));
  const hasChoice = !!summary && (summary.added !== null || summary.different.length > 0);
  const differing = preview ? preview.report.different_notes.length + preview.report.different_highlights.length : 0;
  const isAllHere = summary && !hasChoice && summary.missingPapers.length === 0 && preview.report.in_trash === 0;

  return (
    <Dialog isOpen onClose={onClose} ariaLabel="Import exported folder" dismissible={!isBusy || isReading} style={{ width: '400px', maxWidth: '90vw' }}>
      <form
        className="p-5"
        onSubmit={(e) => {
          e.preventDefault();
          if (canImport) onImport(onDifferent);
          else if (error) onPickAgain();
        }}
      >
        <h2 className="text-sm font-semibold" style={{ color: 'var(--fg-primary)' }}>
          Import exported folder
        </h2>
        {preview && (
          <p className="truncate text-xs" style={{ color: 'var(--fg-tertiary)' }}>
            {preview.name}, exported {formatDate(preview.exported_at)}
          </p>
        )}

        {isReading && (
          <p role="status" className="mt-3 text-[13px]" style={{ color: 'var(--fg-secondary)' }}>
            Reading folder…
          </p>
        )}
        {summary && (
          <div className="mt-3 space-y-1.5 text-[13px]" style={{ color: 'var(--fg-secondary)' }}>
            {summary.added && <p style={{ color: 'var(--fg-primary)' }}>{summary.added}</p>}
            {isAllHere ? <p>Everything in this folder is already in your library.</p> : summary.skipped.map((text) => <p key={text}>{text}</p>)}
            {summary.missingPapers.length > 0 && (
              <div>
                <p>
                  {countOf(summary.missingPapers.length, 'paper')}
                  {preview.report.waiting_highlights > 0 && ` and ${countOf(preview.report.waiting_highlights, 'highlight')}`} will be skipped
                  because PDF files are missing.
                </p>
                <p className="mt-0.5 break-words text-xs" style={{ color: 'var(--fg-tertiary)' }}>
                  {listNames(summary.missingPapers)}. To include them, import the PDFs, then import this folder again.
                </p>
              </div>
            )}
          </div>
        )}

        {summary && differing > 0 && (
          <div className="mt-4 border-t pt-3" style={{ borderColor: 'var(--border)' }}>
            <p className="text-[13px]" style={{ color: 'var(--fg-primary)' }}>
              {countOf(differing, 'item')} already {differing === 1 ? 'exists' : 'exist'} with different content
            </p>
            <p className="mb-2 mt-0.5 break-words text-xs" style={{ color: 'var(--fg-tertiary)' }}>
              {listNames(summary.different)}
            </p>
            <ChoiceGroup title="What do you want to do?">
              {CHOICES.map(({ value, label, detail }) => (
                <Choice key={value} type="radio" name="on-different" label={label} detail={detail} checked={onDifferent === value} onChange={() => setOnDifferent(value)} />
              ))}
            </ChoiceGroup>
          </div>
        )}

        {error && (
          <p role="alert" className="mt-3 break-words text-[13px]" style={{ color: 'var(--danger)' }}>
            {error}
          </p>
        )}

        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={onClose} disabled={isBusy && !isReading} className={PLAIN_BUTTON}>
            {hasChoice || !preview ? 'Cancel' : 'Close'}
          </button>
          {hasChoice && (
            <button type="submit" disabled={!canImport || isBusy} className={MAIN_BUTTON}>
              {isBusy ? 'Importing…' : 'Import'}
            </button>
          )}
          {!preview && error && (
            <button type="submit" disabled={isBusy} className={MAIN_BUTTON}>
              Select another folder…
            </button>
          )}
        </div>
      </form>
    </Dialog>
  );
};

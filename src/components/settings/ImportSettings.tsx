import React from 'react';
import { useImportFolder } from '@/hooks/useImportFolder';
import { FOCUS_RING_CLASS } from '@/constants/sidebar';

export const ImportSettings: React.FC = () => {
  const { start, isBusy, dialog } = useImportFolder();
  return (
    <>
      <div
        className="pt-3 text-[11px] font-semibold uppercase tracking-wider"
        style={{ color: 'var(--fg-tertiary)', borderColor: 'transparent' }}
      >
        Import
      </div>
      <div className="py-3 flex items-center justify-between gap-4" style={{ borderColor: 'var(--border-light)' }}>
        <div>
          <div className="text-[13px] font-medium text-[var(--fg-primary)]">Import exported folder</div>
          <div className="text-xs mt-0.5 text-[var(--fg-tertiary)]">Add notes, highlights and PDFs from a folder exported by Neutrino.</div>
        </div>
        <button
          type="button"
          disabled={isBusy}
          onClick={start}
          className={`h-7 px-2.5 shrink-0 rounded-md text-xs border border-[var(--border)] bg-[var(--bg-secondary)] text-[var(--fg-primary)] hover:bg-[var(--bg-active)] transition-colors disabled:opacity-50 ${FOCUS_RING_CLASS}`}
        >
          Select folder…
        </button>
      </div>
      {dialog}
    </>
  );
};

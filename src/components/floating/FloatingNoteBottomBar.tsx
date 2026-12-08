import React from 'react';
import { Check } from 'lucide-react';

interface FloatingNoteBottomBarProps {
  content: string;
  targetLabel?: string;
  saveSuccess: boolean;
  isSaving: boolean;
  onClear: () => void;
  onSave: () => void;
}

export const FloatingNoteBottomBar: React.FC<FloatingNoteBottomBarProps> = ({
  content,
  targetLabel = 'Quick Notes',
  saveSuccess,
  isSaving,
  onClear,
  onSave,
}) => {
  return (
    <div
      className="flex items-center justify-between px-3.5 py-2"
      style={{
        borderTop: '1px solid var(--border)',
        backgroundColor: 'var(--bg-secondary)',
      }}
    >
      <div
        className="text-[11px] font-medium truncate"
        style={{ color: 'var(--fg-tertiary)' }}
      >
        {saveSuccess ? (
          <span
            className="inline-flex items-center gap-1"
            style={{ color: 'var(--success)' }}
          >
            <Check size={12} strokeWidth={2} />
            Saved to {targetLabel}
          </span>
        ) : (
          <span>Saves to {targetLabel}</span>
        )}
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          className="h-7 px-2.5 rounded-md text-xs transition-colors hover:bg-[var(--bg-active)] disabled:opacity-40"
          style={{ color: 'var(--fg-secondary)' }}
          onClick={onClear}
          disabled={!content.trim()}
        >
          Clear
        </button>
        <button
          type="button"
          className="h-7 px-3 rounded-md text-xs font-medium transition-colors bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--on-accent)] disabled:opacity-45 disabled:cursor-not-allowed"
          onClick={onSave}
          disabled={!content.trim() || isSaving}
        >
          {isSaving ? 'Saving...' : 'Save'}
        </button>
      </div>
    </div>
  );
};

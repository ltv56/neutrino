import React from 'react';
import { FOCUS_RING_CLASS } from '@/constants/sidebar';

const BUTTON = `h-7 px-3 rounded-md text-xs font-medium transition-colors disabled:opacity-45 disabled:cursor-not-allowed ${FOCUS_RING_CLASS}`;
export const PLAIN_BUTTON = `${BUTTON} text-[var(--fg-secondary)] hover:bg-[var(--bg-active)]`;
export const MAIN_BUTTON = `${BUTTON} bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--on-accent)]`;

interface ChoiceProps {
  type: 'checkbox' | 'radio';
  name?: string;
  label: string;
  detail?: string;
  checked: boolean;
  onChange: () => void;
}

export const Choice: React.FC<ChoiceProps> = ({ type, name, label, detail, checked, onChange }) => (
  <label className="col-span-2 grid grid-cols-subgrid items-center py-1 text-[13px] cursor-pointer" style={{ color: 'var(--fg-primary)' }}>
    <span className="flex items-center gap-2">
      <input type={type} name={name} checked={checked} onChange={onChange} style={{ accentColor: 'var(--accent)' }} />
      {label}
    </span>
    <span className="text-xs tabular-nums" style={{ color: 'var(--fg-tertiary)' }}>
      {detail}
    </span>
  </label>
);

/** Two columns shared by its rows, so the details start on one line. */
export const ChoiceGroup: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <fieldset className="mb-3 grid grid-cols-[max-content_1fr] gap-x-4">
    <legend className="mb-0.5 text-xs" style={{ color: 'var(--fg-tertiary)' }}>
      {title}
    </legend>
    {children}
  </fieldset>
);

import React from 'react';
import { FOCUS_RING_CLASS } from '@/constants/sidebar';

interface SettingToggleRowProps {
  title: string;
  description: string;
  checked: boolean;
  onToggle: () => void;
}

export const SettingToggleRow: React.FC<SettingToggleRowProps> = ({ title, description, checked, onToggle }) => (
  <div className="py-3 flex items-center justify-between gap-4" style={{ borderColor: 'var(--border-light)' }}>
    <div>
      <div className="text-[13px] font-medium" style={{ color: 'var(--fg-primary)' }}>
        {title}
      </div>
      <div className="text-xs mt-0.5" style={{ color: 'var(--fg-tertiary)' }}>
        {description}
      </div>
    </div>
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={title}
      onClick={onToggle}
      className={`relative w-9 h-5 rounded-full transition-colors motion-reduce:transition-none shrink-0 ${FOCUS_RING_CLASS}`}
      style={{ backgroundColor: checked ? 'var(--accent)' : 'var(--bg-active)' }}
    >
      <span
        className="block w-3.5 h-3.5 rounded-full transition-transform motion-reduce:transition-none"
        style={{
          backgroundColor: 'var(--on-accent)',
          transform: checked ? 'translateX(19px)' : 'translateX(3px)',
        }}
      />
    </button>
  </div>
);

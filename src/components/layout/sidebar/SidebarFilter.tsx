import React from 'react';
import { Search, X } from 'lucide-react';
import { FOCUS_RING_CLASS } from '@/constants/sidebar';

interface SidebarFilterProps {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  ariaLabel: string;
}

const SidebarFilter: React.FC<SidebarFilterProps> = ({ value, onChange, placeholder, ariaLabel }) => (
  <div className="shrink-0 px-2 pb-1.5">
    <div className="relative">
      <Search
        size={13}
        className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2"
        style={{ color: 'var(--fg-tertiary)' }}
      />
      <input
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && value !== '') {
            // Consumed: the global Escape handler must not also hide the sidebar.
            e.preventDefault();
            e.stopPropagation();
            onChange('');
          }
        }}
        placeholder={placeholder}
        aria-label={ariaLabel}
        spellCheck={false}
        autoComplete="off"
        className="h-7 w-full rounded-md border pl-7 pr-7 text-xs outline-none placeholder:text-[var(--fg-tertiary)] focus:border-[var(--focus-ring)]"
        style={{
          backgroundColor: 'var(--bg-tertiary)',
          color: 'var(--fg-primary)',
          borderColor: 'var(--border-light)',
        }}
      />
      {value !== '' && (
        <button
          type="button"
          aria-label="Clear filter"
          onClick={() => onChange('')}
          className={`absolute right-1 top-1/2 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded text-[var(--fg-tertiary)] hover:text-[var(--fg-primary)] ${FOCUS_RING_CLASS}`}
        >
          <X size={12} />
        </button>
      )}
    </div>
  </div>
);

export default SidebarFilter;

import React from 'react';
import type { LucideIcon } from 'lucide-react';
import { FOCUS_RING_CLASS } from '@/constants/sidebar';

interface SettingChoiceRowProps<T extends string> {
  title: string;
  description: string;
  options: { value: T; label: string; icon?: LucideIcon }[];
  value: T;
  onChange: (value: T) => void;
}

export function SettingChoiceRow<T extends string>({
  title,
  description,
  options,
  value,
  onChange,
}: SettingChoiceRowProps<T>): React.JSX.Element {
  return (
    <div className="py-3 flex items-center justify-between gap-4" style={{ borderColor: 'var(--border-light)' }}>
      <div>
        <div className="text-[13px] font-medium" style={{ color: 'var(--fg-primary)' }}>
          {title}
        </div>
        <div className="text-xs mt-0.5" style={{ color: 'var(--fg-tertiary)' }}>
          {description}
        </div>
      </div>
      <div
        role="group"
        aria-label={title}
        className="inline-flex rounded-md p-0.5 shrink-0"
        style={{ backgroundColor: 'var(--bg-secondary)', border: '1px solid var(--border)' }}
      >
        {options.map(({ value: option, label, icon: Icon }) => {
          const isActive = value === option;
          return (
            <button
              key={option}
              type="button"
              aria-pressed={isActive}
              onClick={() => onChange(option)}
              className={`h-6 px-2.5 rounded text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${isActive ? 'bg-[var(--bg-active)]' : 'hover:bg-[var(--bg-tertiary)]'} ${FOCUS_RING_CLASS}`}
              style={{ color: isActive ? 'var(--fg-primary)' : 'var(--fg-secondary)' }}
            >
              {Icon && <Icon size={12} strokeWidth={1.75} />}
              <span>{label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

import React from 'react';
import { displayHighlightColor, HIGHLIGHT_PALETTE } from '@/constants/highlight';
import { FOCUS_RING_CLASS } from '@/constants/sidebar';
import { useHighlightColors } from '@/hooks/useHighlightColors';
import { setHighlightColors, shownColors } from '@/lib/highlightColors';
import { SettingChoiceRow } from './SettingChoiceRow';

export const HighlightColorSettings: React.FC = () => {
  const preferences = useHighlightColors();
  const shown = shownColors(preferences);

  const toggle = (value: string): void =>
    setHighlightColors({
      hidden: HIGHLIGHT_PALETTE.map((color) => color.value).filter((v) => shown.some((s) => s.value === v) === (v === value)),
    });

  return (
    <>
      <SettingChoiceRow
        title="Highlight colors"
        description="On the bar over selected text. The number keys pick one either way."
        options={[
          { value: 'all', label: 'Show all' },
          { value: 'last', label: 'Last used' },
        ]}
        value={preferences.picker}
        onChange={(picker) => setHighlightColors({ picker })}
      />
      <div className="py-3" style={{ borderColor: 'var(--border-light)' }}>
        <div className="text-xs mb-2" style={{ color: 'var(--fg-tertiary)' }}>
          Name what a color means to you, or leave it empty. Click a dot to take the color off the bar.
        </div>
        <div className="grid grid-cols-2 gap-x-4 gap-y-1">
          {HIGHLIGHT_PALETTE.map(({ value, name, hint }) => {
            const isShown = shown.some((color) => color.value === value);
            const color = displayHighlightColor(value);
            return (
              <div key={value} className="flex items-center gap-1.5">
                <button
                  type="button"
                  aria-pressed={isShown}
                  aria-label={`${name} on the bar`}
                  data-tooltip={isShown ? `Take ${name.toLowerCase()} off the bar` : `Put ${name.toLowerCase()} on the bar`}
                  disabled={isShown && shown.length === 1}
                  onClick={() => toggle(value)}
                  className={`w-7 h-7 shrink-0 grid place-items-center rounded-md hover:bg-[var(--bg-active)] transition-colors ${FOCUS_RING_CLASS}`}
                >
                  <span
                    className="w-3.5 h-3.5 rounded-full"
                    style={isShown ? { backgroundColor: color } : { boxShadow: `inset 0 0 0 2px ${color}`, opacity: 0.6 }}
                  />
                </button>
                <input
                  type="text"
                  value={preferences.labels[value] ?? ''}
                  onChange={(e) => setHighlightColors({ labels: { ...preferences.labels, [value]: e.target.value } })}
                  placeholder={`${name}, e.g. ${hint.toLowerCase()}`}
                  aria-label={`Name for ${name.toLowerCase()}`}
                  maxLength={24}
                  className={`flex-1 min-w-0 h-7 px-2 rounded-md text-xs bg-transparent hover:bg-[var(--bg-secondary)] focus:bg-[var(--bg-secondary)] transition-colors ${FOCUS_RING_CLASS}`}
                  style={{ color: 'var(--fg-primary)' }}
                />
              </div>
            );
          })}
        </div>
      </div>
    </>
  );
};

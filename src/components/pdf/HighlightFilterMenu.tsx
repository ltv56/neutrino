import React, { useCallback, useState } from 'react';
import { Check, Highlighter } from 'lucide-react';
import Tooltip from '@/components/common/Tooltip';
import AnchoredMenu from '@/components/layout/sidebar/AnchoredMenu';
import { displayHighlightColor } from '@/constants/highlight';
import { FOCUS_RING_CLASS } from '@/constants/sidebar';
import { useHighlightColors } from '@/hooks/useHighlightColors';
import type { HighlightFilterControls } from '@/hooks/useHighlightFilter';
import { colorLabel, shownColors } from '@/lib/highlightColors';
import { isOnlyColor, type OtherSessions } from '@/lib/highlightFilter';
import { moveMenuFocus } from '@/lib/menuKeys';
import { stripButton } from './stripButton';

interface HighlightFilterMenuProps {
  controls: HighlightFilterControls;
  sessionName: (id: string) => string;
}

const MODES: { value: OtherSessions; label: string }[] = [
  { value: 'hide', label: 'Hide' },
  { value: 'faded', label: 'Faded' },
  { value: 'show', label: 'Show' },
];

const row = `w-full h-7 px-2 rounded text-left text-xs flex items-center gap-2 ${FOCUS_RING_CLASS}`;

const Heading: React.FC<{ children: string }> = ({ children }) => (
  <div className="px-2 pt-1.5 pb-1 text-[11px]" style={{ color: 'var(--fg-tertiary)' }}>
    {children}
  </div>
);

/** The pen button of the PDF toolbar: which highlights the page shows, and how many it leaves out. */
const HighlightFilterMenu: React.FC<HighlightFilterMenuProps> = ({ controls, sessionName }) => {
  const { filter, colors, sessions, hiddenCount, setOthers, toggleColor, onlyColor, toggleSession } = controls;
  const preferences = useHighlightColors();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const close = useCallback(() => setAnchor(null), []);
  const onBar = shownColors(preferences).map((color) => color.value);
  const listed = [...onBar, ...[...colors.keys(), ...filter.hiddenColors].filter((color, i, all) => !onBar.includes(color) && all.indexOf(color) === i)];
  const label = hiddenCount > 0 ? `Highlights shown, ${hiddenCount} hidden on this page` : 'Highlights shown';
  const isOn = anchor !== null || hiddenCount > 0;

  return (
    <>
      <Tooltip content={anchor ? '' : label} placement="top">
        <button
          type="button"
          aria-label={label}
          aria-haspopup="menu"
          aria-expanded={anchor !== null}
          onClick={(e) => setAnchor(anchor ? null : e.currentTarget)}
          className={`${stripButton} inline-flex items-center gap-1.5 ${anchor ? 'bg-[var(--bg-active)]' : ''}`}
          style={{ color: isOn ? 'var(--fg-primary)' : 'var(--fg-secondary)' }}
        >
          <Highlighter size={13} strokeWidth={1.75} />
          {hiddenCount > 0 && <span className="tabular-nums">+{hiddenCount}</span>}
        </button>
      </Tooltip>
      {anchor && (
        <AnchoredMenu anchor={anchor} onClose={close}>
          <div className="w-[220px] overflow-y-auto" style={{ maxHeight: 'calc(100vh - 96px)' }}>
            <Heading>Show colors</Heading>
            {listed.map((value) => {
              const isShown = !filter.hiddenColors.has(value);
              const color = displayHighlightColor(value);
              const isOnly = isOnlyColor(filter, value, listed);
              return (
                <div key={value} className="group relative">
                  <button
                    type="button"
                    role="menuitemcheckbox"
                    aria-checked={isShown}
                    onClick={() => toggleColor(value)}
                    className={row}
                    style={{ color: isShown ? 'var(--fg-primary)' : 'var(--fg-tertiary)' }}
                  >
                    <span
                      className="w-3 h-3 shrink-0 rounded-full"
                      style={isShown ? { backgroundColor: color } : { boxShadow: `inset 0 0 0 2px ${color}` }}
                    />
                    <span className="flex-1 truncate">{colorLabel(preferences, value)}</span>
                    <span className="tabular-nums group-hover:invisible group-has-[:focus-visible]:invisible" style={{ color: 'var(--fg-tertiary)' }}>
                      {colors.get(value)}
                    </span>
                  </button>
                  <button
                    type="button"
                    aria-label={isOnly ? 'Show all colors' : `Show only ${colorLabel(preferences, value)}`}
                    onClick={() => onlyColor(value, listed)}
                    className={`absolute right-1 top-1 h-5 px-1.5 rounded text-[11px] opacity-0 group-hover:opacity-100 group-has-[:focus-visible]:opacity-100 hover:bg-[var(--bg-active)] ${FOCUS_RING_CLASS}`}
                    style={{ color: 'var(--fg-secondary)' }}
                  >
                    {isOnly ? 'All' : 'Only'}
                  </button>
                </div>
              );
            })}
            <div className="my-1 h-px" style={{ backgroundColor: 'var(--pane-focus)' }} />
            <Heading>Other sessions</Heading>
            <div
              role="group"
              aria-label="Highlights of other sessions"
              onKeyDown={(e) => moveMenuFocus(e, '[role="menuitemradio"]', 'row')}
              className="flex mx-1 mb-1 p-0.5 rounded-md"
              style={{ backgroundColor: 'var(--bg-secondary)' }}
            >
              {MODES.map(({ value, label: name }) => (
                <button
                  key={value}
                  type="button"
                  role="menuitemradio"
                  aria-checked={filter.others === value}
                  onClick={() => setOthers(value)}
                  className={`flex-1 h-6 rounded text-xs ${filter.others === value ? 'bg-[var(--bg-active)]' : ''} ${FOCUS_RING_CLASS}`}
                  style={{ color: filter.others === value ? 'var(--fg-primary)' : 'var(--fg-secondary)' }}
                >
                  {name}
                </button>
              ))}
            </div>
            {[...sessions].map(([id, count]) => {
              const isTicked = filter.others !== 'hide' && !filter.hiddenSessions.has(id);
              return (
                <button
                  key={id}
                  type="button"
                  role="menuitemcheckbox"
                  aria-checked={isTicked}
                  onClick={() => toggleSession(id)}
                  className={row}
                  style={{ color: isTicked ? 'var(--fg-primary)' : 'var(--fg-tertiary)' }}
                >
                  <Check size={12} className="shrink-0" style={{ visibility: isTicked ? 'visible' : 'hidden' }} />
                  <span className="flex-1 truncate">{sessionName(id)}</span>
                  <span className="tabular-nums" style={{ color: 'var(--fg-tertiary)' }}>{count}</span>
                </button>
              );
            })}
            {sessions.size === 0 && (
              <div className="px-2 pb-1.5 text-xs" style={{ color: 'var(--fg-tertiary)' }}>
                None on this page
              </div>
            )}
          </div>
        </AnchoredMenu>
      )}
    </>
  );
};

export default HighlightFilterMenu;

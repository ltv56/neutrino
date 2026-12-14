import React from 'react';
import { Bold, Brackets, Code, Italic, Link, Strikethrough, type LucideIcon } from 'lucide-react';
import type { StateCommand } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import { FOCUS_RING_CLASS } from '@/constants/sidebar';
import { toggleMarkup, wrapLink, wrapWikiLink } from '../config/formatKeymap';
import type { Format } from '../config/activeFormats';

interface BubbleAction {
  format: Format;
  label: string;
  icon: LucideIcon;
  run: StateCommand;
}

const TEXT_ACTIONS: BubbleAction[] = [
  { format: 'bold', label: 'Bold (Ctrl+B)', icon: Bold, run: toggleMarkup('**') },
  { format: 'italic', label: 'Italic (Ctrl+I)', icon: Italic, run: toggleMarkup('*') },
  { format: 'strike', label: 'Strikethrough', icon: Strikethrough, run: toggleMarkup('~~') },
  { format: 'code', label: 'Inline code', icon: Code, run: toggleMarkup('`') },
];

const LINK_ACTIONS: BubbleAction[] = [
  { format: 'link', label: 'Link', icon: Link, run: wrapLink },
  { format: 'wikilink', label: 'Link to note', icon: Brackets, run: wrapWikiLink },
];

export interface BubbleProps {
  view: EditorView;
  active: ReadonlySet<Format>;
}

const BubbleButton: React.FC<BubbleProps & { action: BubbleAction }> = ({ view, active, action }) => {
  const pressed = active.has(action.format);
  const Icon = action.icon;
  return (
    <button
      type="button"
      data-tooltip={action.label}
      aria-label={action.label}
      aria-pressed={pressed}
      onClick={() => {
        action.run({ state: view.state, dispatch: view.dispatch });
        view.focus();
      }}
      className={`flex h-7 w-7 items-center justify-center rounded-md transition-colors ${FOCUS_RING_CLASS} ${
        pressed
          ? 'bg-[var(--accent)] text-white'
          : 'text-[var(--fg-secondary)] hover:bg-[color-mix(in_srgb,var(--fg-primary)_10%,transparent)] hover:text-[var(--fg-primary)]'
      }`}
    >
      <Icon size={15} strokeWidth={2} />
    </button>
  );
};

export const Bubble: React.FC<BubbleProps> = (props) => (
  <>
    {TEXT_ACTIONS.map((action) => (
      <BubbleButton key={action.format} action={action} {...props} />
    ))}
    <span className="mx-0.5 h-4 w-px" style={{ backgroundColor: 'var(--border)' }} aria-hidden="true" />
    {LINK_ACTIONS.map((action) => (
      <BubbleButton key={action.format} action={action} {...props} />
    ))}
  </>
);

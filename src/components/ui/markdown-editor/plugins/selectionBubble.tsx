import React from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { Bold, Brackets, Code, Italic, Link, Strikethrough, type LucideIcon } from 'lucide-react';
import { EditorState, StateEffect, StateField, type StateCommand } from '@codemirror/state';
import { EditorView, ViewPlugin, showTooltip, type Tooltip, type TooltipView } from '@codemirror/view';
import { FOCUS_RING_CLASS } from '@/constants/sidebar';
import { toggleMarkup, wrapLink, wrapWikiLink } from '../config/formatKeymap';
import { activeFormats, type Format } from '../config/activeFormats';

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

interface BubbleProps {
  view: EditorView;
  active: ReadonlySet<Format>;
}

const BubbleButton: React.FC<BubbleProps & { action: BubbleAction }> = ({ view, active, action }) => {
  const pressed = active.has(action.format);
  const Icon = action.icon;
  return (
    <button
      type="button"
      title={action.label}
      aria-label={action.label}
      aria-pressed={pressed}
      onClick={() => {
        action.run({ state: view.state, dispatch: view.dispatch });
        view.focus();
      }}
      className={`flex h-7 w-7 items-center justify-center rounded-md transition-colors ${FOCUS_RING_CLASS} ${
        pressed
          ? 'bg-[color-mix(in_srgb,var(--accent-glyph)_18%,transparent)] text-[var(--accent-glyph)]'
          : 'text-[var(--fg-secondary)] hover:bg-[color-mix(in_srgb,var(--fg-primary)_10%,transparent)] hover:text-[var(--fg-primary)]'
      }`}
    >
      <Icon size={15} strokeWidth={2} />
    </button>
  );
};

const Bubble: React.FC<BubbleProps> = (props) => (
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

const setDragging = StateEffect.define<boolean>();

// Hidden while the mouse is down so the bubble never sits under the drag.
const dragging = StateField.define<boolean>({
  create: () => false,
  update(value, tr) {
    for (const e of tr.effects) if (e.is(setDragging)) return e.value;
    return value;
  },
});

const dragTracker = ViewPlugin.fromClass(
  class {
    private readonly onUp = (): void => {
      document.removeEventListener('mouseup', this.onUp);
      this.view.dispatch({ effects: setDragging.of(false) });
    };
    constructor(private readonly view: EditorView) {
      view.dom.addEventListener('mousedown', this.onDown);
    }
    private readonly onDown = (e: MouseEvent): void => {
      // Pressing a bubble button must not hide the bubble before its click lands.
      if ((e.target as HTMLElement).closest('.cm-tooltip')) return;
      this.view.dispatch({ effects: setDragging.of(true) });
      document.addEventListener('mouseup', this.onUp);
    };
    destroy(): void {
      this.view.dom.removeEventListener('mousedown', this.onDown);
      document.removeEventListener('mouseup', this.onUp);
    }
  }
);

const createBubble = (view: EditorView): TooltipView => {
  const dom = document.createElement('div');
  dom.className = 'cm-selection-bubble';
  dom.setAttribute('role', 'toolbar');
  dom.setAttribute('aria-label', 'Format selection');
  // Keeps the editor selection alive when a button is pressed.
  dom.addEventListener('mousedown', (e) => e.preventDefault());
  const root = createRoot(dom);
  const render = (state: EditorState): void => {
    // Sync, so CodeMirror measures the finished bubble when it positions it.
    flushSync(() => root.render(<Bubble view={view} active={activeFormats(state)} />));
  };
  render(view.state);
  return {
    dom,
    // Gap between the text and the bubble.
    offset: { x: 0, y: 8 },
    update: (update) => {
      if (update.docChanged || update.selectionSet) render(update.state);
    },
    destroy: () => queueMicrotask(() => root.unmount()),
  };
};

const bubbleFor = (state: EditorState): Tooltip | null => {
  const { from, to, empty } = state.selection.main;
  if (empty || state.field(dragging) || !state.facet(EditorView.editable)) return null;
  return { pos: from, end: to, above: true, strictSide: false, arrow: false, create: createBubble };
};

const bubbleField = StateField.define<Tooltip | null>({
  create: bubbleFor,
  update: (_, tr) => bubbleFor(tr.state),
  provide: (f) => showTooltip.from(f),
});

const bubbleTheme = EditorView.baseTheme({
  '.cm-tooltip.cm-selection-bubble': {
    display: 'flex',
    alignItems: 'center',
    gap: '1px',
    padding: '3px',
    backgroundColor: 'var(--bg-tertiary)',
    border: '1px solid var(--border)',
    borderRadius: '8px',
    boxShadow: '0 6px 20px rgba(0, 0, 0, 0.25)',
  },
});

export const selectionBubble = [dragging, dragTracker, bubbleField, bubbleTheme];

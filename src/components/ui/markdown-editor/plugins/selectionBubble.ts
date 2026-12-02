import { EditorState, StateEffect, StateField, type StateCommand } from '@codemirror/state';
import { EditorView, ViewPlugin, showTooltip, type Tooltip } from '@codemirror/view';
import { toggleMarkup, wrapLink, wrapWikiLink } from '../config/formatKeymap';

interface BubbleAction {
  label: string;
  title: string;
  run: StateCommand;
  style?: string;
}

const ACTIONS: BubbleAction[] = [
  { label: 'B', title: 'Bold (Ctrl+B)', run: toggleMarkup('**'), style: 'font-weight:700' },
  { label: 'I', title: 'Italic (Ctrl+I)', run: toggleMarkup('*'), style: 'font-style:italic' },
  { label: 'S', title: 'Strikethrough', run: toggleMarkup('~~'), style: 'text-decoration:line-through' },
  { label: '<>', title: 'Inline code', run: toggleMarkup('`'), style: 'font-family:monospace' },
  { label: 'Link', title: 'Link', run: wrapLink },
  { label: '[[ ]]', title: 'Link to note', run: wrapWikiLink },
];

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

const createBubble = (view: EditorView): { dom: HTMLElement } => {
  const dom = document.createElement('div');
  dom.className = 'cm-selection-bubble';
  dom.setAttribute('role', 'toolbar');
  dom.setAttribute('aria-label', 'Format selection');
  // Keeps the editor selection alive when a button is pressed.
  dom.addEventListener('mousedown', (e) => e.preventDefault());
  for (const action of ACTIONS) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = action.label;
    button.title = action.title;
    button.setAttribute('aria-label', action.title);
    if (action.style) button.setAttribute('style', action.style);
    button.addEventListener('click', () => {
      action.run({ state: view.state, dispatch: view.dispatch });
      view.focus();
    });
    dom.append(button);
  }
  return { dom };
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
    gap: '2px',
    padding: '3px',
    backgroundColor: 'var(--bg-active)',
    border: '1px solid var(--border)',
    borderRadius: '7px',
    boxShadow: '0 8px 22px rgba(0, 0, 0, 0.35)',
  },
  '.cm-selection-bubble button': {
    padding: '2px 8px',
    borderRadius: '4px',
    border: 'none',
    background: 'transparent',
    color: 'var(--fg-primary)',
    fontSize: '12px',
    fontWeight: '600',
    cursor: 'pointer',
  },
  '.cm-selection-bubble button:hover': {
    backgroundColor: 'color-mix(in srgb, var(--fg-primary) 12%, transparent)',
  },
  '.cm-selection-bubble button:focus-visible': {
    outline: '2px solid var(--focus-ring)',
    outlineOffset: '-2px',
  },
});

export const selectionBubble = [dragging, dragTracker, bubbleField, bubbleTheme];

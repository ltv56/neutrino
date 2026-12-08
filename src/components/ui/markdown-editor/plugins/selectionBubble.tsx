import React from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { EditorState, StateEffect, StateField } from '@codemirror/state';
import { EditorView, ViewPlugin, showTooltip, type Tooltip, type TooltipView } from '@codemirror/view';
import { activeFormats } from '../config/activeFormats';
import { Bubble } from './SelectionBubbleView';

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
    private readonly view: EditorView;
    constructor(view: EditorView) {
      this.view = view;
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
  // Fade only: a scale would skew CodeMirror's size measure on mount
  dom.className = 'cm-selection-bubble motion-fade';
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

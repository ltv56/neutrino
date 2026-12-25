import { Prec, StateEffect, StateField, type EditorState, type Extension, type Range, type Transaction } from '@codemirror/state';
import { Decoration, EditorView, keymap, showTooltip, type DecorationSet, type Tooltip, type TooltipView } from '@codemirror/view';
import { findMath, type NoteMath } from '@/lib/markdownMath';
import { MathPreview, MathPreviewWidget } from '../widgets/MathPreview';
import { MathWidget } from '../widgets/MathWidget';
import { findField } from './findMatches';
import { isOnEdge } from './isOnEdge';
import { tableField } from './tables';

/** Whether the note is being written in. Until then the cursor at 0 is not a place someone chose. */
export const setMathFocus = StateEffect.define<boolean>();

/** Closes the popup of the open formula until another one is opened. */
export const hideMathPopup = StateEffect.define<null>();

interface MathState {
  /** The formulas outside tables, which draw their own. */
  math: NoteMath[];
  /** The one shown as text, -1 for none. */
  open: number;
  isFocused: boolean;
  isPopupHidden: boolean;
  /** The open formula ends in "\$" for now. */
  isHeld: boolean;
  decorations: DecorationSet;
}

const sourceMark = Decoration.mark({ class: 'cm-math-source' });
const sourceLine = (isFirst: boolean, isLast: boolean): Decoration =>
  Decoration.line({ class: `cm-math-line${isFirst ? ' cm-math-first' : ''}${isLast ? ' cm-math-last' : ''}` });

const read = (state: EditorState): NoteMath[] => findMath(state.doc.toString(), state.field(tableField, false)?.tables);

/** The open formula when a \ was just typed before its last $: a command starts there, the formula did not end. */
function heldOpen({ math, open }: MathState, tr: Transaction): NoteMath | null {
  const one = math[open];
  if (!one || one.isDisplay) return null;
  const from = tr.changes.mapPos(one.from, 1);
  const to = tr.changes.mapPos(one.to, -1);
  const source = tr.newDoc.sliceString(from, to);
  const { head } = tr.state.selection.main;
  return head > from && head < to && /^\$[^\s$][^$\n]*\\\$$/.test(source) ? { ...one, from, to, tex: source.slice(1, -1) } : null;
}

function openAt(state: EditorState, math: NoteMath[], isFocused: boolean): number {
  // A match in a drawn formula could not be seen
  const search = state.field(findField, false);
  const match = search?.matches[search.active];
  const reached = match ? math.findIndex((one) => match.from >= one.from && match.to <= one.to) : -1;
  if (reached !== -1) return reached;
  if (!isFocused || !state.facet(EditorView.editable)) return -1;
  const { from, to } = state.selection.main;
  return math.findIndex((one) => from >= one.from && to <= one.to);
}

function draw(state: EditorState, math: NoteMath[], open: number): DecorationSet {
  const ranges: Range<Decoration>[] = [];
  math.forEach((one, i) => {
    const { from, to, isBlock } = one;
    if (i !== open) {
      ranges.push(Decoration.replace({ widget: new MathWidget(one, state.sliceDoc(from, to)), block: isBlock }).range(from, to));
    } else if (isBlock) {
      for (let line = state.doc.lineAt(from); ; line = state.doc.line(line.number + 1)) {
        ranges.push(sourceLine(line.from <= from, line.to >= to).range(line.from));
        if (line.to >= to) break;
      }
      ranges.push(Decoration.widget({ widget: new MathPreviewWidget(one.tex), side: 1, block: true }).range(to));
    } else ranges.push(sourceMark.range(from, to));
  });
  return Decoration.set(ranges);
}

/** The formula the popup is for: open, in a line, with nothing selected in it. */
function popupFor(state: EditorState): NoteMath | null {
  const { math, open, isFocused, isPopupHidden } = state.field(mathField);
  const one = open === -1 || !isFocused || isPopupHidden ? null : math[open];
  return one && !one.isBlock && state.selection.main.empty ? one : null;
}

// One function for all, so CodeMirror keeps the popup and its last good drawing while the formula changes
const createPopup = (view: EditorView): TooltipView => {
  let shown = popupFor(view.state);
  const preview = new MathPreview();
  preview.dom.classList.add('cm-math-popup');
  if (shown) preview.show(shown.tex, shown.isDisplay);
  return {
    dom: preview.dom,
    update: ({ state, changes }) => {
      const next = popupFor(state);
      if (!next) return;
      // The last good drawing of another formula says nothing about this one
      if (shown && changes.mapPos(shown.from, 1) !== next.from) preview.clear();
      else if (shown?.tex === next.tex && shown.isDisplay === next.isDisplay) {
        shown = next;
        return;
      }
      shown = next;
      preview.show(next.tex, next.isDisplay);
    },
    // Under the last row of a formula that wraps
    getCoords: (pos) => {
      const start = view.coordsAtPos(pos) ?? { left: 0, right: 0, top: 0, bottom: 0 };
      const one = popupFor(view.state);
      const end = one && view.coordsAtPos(one.to, -1);
      return { ...start, bottom: Math.max(start.bottom, end?.bottom ?? 0) };
    },
  };
};

const popupAt = (state: EditorState): Tooltip | null => {
  const one = popupFor(state);
  return one && { pos: one.from, above: false, create: createPopup };
};

// A field, not a view plugin: only a field may replace whole lines
export const mathField = StateField.define<MathState>({
  create(state) {
    const math = read(state);
    return { math, open: -1, isFocused: false, isPopupHidden: false, isHeld: false, decorations: draw(state, math, -1) };
  },
  update(value, tr) {
    const isFocused = tr.effects.reduce((last, effect) => (effect.is(setMathFocus) ? effect.value : last), value.isFocused);
    const held = tr.docChanged ? heldOpen(value, tr) : null;
    let math = value.math;
    if (tr.docChanged || (value.isHeld && openAt(tr.state, math, isFocused) !== value.open)) math = read(tr.state);
    if (held && !math.some(({ from }) => from === held.from)) {
      math = [...math.filter(({ from, to }) => to <= held.from || from >= held.to), held].sort((a, b) => a.from - b.from);
    }
    const open = openAt(tr.state, math, isFocused);
    const isPopupHidden = open === value.open && (value.isPopupHidden || tr.effects.some((effect) => effect.is(hideMathPopup)));
    const isDrawn = math === value.math && open === value.open;
    if (isDrawn && isFocused === value.isFocused && isPopupHidden === value.isPopupHidden) return value;
    const isHeld = held !== null || (value.isHeld && math === value.math);
    return { math, open, isFocused, isPopupHidden, isHeld, decorations: isDrawn ? value.decorations : draw(tr.state, math, open) };
  },
  provide: (field) => [
    EditorView.decorations.from(field, ({ decorations }) => decorations),
    showTooltip.compute([field, 'selection'], popupAt),
  ],
});

/** The first or last place between the signs of a formula. */
function inside(state: EditorState, { from, to, isDisplay }: NoteMath, atEnd: boolean): number {
  const source = state.sliceDoc(from, to);
  const signs = isDisplay ? 2 : 1;
  const start = source.indexOf('$') + signs;
  const tex = source.slice(start, source.lastIndexOf('$') + 1 - signs);
  return from + start + (atEnd ? tex.trimEnd().length : tex.length - tex.trimStart().length);
}

/** Up and Down go into a drawn block, which has no lines of its own to stop on. */
const enter = (dir: 1 | -1) => (view: EditorView): boolean => {
  const { state } = view;
  const { math } = state.field(mathField);
  const { head, empty } = state.selection.main;
  if (!empty || !state.facet(EditorView.editable)) return false;
  const line = state.doc.lineAt(head);
  const block = math.find((one) => one.isBlock && (dir === 1 ? one.from === line.to + 1 : one.to === line.from - 1));
  if (!block || !isOnEdge(view, dir === 1 ? line.to : line.from)) return false;
  view.dispatch({ selection: { anchor: inside(state, block, dir === -1) }, scrollIntoView: true });
  return true;
};

/** Another window in front keeps the formula open; a click elsewhere in the app does not. */
function followFocus(view: EditorView): void {
  // Not focusChangeEffect: CodeMirror drops it when a table cell is filled in the same moment
  window.setTimeout(() => {
    const isFocused = document.activeElement === view.contentDOM;
    if (view.dom.isConnected && isFocused !== view.state.field(mathField).isFocused) view.dispatch({ effects: setMathFocus.of(isFocused) });
  });
}

export const noteMath: Extension = [
  mathField,
  EditorView.domEventHandlers({
    focus: (_, view) => followFocus(view),
    blur: (_, view) => followFocus(view),
    mousedown: (e, view) => {
      const drawn = e.target instanceof Element ? e.target.closest<HTMLElement>('.cm-math') : null;
      if (!drawn || e.button !== 0 || e.shiftKey || e.ctrlKey || e.metaKey || !view.state.facet(EditorView.editable)) return false;
      const at = view.posAtDOM(drawn);
      const one = view.state.field(mathField).math.find(({ from }) => from === at);
      if (!one) return false;
      e.preventDefault();
      view.dispatch({ selection: { anchor: inside(view.state, one, true) }, effects: setMathFocus.of(true) });
      view.focus();
      return true;
    },
  }),
  Prec.high(
    keymap.of([
      { key: 'ArrowDown', run: enter(1) },
      { key: 'ArrowUp', run: enter(-1) },
      {
        key: 'Escape',
        run: (view) => {
          if (!popupFor(view.state)) return false;
          view.dispatch({ effects: hideMathPopup.of(null) });
          return true;
        },
      },
    ])
  ),
];

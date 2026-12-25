import { Prec, StateEffect, StateField, type EditorState, type Extension, type Range } from '@codemirror/state';
import { Decoration, EditorView, keymap, type DecorationSet } from '@codemirror/view';
import { findMath, type NoteMath } from '@/lib/markdownMath';
import { MathWidget } from '../widgets/MathWidget';
import { isOnEdge } from './isOnEdge';
import { tableField } from './tables';

/** Whether the note is being written in. Until then the cursor at 0 is not a place someone chose. */
export const setMathFocus = StateEffect.define<boolean>();

interface MathState {
  /** The formulas outside tables, which draw their own. */
  math: NoteMath[];
  /** The one shown as text, -1 for none. */
  open: number;
  isFocused: boolean;
  decorations: DecorationSet;
}

const sourceMark = Decoration.mark({ class: 'cm-math-source' });
const sourceLine = Decoration.line({ class: 'cm-math-line' });

function read(state: EditorState): NoteMath[] {
  const tables = state.field(tableField, false)?.tables ?? [];
  return findMath(state.doc.toString()).filter(({ from, to }) => !tables.some((table) => from >= table.from && to <= table.to));
}

function openAt(state: EditorState, math: NoteMath[], isFocused: boolean): number {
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
        ranges.push(sourceLine.range(line.from));
        if (line.to >= to) break;
      }
    } else ranges.push(sourceMark.range(from, to));
  });
  return Decoration.set(ranges);
}

// A field, not a view plugin: only a field may replace whole lines
export const mathField = StateField.define<MathState>({
  create(state) {
    const math = read(state);
    return { math, open: -1, isFocused: false, decorations: draw(state, math, -1) };
  },
  update(value, tr) {
    const isFocused = tr.effects.reduce((last, effect) => (effect.is(setMathFocus) ? effect.value : last), value.isFocused);
    const math = tr.docChanged ? read(tr.state) : value.math;
    const open = openAt(tr.state, math, isFocused);
    if (!tr.docChanged && open === value.open) return isFocused === value.isFocused ? value : { ...value, isFocused };
    return { math, open, isFocused, decorations: draw(tr.state, math, open) };
  },
  provide: (field) => EditorView.decorations.from(field, ({ decorations }) => decorations),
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

export const noteMath: Extension = [
  mathField,
  EditorView.focusChangeEffect.of((_, isFocusing) => (isFocusing ? setMathFocus.of(true) : null)),
  EditorView.domEventHandlers({
    // Another window in front keeps the formula open; a click elsewhere in the app does not
    blur: (_, view) => {
      window.setTimeout(() => {
        if (view.dom.isConnected && document.activeElement !== view.contentDOM) view.dispatch({ effects: setMathFocus.of(false) });
      });
    },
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
    ])
  ),
];

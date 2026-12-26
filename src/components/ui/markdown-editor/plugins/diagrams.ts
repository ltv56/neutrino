import { Prec, StateField, type EditorState, type Extension, type Range } from '@codemirror/state';
import { Decoration, EditorView, keymap, ViewPlugin, type DecorationSet, type ViewUpdate } from '@codemirror/view';
import { findDiagrams, type NoteDiagram } from '@/lib/markdownDiagram';
import { headingAbove } from '@/lib/headingAbove';
import { DiagramPreviewWidget } from '../widgets/DiagramPreview';
import { DiagramWidget } from '../widgets/DiagramWidget';
import { enterBlock, focusField, noteFocus, openAt, setNoteFocus } from './drawnText';

/** Asks the page around the editor to show a diagram large. */
export const EXPAND_DIAGRAM = 'note:expand-diagram';

export interface ExpandedDiagram {
  source: string;
  title: string;
}

interface DiagramState {
  diagrams: NoteDiagram[];
  /** The one shown as code, -1 for none. */
  open: number;
  decorations: DecorationSet;
}

/** The first or last place in the source of a diagram. */
function inside(state: EditorState, { from, to, source }: NoteDiagram, atEnd: boolean): number {
  const fence = state.doc.lineAt(from).to;
  if (state.doc.lineAt(to).from === fence + 1) return fence;
  return fence + 1 + (atEnd ? source.length : 0);
}

const diagramAt = (state: EditorState, at: number): NoteDiagram | undefined =>
  state.field(diagramField).diagrams.find(({ from }) => from === at);

function edit(view: EditorView, at: number): boolean {
  const { state } = view;
  const one = diagramAt(state, at);
  if (!one || !state.facet(EditorView.editable)) return false;
  view.dispatch({ selection: { anchor: inside(state, one, true) }, effects: setNoteFocus.of(true) });
  view.focus();
  return true;
}

function expand(view: EditorView, at: number): void {
  const one = diagramAt(view.state, at);
  if (!one) return;
  const detail: ExpandedDiagram = { source: one.source, title: headingAbove(view.state.doc.toString(), at) ?? 'Diagram' };
  view.dom.dispatchEvent(new CustomEvent(EXPAND_DIAGRAM, { bubbles: true, detail }));
}

const sourceLine = Decoration.line({ class: 'cm-diagram-line' });

function draw(state: EditorState, diagrams: NoteDiagram[], open: number): DecorationSet {
  const ranges: Range<Decoration>[] = [];
  diagrams.forEach(({ from, to, source }, i) => {
    if (i !== open) {
      ranges.push(Decoration.replace({ widget: new DiagramWidget(source, { edit, expand }), block: true }).range(from, to));
      return;
    }
    for (let line = state.doc.lineAt(from); ; line = state.doc.line(line.number + 1)) {
      ranges.push(sourceLine.range(line.from));
      if (line.to >= to) break;
    }
    ranges.push(Decoration.widget({ widget: new DiagramPreviewWidget(source), side: 1, block: true }).range(to));
  });
  return Decoration.set(ranges);
}

// A field, not a view plugin: only a field may replace whole lines
export const diagramField = StateField.define<DiagramState>({
  create(state) {
    const diagrams = findDiagrams(state.doc.toString());
    return { diagrams, open: -1, decorations: draw(state, diagrams, -1) };
  },
  update(value, tr) {
    const diagrams = tr.docChanged ? findDiagrams(tr.newDoc.toString()) : value.diagrams;
    const open = openAt(tr.state, diagrams);
    if (diagrams === value.diagrams && open === value.open) return value;
    return { diagrams, open, decorations: draw(tr.state, diagrams, open) };
  },
  provide: (field) => [focusField, EditorView.decorations.from(field, ({ decorations }) => decorations)],
});

const BESIDE_WIDTH = 640;

/** Says on the editor whether source and drawing have room side by side. */
const besideWhenWide = ViewPlugin.fromClass(
  class {
    constructor(view: EditorView) {
      this.mark(view);
    }

    update({ view, geometryChanged }: ViewUpdate): void {
      if (geometryChanged) this.mark(view);
    }

    private mark(view: EditorView): void {
      view.requestMeasure({
        key: this,
        read: () => view.contentDOM.clientWidth >= BESIDE_WIDTH,
        write: (isWide) => view.scrollDOM.classList.toggle('is-wide', isWide),
      });
    }
  }
);

const enter = (dir: 1 | -1) => (view: EditorView): boolean => enterBlock(view, dir, view.state.field(diagramField).diagrams, inside);

export const noteDiagrams: Extension = [
  noteFocus,
  diagramField,
  besideWhenWide,
  Prec.high(
    keymap.of([
      { key: 'ArrowDown', run: enter(1) },
      { key: 'ArrowUp', run: enter(-1) },
    ])
  ),
];

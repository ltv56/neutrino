import { WidgetType, type EditorView } from '@codemirror/view';
import { diagramTools } from './diagramTools';
import { lastHeight, LiveDiagram } from './drawDiagram';
import { PanZoom } from './PanZoom';

const LINE_HEIGHT = 22;
const PADDING = 24;

const shown = new WeakMap<HTMLElement, LiveDiagram>();

export interface DiagramActions {
  /** False when the note is only read. */
  edit: (view: EditorView, at: number) => boolean;
  expand: (view: EditorView, at: number) => void;
}

/** A drawn diagram. One that cannot be drawn stays code, with the reason under it. */
export class DiagramWidget extends WidgetType {
  private readonly source: string;
  private readonly actions: DiagramActions;

  constructor(source: string, actions: DiagramActions) {
    super();
    this.source = source;
    this.actions = actions;
  }

  eq(other: DiagramWidget): boolean {
    return this.source === other.source;
  }

  get estimatedHeight(): number {
    return (lastHeight(this.source) ?? this.source.split('\n').length * LINE_HEIGHT) + PADDING;
  }

  toDOM(view: EditorView): HTMLElement {
    const box = document.createElement('div');
    box.className = 'cm-diagram';
    const code = document.createElement('pre');
    code.className = 'cm-diagram-code';
    code.textContent = this.source;
    const drawing = document.createElement('div');
    drawing.className = 'cm-diagram-drawing';
    const reason = document.createElement('div');
    reason.className = 'cm-diagram-reason';
    const edit = (): boolean => this.actions.edit(view, view.posAtDOM(box));
    const expand = (): void => this.actions.expand(view, view.posAtDOM(box));
    const tools = diagramTools({ edit, expand });
    const zoom = new PanZoom(drawing, {
      isInNote: true,
      fit: ({ svg, width }) => {
        const now = svg.getBoundingClientRect();
        const stage = drawing.getBoundingClientRect();
        return { scale: now.width / width, x: now.left - stage.left, y: now.top - stage.top };
      },
      onChange: (_, isFit) => tools.setFit(isFit),
    });
    tools.onZoom((factor) => zoom.zoomBy(factor));

    // In place from the start: the width it has to fit is that of its place
    box.append(code, drawing);
    const live = new LiveDiagram(drawing, (problem) => {
      reason.textContent = problem ?? '';
      if (problem === null && live.drawing) {
        zoom.set(live.drawing);
        box.replaceChildren(drawing, tools.dom);
      } else box.replaceChildren(code, reason);
    });
    // The editor would put its cursor beside the drawing, which opens it even at the end of a drag
    box.addEventListener('mousedown', (e) => e.preventDefault());
    box.addEventListener('click', () => {
      if (!edit() && live.drawing) expand();
    });
    shown.set(box, live);
    live.show(this.source);
    return box;
  }

  ignoreEvent(): boolean {
    return true;
  }

  destroy(box: HTMLElement): void {
    shown.get(box)?.destroy();
  }
}

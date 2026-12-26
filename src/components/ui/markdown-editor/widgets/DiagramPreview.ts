import { WidgetType, type EditorView } from '@codemirror/view';
import { LiveDiagram } from './drawDiagram';

/** The diagram being typed. Half typed, it is wrong most of the time: the last good drawing stays, dimmed. */
class DiagramPreview {
  readonly dom = document.createElement('div');
  private readonly panel = document.createElement('div');
  private readonly live: LiveDiagram;
  private readonly view: EditorView;
  private readonly resized = new ResizeObserver(() => this.place());

  constructor(view: EditorView) {
    this.view = view;
    const drawing = document.createElement('div');
    const reason = document.createElement('div');
    this.dom.className = 'cm-diagram-preview';
    this.panel.className = 'cm-diagram-panel';
    drawing.className = 'cm-diagram-drawing';
    reason.className = 'cm-diagram-reason';
    this.panel.append(drawing, reason);
    this.dom.append(this.panel);
    this.live = new LiveDiagram(drawing, (problem) => {
      drawing.classList.toggle('is-stale', problem !== null);
      reason.textContent = problem ?? '';
    });
    this.resized.observe(this.panel);
  }

  show(source: string): void {
    this.live.show(source);
    this.place();
  }

  destroy(): void {
    this.live.destroy();
    this.resized.disconnect();
  }

  /** Beside its source the drawing hangs up from here, and this takes only the height that is left over. */
  private place(): void {
    this.view.requestMeasure({
      key: this,
      read: () => {
        if (getComputedStyle(this.panel).position !== 'absolute') return null;
        let source = 0;
        for (let line = this.dom.previousElementSibling; line?.classList.contains('cm-diagram-line'); line = line.previousElementSibling) {
          source = this.dom.getBoundingClientRect().top - line.getBoundingClientRect().top;
        }
        return { source, rest: Math.max(0, this.panel.offsetHeight - source) };
      },
      write: (beside) => {
        this.dom.style.height = beside ? `${beside.rest}px` : '';
        this.panel.style.top = beside ? `${-beside.source}px` : '';
      },
    });
  }
}

const previews = new WeakMap<HTMLElement, DiagramPreview>();

/** Sits under the source of an open diagram. */
export class DiagramPreviewWidget extends WidgetType {
  private readonly source: string;

  constructor(source: string) {
    super();
    this.source = source;
  }

  eq(other: DiagramPreviewWidget): boolean {
    return this.source === other.source;
  }

  toDOM(view: EditorView): HTMLElement {
    const preview = new DiagramPreview(view);
    previews.set(preview.dom, preview);
    preview.show(this.source);
    return preview.dom;
  }

  updateDOM(dom: HTMLElement): boolean {
    const preview = previews.get(dom);
    preview?.show(this.source);
    return preview !== undefined;
  }

  destroy(dom: HTMLElement): void {
    previews.get(dom)?.destroy();
  }
}

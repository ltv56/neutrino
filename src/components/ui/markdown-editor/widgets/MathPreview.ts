import { WidgetType, type EditorView } from '@codemirror/view';
import { log } from '@/lib/logger';
import { drawMath, isMathLoaded, loadMath } from './drawMath';

/** The formula being typed. Half typed, it is wrong most of the time: the last good drawing stays, dimmed. */
export class MathPreview {
  readonly dom = document.createElement('div');
  private readonly drawing = document.createElement('div');
  private readonly reason = document.createElement('div');
  private readonly isDisplay: boolean;
  private readonly view: EditorView;
  private tex = '';

  constructor(view: EditorView, isDisplay: boolean) {
    this.view = view;
    this.isDisplay = isDisplay;
    this.dom.className = 'cm-math-preview';
    this.drawing.className = 'cm-math-drawing';
    this.reason.className = 'cm-math-reason';
    this.dom.append(this.drawing, this.reason);
  }

  show(tex: string): void {
    this.tex = tex;
    if (!isMathLoaded()) {
      loadMath()
        .then(() => {
          this.draw();
          this.view.requestMeasure();
        })
        .catch((err) => log.error('Could not load KaTeX:', err));
    } else this.draw();
  }

  private draw(): void {
    const problem = drawMath(this.drawing, this.tex, this.isDisplay);
    this.drawing.classList.toggle('is-stale', problem !== null);
    this.reason.textContent = problem ?? '';
  }
}

const previews = new WeakMap<HTMLElement, MathPreview>();

/** Sits under the text of an open block. */
export class MathPreviewWidget extends WidgetType {
  private readonly tex: string;

  constructor(tex: string) {
    super();
    this.tex = tex;
  }

  eq(other: MathPreviewWidget): boolean {
    return this.tex === other.tex;
  }

  toDOM(view: EditorView): HTMLElement {
    const preview = new MathPreview(view, true);
    previews.set(preview.dom, preview);
    preview.show(this.tex);
    return preview.dom;
  }

  updateDOM(dom: HTMLElement): boolean {
    const preview = previews.get(dom);
    preview?.show(this.tex);
    return preview !== undefined;
  }
}

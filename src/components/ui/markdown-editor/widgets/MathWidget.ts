import { WidgetType, type EditorView } from '@codemirror/view';
import { log } from '@/lib/logger';
import type { NoteMath } from '@/lib/markdownMath';
import { drawMath, isMathLoaded, loadMath } from './drawMath';

const LINE_HEIGHT = 24;

/** A drawn formula. One that KaTeX cannot read stays as its text, underlined. */
export class MathWidget extends WidgetType {
  private readonly math: NoteMath;
  private readonly source: string;

  constructor(math: NoteMath, source: string) {
    super();
    this.math = math;
    this.source = source;
  }

  eq(other: MathWidget): boolean {
    return this.source === other.source && this.math.isBlock === other.math.isBlock;
  }

  get estimatedHeight(): number {
    return this.math.isBlock ? this.math.tex.split('\n').length * LINE_HEIGHT + 36 : -1;
  }

  toDOM(view: EditorView): HTMLElement {
    const { isBlock } = this.math;
    const box = document.createElement(isBlock ? 'div' : 'span');
    box.className = isBlock ? 'cm-math cm-math-block' : 'cm-math';
    // Its text until it is drawn
    box.textContent = this.source;
    if (isMathLoaded()) this.draw(box);
    else {
      loadMath()
        .then(() => {
          this.draw(box);
          view.requestMeasure();
        })
        .catch((err) => log.error('Could not load KaTeX:', err));
    }
    return box;
  }

  private draw(box: HTMLElement): void {
    const problem = drawMath(box, this.math.tex, this.math.isDisplay);
    if (problem === null) return;
    box.classList.add('is-wrong');
    box.dataset.tooltip = problem;
  }

  ignoreEvent(): boolean {
    return false;
  }
}

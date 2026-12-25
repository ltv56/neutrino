import { WidgetType } from '@codemirror/view';
import type { NoteMath } from '@/lib/markdownMath';
import { fillMath } from './drawMath';

const LINE_HEIGHT = 24;

/** A drawn formula. */
export class MathWidget extends WidgetType {
  private readonly math: NoteMath;
  private readonly source: string;

  constructor(math: NoteMath, source: string) {
    super();
    this.math = math;
    this.source = source;
  }

  eq(other: MathWidget): boolean {
    return this.source === other.source && this.math.tex === other.math.tex && this.math.isBlock === other.math.isBlock;
  }

  get estimatedHeight(): number {
    return this.math.isBlock ? this.math.tex.split('\n').length * LINE_HEIGHT + 36 : -1;
  }

  toDOM(): HTMLElement {
    const { tex, isDisplay, isBlock } = this.math;
    const box = document.createElement(isBlock ? 'div' : 'span');
    box.className = isBlock ? 'cm-math cm-math-block' : 'cm-math';
    box.textContent = this.source;
    fillMath(box, tex, isDisplay);
    return box;
  }

  ignoreEvent(): boolean {
    return false;
  }
}

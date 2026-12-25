import { EditorView } from '@codemirror/view';
import type { KatexOptions } from 'katex';
import { log } from '@/lib/logger';

type Render = (tex: string, element: HTMLElement, options: KatexOptions) => void;

let render: Render | null = null;
let loading: Promise<void> | null = null;

/** KaTeX comes with the first formula, so notes without one do not wait for it. */
function loadMath(): Promise<void> {
  loading ??= Promise.all([import('katex'), import('katex/dist/katex.min.css')])
    .then(([katex]) => {
      render = katex.default.render;
    })
    .catch((err) => {
      // The next formula tries again
      loading = null;
      throw err;
    });
  return loading;
}

/** Draws now, or once KaTeX is here and then has the editor around the element measured again. */
export function whenLoaded(element: HTMLElement, draw: () => void): void {
  if (render) {
    draw();
    return;
  }
  loadMath()
    .then(() => {
      draw();
      const editor = element.closest<HTMLElement>('.cm-editor');
      if (editor) EditorView.findFromDOM(editor)?.requestMeasure();
    })
    .catch((err) => log.error('Could not load KaTeX:', err));
}

// Notes can hold text from anywhere: no links or images, no endless macros, no page-sized boxes
const SAFE: KatexOptions = { trust: false, maxExpand: 1000, maxSize: 20, strict: 'ignore', throwOnError: true, errorColor: 'var(--danger)' };

/** Draws a formula into an element, or leaves it as it is and returns what is wrong. */
export function drawMath(element: HTMLElement, tex: string, isDisplay: boolean): string | null {
  if (!render) return null;
  const drawn = document.createElement('span');
  try {
    render(tex, drawn, { ...SAFE, displayMode: isDisplay });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return message.replace(/^KaTeX parse error: /, '').replace(/ at (?:position \d+|end of input):[\s\S]*$/, '');
  }
  element.replaceChildren(...drawn.childNodes);
  return null;
}

/** Fills a box that holds the text of a formula. One that KaTeX cannot read stays as that text, underlined. */
export function fillMath(box: HTMLElement, tex: string, isDisplay: boolean): void {
  whenLoaded(box, () => {
    const problem = drawMath(box, tex, isDisplay);
    if (problem === null) return;
    box.classList.add('is-wrong');
    box.dataset.tooltip = problem;
  });
}

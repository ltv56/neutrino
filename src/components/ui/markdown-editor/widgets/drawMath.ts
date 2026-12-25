import type { KatexOptions } from 'katex';

type Render = (tex: string, element: HTMLElement, options: KatexOptions) => void;

let render: Render | null = null;
let loading: Promise<void> | null = null;

/** KaTeX comes with the first formula, so notes without one do not wait for it. */
export function loadMath(): Promise<void> {
  loading ??= Promise.all([import('katex'), import('katex/dist/katex.min.css')]).then(([katex]) => {
    render = katex.default.render;
  });
  return loading;
}

export const isMathLoaded = (): boolean => render !== null;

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

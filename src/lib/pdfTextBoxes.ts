/** A text item as drawn: `matrix` takes 1em text units to page pixels, `width` is its length in page pixels. */
export interface PlacedText {
  str: string;
  width: number;
  matrix: number[];
  rtl?: boolean;
}

/** Fractions of the page: they hold at any zoom, and while the zoom animation scales the page. */
export interface PageBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

// Around the letters, in em: enough for ascenders and descenders, and a gap to the outline
const ABOVE = 0.78;
const BELOW = 0.24;
const PAD = 0.05;
const MAX_SPACE_SLACK = 0.6;

const countSpaces = (text: string): number => text.split(' ').length - 1;

/**
 * Where characters `from`..`to` of an item are on the page. `measure` gives a text's width in em.
 * The text layer cannot answer this: it squeezes a stand-in font to the item's width, so words inside a line drift.
 * `exact`: `measure` uses the PDF's own font, so what is left over is the word spacing of a justified line.
 */
export function textBox(
  { str, width, matrix, rtl = false }: PlacedText,
  from: number,
  to: number,
  page: { width: number; height: number },
  measure: (text: string) => number,
  exact: boolean
): PageBox {
  const [a, b, c, d, x, y] = matrix;
  const em = Math.hypot(a, b) || 1;
  const natural = measure(str) * em;
  const spaces = countSpaces(str);
  const slack = spaces > 0 ? (width - natural) / spaces : 0;
  const spread = exact && spaces > 0 && Math.abs(slack) <= MAX_SPACE_SLACK * em;
  const at = (n: number): number => {
    const before = str.slice(0, n);
    const along = measure(before) * em;
    if (spread) return along + countSpaces(before) * slack;
    return natural > 0 ? (along / natural) * width : 0;
  };

  let start = at(from);
  let end = at(to);
  if (rtl) [start, end] = [width - end, width - start];
  start -= PAD * em;
  end += PAD * em;

  const corners = [start, end].flatMap((along) =>
    [ABOVE, -BELOW].map((up) => [x + (a / em) * along + c * up, y + (b / em) * along + d * up])
  );
  const xs = corners.map((corner) => corner[0]);
  const ys = corners.map((corner) => corner[1]);
  const left = Math.min(...xs);
  const top = Math.min(...ys);
  return {
    left: left / page.width,
    top: top / page.height,
    width: (Math.max(...xs) - left) / page.width,
    height: (Math.max(...ys) - top) / page.height,
  };
}

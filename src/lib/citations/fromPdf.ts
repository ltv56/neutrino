import type { TextItem } from './types';

interface PdfTextItem {
  str: string;
  transform: number[];
  width: number;
  hasEOL: boolean;
}

const isText = (item: object): item is PdfTextItem => 'str' in item && 'transform' in item;

/** Text of a page as pdf.js gives it. The size comes from the matrix: `height` is 0 for some fonts. */
export function toTextItems(items: readonly object[]): TextItem[] {
  return items.filter(isText).map(({ str, transform, width, hasEOL }) => ({
    text: str,
    x: transform[4],
    y: transform[5],
    width,
    height: Math.hypot(transform[2], transform[3]),
    endsLine: hasEOL,
  }));
}

import type { CitationPage, PageLink, TextItem } from './types';

interface Row {
  text: string;
  x?: number;
  size?: number;
}

/** A page for tests: one row of text per line, from the top down. */
export function pageOf(rows: (string | Row)[], links: PageLink[] = []): CitationPage {
  const items = rows.map((row, i): TextItem => {
    const { text, x = 50, size = 10 } = typeof row === 'string' ? { text: row } : row;
    return { text, x, y: 700 - i * 12, width: text.length * 5, height: size, endsLine: true };
  });
  return { items, links };
}

/** A small raised number after a text, as in "shown before¹²". */
export function raised(y: number, before: string, number: string): TextItem[] {
  return [
    { text: before, x: 50, y, width: before.length * 5, height: 10, endsLine: false },
    { text: number, x: 50 + before.length * 5, y: y + 4, width: number.length * 3, height: 6, endsLine: true },
  ];
}

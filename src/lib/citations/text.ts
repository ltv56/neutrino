const LIGATURES: Record<string, string> = { ﬁ: 'fi', ﬂ: 'fl', ﬀ: 'ff', ﬃ: 'ffi', ﬄ: 'ffl' };

/** Letters without accents, also when the PDF draws the accent as a sign of its own: "Munafo ` MR". */
export function plain(text: string): string {
  return text
    .replace(/[ﬁﬂﬀﬃﬄ]/g, (c) => LIGATURES[c])
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/(?<=\p{L})\s?[\u00a8\u00b4`\u02c6\u02dc]\s?(?=\p{Ll})/gu, '')
    .replace(/\s?[\u00a8\u00b4\u02c6\u02dc]/g, '');
}

/** Only letters and digits, so spaces, hyphens and case do not matter. */
export function squash(text: string): string {
  return plain(text)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '');
}

/** Years as written, "2018a" too; not the digits of an id such as arXiv:1907.11692. */
export function yearsIn(text: string): string[] {
  return text.match(/(?<![\d.:/])(?:1[6-9]|20)\d{2}[a-z]?(?!\d|\.\d)/g) ?? [];
}

export function median(values: number[]): number {
  return [...values].sort((a, b) => a - b)[values.length >> 1] ?? 0;
}

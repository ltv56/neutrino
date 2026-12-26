export interface PageSplit {
  title: string;
  page: number | null;
  highlightId: string | null;
}

// Accepts "Title#5", "Title#p5", "Title#page=5", and optional "@<highlightId>";
// anything else stays part of the title.
const PAGE_SUFFIX = /^(.+)#(?:page=|p)?(\d+)(?:@([A-Za-z0-9_-]+))?$/;

export function splitPageSuffix(text: string): PageSplit {
  const m = PAGE_SUFFIX.exec(text);
  if (!m) return { title: text, page: null, highlightId: null };
  return {
    title: m[1],
    page: parseInt(m[2], 10),
    highlightId: m[3] ?? null,
  };
}

export interface QuoteEmbed {
  title: string;
  page: number;
  highlightId: string;
}

// The inside of ![[doc:Title#p3@id]]; other embed kinds return null.
export function parseQuoteEmbed(inner: string): QuoteEmbed | null {
  if (!/^doc:/i.test(inner)) return null;
  const { title, page, highlightId } = splitPageSuffix(inner.slice(4));
  if (page === null || highlightId === null) return null;
  return { title, page, highlightId };
}

/** Splits [[target|shown text]]. In a table the pipe is written \|. */
export function splitAlias(inner: string): { target: string; alias: string | null } {
  const pipe = inner.indexOf('|');
  if (pipe === -1) return { target: inner, alias: null };
  return { target: inner.slice(0, inner[pipe - 1] === '\\' ? pipe - 1 : pipe), alias: inner.slice(pipe + 1) };
}

export interface WikiLink extends PageSplit {
  /** Named as a document; any other name may be a note or a document. */
  isDocument: boolean;
}

export function readWikiLink(inner: string): WikiLink {
  const { target } = splitAlias(inner);
  const split = splitPageSuffix(target.replace(/^(?:doc|note):/, ''));
  const isDocument = target.startsWith('doc:') || /\.(?:pdf|docx|txt)$/.test(split.title);
  return { ...split, title: isDocument ? split.title : split.title.replace(/\.md$/, ''), isDocument };
}

/** The inside of the [[link]] at a place in a line. */
export function wikiLinkAt(line: string, offset: number): string | null {
  for (const match of line.matchAll(/\[\[([^\]]+)\]\]/g)) {
    if (offset >= match.index && offset < match.index + match[0].length) return match[1];
  }
  return null;
}

/** How a note shows [[...]] when it is not being edited. */
export function wikiLinkLabel(rawInner: string): string {
  const { alias } = splitAlias(rawInner);
  if (alias !== null) return alias.trim() || rawInner;
  const cleaned = rawInner.replace(/^(?:doc|note):/i, '');
  const split = splitPageSuffix(cleaned);
  if (split.page !== null) {
    const title = split.title.replace(/\.md$/i, '').trim();
    return `${title} · p.${split.page}`;
  }
  return cleaned.replace(/\.md$/i, '');
}

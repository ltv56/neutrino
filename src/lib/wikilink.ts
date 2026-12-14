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

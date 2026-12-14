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

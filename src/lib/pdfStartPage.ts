/** A request to open a PDF on a page, e.g. from a link. One object per request. */
export interface OpenAt {
  page: number;
}

// The tab keeps its request while the viewer remounts, so remember which ones were already honoured
const honoured = new WeakSet<OpenAt>();

/** The requested page the first time, then the saved reading progress, else page 1. */
export function chooseStartPage(opts: { openAt?: OpenAt; readingProgress: number; numPages: number }): number {
  const { openAt, readingProgress, numPages } = opts;
  if (openAt && !honoured.has(openAt) && openAt.page >= 1 && openAt.page <= numPages) {
    honoured.add(openAt);
    return openAt.page;
  }
  return readingProgress > 0 && readingProgress <= numPages ? readingProgress : 1;
}

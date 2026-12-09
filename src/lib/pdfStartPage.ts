/**
 * Page to open a PDF on: an explicit initial page (once per request), else the saved
 * reading progress, else page 1. `usedInitial` tells the caller to mark the request consumed.
 */
export function chooseStartPage(opts: {
  initialPage?: number;
  initialConsumed: boolean;
  readingProgress: number;
  numPages: number;
}): { page: number; usedInitial: boolean } {
  const { initialPage, initialConsumed, readingProgress, numPages } = opts;
  if (initialPage && initialPage >= 1 && initialPage <= numPages && !initialConsumed) {
    return { page: initialPage, usedInitial: true };
  }
  if (readingProgress > 0 && readingProgress <= numPages) {
    return { page: readingProgress, usedInitial: false };
  }
  return { page: 1, usedInitial: false };
}

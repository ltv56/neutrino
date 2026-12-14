// Formats a PDF selection as a Markdown blockquote linked to its anchored highlight.
export function formatQuoteBlock(
  quote: string,
  documentTitle: string,
  pageNumber: number,
  highlightId: string
): string {
  const cleanedQuote = quote.replace(/\s+/g, ' ').trim();
  const safeTitle = documentTitle.replace(/[[\]|]/g, '').trim() || 'Document';
  return `> "${cleanedQuote}" — [[doc:${safeTitle}#p${pageNumber}@${highlightId}]]`;
}

import { parseQuoteEmbed, type QuoteEmbed } from './wikilink';

// Formats a PDF selection as a Markdown blockquote linked to its anchored highlight.
export function formatQuoteBlock(
  quote: string,
  documentTitle: string,
  pageNumber: number,
  highlightId: string
): string {
  const cleanedQuote = quote.replace(/\s+/g, ' ').trim();
  const safeTitle = documentTitle.replace(/[[\]|]/g, '').trim() || 'Document';
  return `> "${cleanedQuote}" — ![[doc:${safeTitle}#p${pageNumber}@${highlightId}]]`;
}

const QUOTE_LINE = /^>\s?"(.*)"\s+—\s+!\[\[([^\]]+)\]\]\s*$/;

// A whole line that renders as one card; the text in the note is what the card shows.
export function parseQuoteLine(line: string): { text: string; embed: QuoteEmbed } | null {
  const match = QUOTE_LINE.exec(line);
  if (!match) return null;
  const embed = parseQuoteEmbed(match[2]);
  return embed ? { text: match[1], embed } : null;
}

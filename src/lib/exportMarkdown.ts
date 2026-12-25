import { parseQuoteEmbed } from './wikilink';

const FENCE = /^\s*(`{3,}|~{3,})(.*)$/;
const EMBED = /!\[\[([^\]]+)\]\]/g;

// The fence open after this line, or null. Follows the CommonMark opening and closing rules.
export function nextFence(open: string | null, line: string): string | null {
  const match = FENCE.exec(line);
  if (!match) return open;
  const [, run, rest] = match;
  if (open === null) return run[0] === '`' && rest.includes('`') ? null : run;
  const closes = run[0] === open[0] && run.length >= open.length && rest.trim() === '';
  return closes ? null : open;
}

// Quote embeds only resolve inside the app; everything else is kept as written.
export function toExportMarkdown(content: string): string {
  let fence: string | null = null;
  return content
    .split('\n')
    .map((line) => {
      const previous = fence;
      fence = nextFence(fence, line);
      if (previous !== null || fence !== null) return line;
      return line.replace(EMBED, (whole, inner: string) => {
        const quote = parseQuoteEmbed(inner);
        return quote ? `${quote.title}, p. ${quote.page}` : whole;
      });
    })
    .join('\n');
}

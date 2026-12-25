// Plain-text preview of markdown for list snippets. Not a parser: it only removes the common markers.
export function stripMarkdown(markdown: string): string {
  return markdown
    .replace(/^\s*```.*$/gm, '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[\[([^\]|]*\|)?([^\]]*)\]\]/g, (_m, alias: string | undefined, shown: string) =>
      alias ? shown : shown.replace(/^(?:note|doc):/, '').replace(/#.*$/, '')
    )
    // Truncated snippets from DB previews may end mid-wikilink (e.g. "See [[doc:Paper...")
    .replace(/\[\[(?:note:|doc:)?/g, '')
    .replace(/\]\]/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    // The rule of a table, which a snippet may cut short, then the pipes of its rows
    .replace(/^[ \t]*\|[ \t|:-]+(?:\.{3})?$/gm, '')
    .replace(/^[ \t]*\|.*$/gm, (row) => row.replace(/<br\s*\/?>/gi, ' ').replace(/\\\||\|/g, (pipe) => (pipe === '|' ? ' ' : '|')))
    .replace(/^\s{0,3}(?:#{1,6}\s+|>\s?|[-*+]\s+(?:\[[ xX]\]\s+)?|\d+[.)]\s+)/gm, '')
    .replace(/(\*\*|__)(.+?)\1/g, '$2')
    .replace(/\*(?!\s)([^*\n]+?)(?<!\s)\*/g, '$1')
    .replace(/~~(.+?)~~/g, '$1')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

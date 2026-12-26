import { findDiagrams } from './markdownDiagram';
import { findMath } from './markdownMath';

// Plain-text preview of markdown for list snippets. Not a parser: it only removes the common markers.
export function stripMarkdown(note: string): string {
  // The source of a diagram says little in a line; a snippet may cut it short
  const markdown = findDiagrams(note)
    .reduceRight((rest, { from, to }) => rest.slice(0, from) + rest.slice(to), note)
    .replace(/^(?:`{3,}|~{3,})[ \t]*mermaid\b[\s\S]*/im, '');
  // Set aside, or the stars and brackets of a formula would go too
  const math = findMath(markdown);
  const text = math.reduceRight((rest, { from, to }, i) => `${rest.slice(0, from)}\uE000${i}\uE001${rest.slice(to)}`, markdown);
  return text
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
    .replace(/\uE000(\d+)\uE001/g, (whole, i: string) => math[Number(i)]?.tex ?? whole)
    .replace(/\s+/g, ' ')
    .trim();
}

import type { Highlight } from '@/types';
import { isCommentOnly } from './comments';
import { nextFence, toExportMarkdown } from './exportMarkdown';
import { highlightColor } from './highlightFilter';
import { anchorRects } from './highlightGeometry';

export interface ExportChoices {
  notes: boolean;
  highlights: boolean;
  pdfs: boolean;
  as: 'folder' | 'file';
}

export interface ExportPaper {
  id: string;
  title: string;
  highlights: Highlight[];
}

export interface ExportSource {
  title: string;
  notes: { title: string; content: string }[];
  papers: ExportPaper[];
}

export interface ExportFile {
  folder: 'root' | 'notes' | 'highlights';
  title: string;
  content: string;
}

export const countOf = (n: number, noun: string): string => `${n} ${noun}${n === 1 ? '' : 's'}`;

export const nameOfPaper = (title: string): string => title.replace(/\s*\.pdf$/i, '');
const topOf = (h: Highlight): number => anchorRects(h.position_data)[0]?.y ?? 0;

// In one file a note sits under its own title, so its headings go below that
function lowerHeadings(content: string, by: number): string {
  let fence: string | null = null;
  return content
    .split('\n')
    .map((line) => {
      const previous = fence;
      fence = nextFence(fence, line);
      if (previous !== null || fence !== null) return line;
      return line.replace(/^(#{1,6})(?=\s)/, (marks) => '#'.repeat(Math.min(6, marks.length + by)));
    })
    .join('\n');
}

function listHighlights({ title, highlights }: ExportPaper, colorName: (color: string) => string): string {
  const pages = new Map<number, string[]>();
  const inOrder = [...highlights].sort(
    (a, b) => a.page_number - b.page_number || topOf(a) - topOf(b) || a.created_at.localeCompare(b.created_at)
  );
  for (const h of inOrder) {
    const color = highlightColor(h);
    const kind = color ? colorName(color) : isCommentOnly(h) ? 'Comment' : 'Figure';
    const text = h.content?.replace(/\s+/g, ' ').trim();
    const what = text ? `"${text}"` : `${nameOfPaper(title)}, p. ${h.page_number}`;
    const comment = h.note?.trim().replace(/^(?=.)/gm, '  ');
    const lines = pages.get(h.page_number) ?? [];
    lines.push(`- [${kind}] ${what}${comment ? `\n${comment}` : ''}`);
    pages.set(h.page_number, lines);
  }
  return [...pages].map(([page, lines]) => `**Page ${page}**\n\n${lines.join('\n')}`).join('\n\n');
}

/** The Markdown to write, and the papers whose PDF goes with it. */
export function buildExport(
  { title, notes, papers }: ExportSource,
  choices: ExportChoices,
  colorName: (color: string) => string
): { files: ExportFile[]; documentIds: string[] } {
  const documentIds = choices.pdfs ? papers.map((p) => p.id) : [];
  const listed = choices.highlights ? papers.filter((p) => p.highlights.length > 0) : [];
  const written = choices.notes ? notes : [];

  if (choices.as === 'folder') {
    return {
      documentIds,
      files: [
        ...written.map((n): ExportFile => ({ folder: 'notes', title: n.title, content: toExportMarkdown(n.content) })),
        ...listed.map((p): ExportFile => ({
          folder: 'highlights',
          title: nameOfPaper(p.title),
          content: `# ${nameOfPaper(p.title)}\n\n${listHighlights(p, colorName)}\n`,
        })),
      ],
    };
  }

  const parts = [
    ...written.map((n, i) => `${i === 0 ? '## Notes\n\n' : ''}### ${n.title}\n\n${lowerHeadings(toExportMarkdown(n.content), 3).trim()}`),
    ...listed.map((p, i) => `${i === 0 ? '## Highlights\n\n' : ''}### ${nameOfPaper(p.title)}\n\n${listHighlights(p, colorName)}`),
  ];
  return {
    documentIds,
    files: parts.length > 0 ? [{ folder: 'root', title, content: `${[`# ${title}`, ...parts].join('\n\n')}\n` }] : [],
  };
}

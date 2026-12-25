import { describe, expect, it } from 'vitest';
import type { Highlight } from '@/types';
import { buildExport, type ExportChoices, type ExportSource } from './exportBundle';

const make = (over: Partial<Highlight>): Highlight =>
  ({ id: 'h', page_number: 1, position_data: { rects: [{ x: 0, y: 10, width: 1, height: 1 }] }, metadata: { color: '#ffff00' }, created_at: '1', content: 'text', ...over }) as Highlight;
const at = (y: number) => ({ rects: [{ x: 0, y, width: 1, height: 1 }] });
const source = (over: Partial<ExportSource> = {}): ExportSource => ({
  title: 'Review',
  notes: [{ title: 'Idea', content: '# Why\n\nbecause ![[bert.pdf#p3@abc]]' }],
  papers: [{ id: 'd1', title: 'bert.pdf', highlights: [make({})] }],
  ...over,
});
const choices: ExportChoices = { notes: true, highlights: true, pdfs: false, as: 'folder' };
const nameOf = (color: string): string => (color === '#ffff00' ? 'Key point' : 'Blue');
const one = (over: Partial<ExportSource>) => buildExport(source(over), { ...choices, notes: false }, nameOf).files[0].content;

describe('buildExport', () => {
  it('writes a file for each note and each paper with highlights', () => {
    const { files, documentIds } = buildExport(
      source({ papers: [{ id: 'd1', title: 'bert.pdf', highlights: [make({})] }, { id: 'd2', title: 'empty.pdf', highlights: [] }] }),
      choices,
      nameOf
    );
    expect(files.map((f) => `${f.folder}/${f.title}`)).toEqual(['notes/Idea', 'highlights/bert']);
    expect(files[1].content).toBe('# bert\n\n**Page 1**\n\n- [Key point] "text"\n');
    expect(documentIds).toEqual([]);
  });

  it('takes the PDFs of every paper, with or without highlights', () => {
    const papers = [{ id: 'd1', title: 'a.pdf', highlights: [] }, { id: 'd2', title: 'b.pdf', highlights: [] }];
    expect(buildExport(source({ papers }), { ...choices, pdfs: true }, nameOf).documentIds).toEqual(['d1', 'd2']);
  });

  it('puts all in one file, headings of a note below its title', () => {
    const { files } = buildExport(source({ notes: [{ title: 'Idea', content: '# Why\n\n```\n# not a heading\n```' }] }), { ...choices, as: 'file' }, nameOf);
    expect(files).toHaveLength(1);
    expect(files[0]).toMatchObject({ folder: 'root', title: 'Review' });
    expect(files[0].content).toBe(
      '# Review\n\n## Notes\n\n### Idea\n\n#### Why\n\n```\n# not a heading\n```\n\n## Highlights\n\n### bert\n\n**Page 1**\n\n- [Key point] "text"\n'
    );
  });

  it('has no file when nothing was picked or there is nothing to write', () => {
    expect(buildExport(source(), { ...choices, notes: false, highlights: false, as: 'file' }, nameOf).files).toEqual([]);
    expect(buildExport(source({ notes: [], papers: [] }), { ...choices, as: 'file' }, nameOf).files).toEqual([]);
  });

  it('follows the page, then the place on it', () => {
    const highlights = [
      make({ content: 'c', page_number: 10 }),
      make({ content: 'b', page_number: 2, position_data: at(50) }),
      make({ content: 'a', page_number: 2, position_data: at(5) }),
    ];
    expect(one({ papers: [{ id: 'd', title: 'x', highlights }] })).toBe(
      '# x\n\n**Page 2**\n\n- [Key point] "a"\n- [Key point] "b"\n\n**Page 10**\n\n- [Key point] "c"\n'
    );
  });

  it('keeps a comment under its passage, and a quote on one line', () => {
    const highlights = [make({ content: 'pre-\ntrained  model', note: 'line one\n\nline two' })];
    expect(one({ papers: [{ id: 'd', title: 'x', highlights }] })).toContain('- [Key point] "pre- trained model"\n  line one\n\n  line two\n');
  });

  it('names comments and figures, which have no color', () => {
    const highlights = [
      make({ metadata: { kind: 'comment' }, note: 'why?' }),
      make({ content: undefined, position_data: { area: { x: 0, y: 90, width: 1, height: 1 } }, page_number: 1 }),
    ];
    expect(one({ papers: [{ id: 'd', title: 'x', highlights }] })).toContain('- [Comment] "text"\n  why?\n- [Figure] x, p. 1\n');
  });
});

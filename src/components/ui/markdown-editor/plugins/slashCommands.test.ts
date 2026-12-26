import { describe, expect, it } from 'vitest';
import { EditorState } from '@codemirror/state';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { CompletionContext } from '@codemirror/autocomplete';
import type { EditorView } from '@codemirror/view';
import { findMath } from '@/lib/markdownMath';
import { findDiagrams } from '@/lib/markdownDiagram';
import { findTables } from '@/lib/markdownTable';
import mermaid from 'mermaid';
import { DIAGRAM_COMMANDS, SLASH_COMMANDS, slashChange, slashCompletions } from './slashCommands';

const ctx = (doc: string, pos = doc.length): CompletionContext =>
  new CompletionContext(
    EditorState.create({ doc, extensions: [markdown({ base: markdownLanguage })] }),
    pos,
    false
  );

describe('slashCompletions', () => {
  it('opens on a slash at the start of a line and lists every command', () => {
    const result = slashCompletions(ctx('/'));
    expect(result?.from).toBe(0);
    expect(result?.options.map((o) => o.label)).toEqual(SLASH_COMMANDS.map((c) => c.label));
  });

  it('opens after indentation and starts at the slash', () => {
    expect(slashCompletions(ctx('first\n  /'))?.from).toBe(8);
  });

  it('does not open in the middle of a sentence or a path', () => {
    expect(slashCompletions(ctx('and/or'))).toBeNull();
    expect(slashCompletions(ctx('see /usr'))).toBeNull();
  });

  it('does not open inside a fenced code block', () => {
    expect(slashCompletions(ctx('```\n/'))).toBeNull();
  });

  it('does not open inside an indented code block', () => {
    expect(slashCompletions(ctx('text\n\n    code\n    /'))).toBeNull();
  });

  it('puts the cursor between the signs of a new formula', () => {
    const formula = SLASH_COMMANDS.find((c) => c.label === 'Formula')!;
    const { changes, selection } = slashChange(formula, 0, 1);
    const typed = changes.insert.slice(0, selection.anchor) + 'x' + changes.insert.slice(selection.anchor);
    expect(findMath(typed)).toMatchObject([{ tex: 'x', isBlock: true }]);
  });

  it('filters by what follows the slash, ignoring case', () => {
    expect(slashCompletions(ctx('/QUO'))?.options.map((o) => o.label)).toEqual(['Quote']);
    expect(slashCompletions(ctx('/zzz'))).toBeNull();
  });
});

describe('diagram commands', () => {
  const labels = (doc: string): string[] | undefined => slashCompletions(ctx(doc))?.options.map((o) => o.label);
  const all = DIAGRAM_COMMANDS.map((c) => c.label);

  it('shows the kinds once something is typed, by either name', () => {
    expect(labels('/')).toContain('Diagram');
    expect(labels('/dia')).toEqual(all);
    expect(labels('/seq')).toEqual(['Diagram: Sequence']);
  });

  it('inserts an example that can be drawn, with the cursor in it', async () => {
    for (const command of DIAGRAM_COMMANDS) {
      const { changes, selection } = slashChange(command, 0, 1);
      const [one, ...rest] = findDiagrams(changes.insert);
      expect(rest).toEqual([]);
      expect(selection.anchor).toBeGreaterThan(changes.insert.indexOf('\n'));
      expect(selection.anchor).toBeLessThan(one.to - 3);
      await expect(mermaid.render('test', one.source)).resolves.toMatchObject({ warnings: [] });
    }
  });

  it('starts at the beginning of the line, where a block can be drawn', () => {
    const doc = 'Text\n  /dia';
    let changed = '';
    const option = slashCompletions(ctx(doc))?.options[0];
    const view = {
      state: EditorState.create({ doc }),
      dispatch: (spec: Parameters<EditorState['update']>[0]) => {
        changed = view.state.update(spec).state.doc.toString();
      },
    };
    if (typeof option?.apply === 'function') option.apply(view as unknown as EditorView, option, 7, doc.length);
    expect(changed).toMatch(/^Text\n```mermaid\n/);
  });
});

describe('slashChange', () => {
  const quote = SLASH_COMMANDS.find((c) => c.label === 'Quote')!;
  const link = SLASH_COMMANDS.find((c) => c.label === 'Link to note')!;

  it('replaces the typed slash text with the markup and puts the cursor after it', () => {
    expect(slashChange(quote, 4, 8)).toEqual({ changes: { from: 4, to: 8, insert: '> ' }, selection: { anchor: 6 } });
  });

  it('puts the cursor in the first cell of a new table', () => {
    const table = SLASH_COMMANDS.find((c) => c.label === 'Table')!;
    const { changes, selection } = slashChange(table, 5, 9);
    expect(findTables(changes.insert)[0].rows.map((row) => row.length)).toEqual([3, 3, 3]);
    expect(selection.anchor).toBe(7);
  });

  it('leaves the cursor after [[ so note suggestions take over', () => {
    expect(slashChange(link, 0, 1)).toEqual({ changes: { from: 0, to: 1, insert: '[[' }, selection: { anchor: 2 } });
  });
});

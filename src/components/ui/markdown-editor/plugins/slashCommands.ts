import { startCompletion, type Completion, type CompletionContext, type CompletionResult } from '@codemirror/autocomplete';
import { syntaxTree } from '@codemirror/language';
import type { SyntaxNode } from '@lezer/common';
import type { EditorView } from '@codemirror/view';

export interface SlashCommand {
  label: string;
  hint: string;
  insert: string;
  /** Where the cursor goes in what is inserted; its end when left out. */
  cursor?: number;
  /** Takes the whole line: a block does not work indented. */
  isBlock?: boolean;
  // A note link continues into the [[ suggestions.
  opensNoteSuggestions?: boolean;
}

/** An example to change, with the cursor at the end of its first words. */
function diagram(label: string, hint: string, before: string, after: string): SlashCommand {
  const start = '```mermaid\n' + before;
  return { label, hint, insert: `${start}${after}\n\`\`\`\n`, cursor: start.length, isBlock: true };
}

const FLOWCHART = ['flowchart LR\n  A[Question', '] --> B[Method]\n  B --> C[Result]'] as const;

export const DIAGRAM_COMMANDS: SlashCommand[] = [
  diagram('Diagram: Flowchart', 'steps and arrows', ...FLOWCHART),
  diagram(
    'Diagram: Sequence',
    'who sends what',
    'sequenceDiagram\n  Reader->>Model: Question',
    '\n  Model->>Library: Search\n  Library-->>Model: Passages\n  Model-->>Reader: Answer'
  ),
  diagram('Diagram: Mind map', 'one idea, branches', 'mindmap\n  root((Topic', '))\n    Method\n      Data\n    Results\n    Limits'),
  diagram('Diagram: Timeline', 'dates in order', 'timeline\n  2017 : Transformer', '\n  2018 : BERT\n  2019 : RoBERTa'),
];

export const SLASH_COMMANDS: SlashCommand[] = [
  { label: 'Heading', hint: '##', insert: '## ' },
  { label: 'Bulleted list', hint: '-', insert: '- ' },
  { label: 'Quote', hint: '>', insert: '> ' },
  { label: 'Link to note', hint: '[[', insert: '[[', opensNoteSuggestions: true },
  { label: 'Table', hint: '| |', insert: '|  |  |  |\n| --- | --- | --- |\n|  |  |  |\n|  |  |  |\n', cursor: 2 },
  { label: 'Formula', hint: '$$', insert: '$$\n\n$$\n', cursor: 3 },
  diagram('Diagram', 'flowchart', ...FLOWCHART),
  { label: 'Divider', hint: '---', insert: '---\n' },
];

export const slashChange = (
  command: SlashCommand,
  from: number,
  to: number
): { changes: { from: number; to: number; insert: string }; selection: { anchor: number } } => ({
  changes: { from, to, insert: command.insert },
  selection: { anchor: from + (command.cursor ?? command.insert.length) },
});

const isInFencedCode = (context: CompletionContext): boolean => {
  for (let node: SyntaxNode | null = syntaxTree(context.state).resolveInner(context.pos, -1); node; node = node.parent) {
    if (node.name === 'FencedCode' || node.name === 'CodeBlock') return true;
  }
  return false;
};

export function slashCompletions(context: CompletionContext): CompletionResult | null {
  const line = context.state.doc.lineAt(context.pos);
  const typed = line.text.slice(0, context.pos - line.from);
  const match = /^\s*\/(\w*)$/.exec(typed);
  if (!match || isInFencedCode(context)) return null;

  const query = match[1].toLowerCase();
  // The kinds of diagram only once something is typed, or the full list gets long
  const offered = query === '' ? SLASH_COMMANDS : SLASH_COMMANDS.flatMap((c) => (c.label === 'Diagram' ? DIAGRAM_COMMANDS : [c]));
  const commands = offered.filter((c) => c.label.toLowerCase().includes(query));
  if (commands.length === 0) return null;

  const options: Completion[] = commands.map((command) => ({
    label: command.label,
    detail: command.hint,
    apply: (view: EditorView, _completion: Completion, from: number, to: number) => {
      const start = command.isBlock ? view.state.doc.lineAt(from).from : from;
      view.dispatch({ ...slashChange(command, start, to), userEvent: 'input.complete' });
      if (command.opensNoteSuggestions) startCompletion(view);
    },
  }));
  return { from: line.from + typed.indexOf('/'), options, filter: false };
}

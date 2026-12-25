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
  // A note link continues into the [[ suggestions.
  opensNoteSuggestions?: boolean;
}

export const SLASH_COMMANDS: SlashCommand[] = [
  { label: 'Heading', hint: '##', insert: '## ' },
  { label: 'Bulleted list', hint: '-', insert: '- ' },
  { label: 'Quote', hint: '>', insert: '> ' },
  { label: 'Link to note', hint: '[[', insert: '[[', opensNoteSuggestions: true },
  { label: 'Table', hint: '| |', insert: '|  |  |  |\n| --- | --- | --- |\n|  |  |  |\n|  |  |  |\n', cursor: 2 },
  { label: 'Formula', hint: '$$', insert: '$$\n\n$$\n', cursor: 3 },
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
  const commands = SLASH_COMMANDS.filter((c) => c.label.toLowerCase().includes(query));
  if (commands.length === 0) return null;

  const options: Completion[] = commands.map((command) => ({
    label: command.label,
    detail: command.hint,
    apply: (view: EditorView, _completion: Completion, from: number, to: number) => {
      view.dispatch({ ...slashChange(command, from, to), userEvent: 'input.complete' });
      if (command.opensNoteSuggestions) startCompletion(view);
    },
  }));
  return { from: line.from + typed.indexOf('/'), options, filter: false };
}

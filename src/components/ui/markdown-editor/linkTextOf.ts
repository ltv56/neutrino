import { EditorView } from '@codemirror/view';
import { wikiLinkAt } from '../../../lib/wikilink';

/** The inside of the [[link]] an element of a note belongs to. */
export function linkTextOf(element: Element): string | null {
  const link = element.closest<HTMLElement>('.cm-wikilink-text, .cm-wikilink-editing');
  if (!link) return null;
  // a link in a table has no place in the text
  const drawn = link.closest<HTMLElement>('[data-wiki-link]')?.dataset.wikiLink;
  if (drawn !== undefined) return drawn;
  const editor = link.closest<HTMLElement>('.cm-editor');
  const view = editor && EditorView.findFromDOM(editor);
  if (!view) return null;
  const pos = view.posAtDOM(link);
  const line = view.state.doc.lineAt(pos);
  return wikiLinkAt(line.text, pos - line.from);
}

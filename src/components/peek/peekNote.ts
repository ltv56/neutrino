import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { noteDrawing, noteSyntax } from '@/components/ui/markdown-editor/config/noteDrawing';
import { noteService } from '@/services';
import { PeekMessage, type PeekContent, type PeekItem } from './peekItem';

function drawNote(content: string): PeekContent {
  if (!content.trim()) throw new PeekMessage('This note is empty.');
  const element = document.createElement('div');
  element.className = 'peek-page peek-note custom-scrollbar';
  const page = element.appendChild(document.createElement('div'));
  // the plugins look for this class on the parent of the editor
  page.className = 'reading-mode';
  // a checkbox, a link or a diagram button must not act from a preview
  page.inert = true;
  const view = new EditorView({
    parent: page,
    state: EditorState.create({
      doc: content,
      extensions: [
        noteSyntax,
        noteDrawing,
        EditorView.lineWrapping,
        EditorView.editable.of(false),
        EditorState.readOnly.of(true),
      ],
    }),
  });
  return { element, body: page, onMounted: () => view.requestMeasure(), destroy: () => view.destroy() };
}

export async function peekNote(noteId: string): Promise<PeekItem> {
  const note = await noteService.getById(noteId);
  if (!note) throw new PeekMessage('This note is no longer there.');
  return { title: note.title || 'Untitled', draw: async () => drawNote(note.content ?? '') };
}

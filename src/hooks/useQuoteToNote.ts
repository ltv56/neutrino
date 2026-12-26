import { useCallback, useContext, useState } from 'react';
import { openNoteBeside } from '@/components/pdf/openNote';
import { highlightService, noteLinkService, noteService } from '@/services';
import { saveNoteText } from '@/services/noteText';
import { PaneContext } from '@/contexts/PaneContext';
import { useToast } from '@/contexts/ToastContext';
import { useSessionsContext } from '@/hooks/sessions/useSessionsContext';
import type { useHighlights } from '@/hooks/useHighlights';
import { appendToNote } from '@/lib/clipboardInsert';
import { isFigure } from '@/lib/comments';
import type { Rect } from '@/lib/highlightGeometry';
import { currentTarget, findTarget, removeBlock } from '@/lib/noteTargets';
import { formatFigureBlock, formatQuoteBlock } from '@/lib/quoteToNote';
import type { Highlight } from '@/types/highlight';

const syncNoteLinks = (noteId: string, content: string): Promise<void> =>
  noteLinkService
    .syncLinks(noteId, noteLinkService.parseLinks(content))
    .catch((err) => console.error('Failed to sync note links:', err));

interface Quote {
  markdown: string;
  highlight: Highlight;
  anchor: { x: number; y: number };
  // set when moving an added quote: it stays in that note until another one is picked
  from?: { noteId: string; title: string; box: DOMRect; takeBack: () => Promise<void>; isPaperNote: boolean };
}

type Highlights = ReturnType<typeof useHighlights>;

interface QuoteToNoteOptions extends Pick<Highlights, 'createFromSelection' | 'createFromArea' | 'deleteHighlight'> {
  /** undefined until the document is loaded: nothing can be quoted then. */
  docTitle: string | undefined;
  /** The side panel of this PDF: a note open there comes first. */
  panelId: string;
  /** Makes it the note of the paper, if that has none or has `insteadOf`. True when it did. */
  adopt: (noteId: string, insteadOf?: string) => boolean;
}

export const nameOf = (h: Highlight): 'quote' | 'figure' => (isFigure(h) ? 'figure' : 'quote');

/** Puts what the reader marked in the PDF into a note, or asks which note first. */
export function useQuoteToNote({ docTitle, createFromSelection, createFromArea, deleteHighlight, panelId, adopt }: QuoteToNoteOptions) {
  /** A quote that waits for the reader to pick its note. */
  const [pending, setPending] = useState<Quote | null>(null);
  const { currentSession } = useSessionsContext();
  const pane = useContext(PaneContext);
  const { success: showSuccess, error: showError } = useToast();
  const sessionId = currentSession?.id;

  // Writes the quote into a note that is not open, then shows it beside the PDF
  const addQuote = useCallback(
    async (quote: Quote, target: { id: string } | { newTitle: string }): Promise<boolean> => {
      const { markdown, highlight } = quote;
      const highlightId = highlight.id;
      try {
        let noteId: string;
        let title: string;
        const open = 'id' in target ? findTarget(target.id, panelId) : undefined;
        if (open) {
          open.insert(markdown);
          noteId = open.id;
          title = open.title();
        } else if ('id' in target) {
          const note = await noteService.getById(target.id);
          if (!note) throw new Error('note not found');
          ({ id: noteId, title } = note);
          await saveNoteText(noteId, title, appendToNote(note.content, `${markdown}\n`));
        } else {
          const note = await noteService.create(sessionId ?? null, null, null, target.newTitle, `${markdown}\n`);
          ({ id: noteId, title } = note);
          await syncNoteLinks(noteId, `${markdown}\n`);
          window.dispatchEvent(new CustomEvent('note-created', { detail: { noteId } }));
        }
        // the text is in the note by now, so a failed link must not report the save as failed
        await highlightService
          .linkToNote(highlightId, noteId)
          .catch(() => showError(`Added to ${title}, but the highlight is not linked to it`));
        window.dispatchEvent(new CustomEvent('links-updated', { detail: { noteId } }));
        const { from } = quote;
        const isPaperNote = adopt(noteId, from?.isPaperNote ? from.noteId : undefined);

        // The note may have been opened or closed since, so look it up again
        const takeBack = async (): Promise<void> => {
          const now = findTarget(noteId, panelId);
          if (now) {
            if (!now.remove(markdown)) throw new Error('quote was edited');
            return;
          }
          const note = await noteService.getById(noteId);
          const rest = note && removeBlock(note.content, markdown);
          if (!note || rest === null) throw new Error('quote was edited');
          await saveNoteText(noteId, note.title, rest);
        };
        const failed = (): void => showError(`Could not undo: the ${nameOf(highlight)} in ${title} was changed`);
        showSuccess(open ? `Added to ${title}` : 'Added to', 8000, [
          // a closed note: its name is the way to open it
          ...(open
            ? []
            : [{ label: title, inline: true, onClick: () => openNoteBeside(noteId, title, pane) }]),
          { label: 'Undo', onClick: () => void takeBack().then(() => deleteHighlight(highlight, { undoable: false }))
            .then(() => window.dispatchEvent(new CustomEvent('links-updated', { detail: { noteId } }))).catch(failed) },
          // the toast grows into the picker, so it opens where Change was clicked
          { label: 'Change', onClick: (box: DOMRect) => setPending({ ...quote, from: { noteId, title, box, takeBack, isPaperNote } }) },
        ]);
        return true;
      } catch (err) {
        console.error('Failed to add quote to note:', err);
        void navigator.clipboard.writeText(markdown).catch(() => {});
        showError(`Could not save to the note, ${nameOf(highlight)} copied instead`);
        return false;
      }
    },
    [sessionId, showSuccess, showError, deleteHighlight, pane, panelId, adopt]
  );

  const send = (target: { id: string } | { newTitle: string }): void => {
    if (!pending) return;
    const { from } = pending;
    setPending(null);
    // added to the new note first, so a failure leaves the quote where it was
    void addQuote(pending, target).then(async (added) => {
      if (!added || !from) return;
      try {
        await from.takeBack();
        window.dispatchEvent(new CustomEvent('links-updated', { detail: { noteId: from.noteId } }));
      } catch {
        showError(`Added, but it is still in ${from.title} too`);
      }
    });
  };

  const addOrAsk = (quote: Quote, note: { id: string } | undefined): void => {
    if (note) void addQuote(quote, { id: note.id });
    else setPending(quote);
  };

  const addText = async (text: string, choose: boolean): Promise<void> => {
    if (!text || !docTitle) return;

    // Read before creating the highlight, which clears the selection
    const rect = window.getSelection()?.getRangeAt(0).getBoundingClientRect();
    const anchor = { x: rect?.left ?? window.innerWidth / 2, y: rect?.bottom ?? 120 };
    const note = choose ? undefined : currentTarget(panelId);

    const created = await createFromSelection();
    if (created) addOrAsk({ markdown: formatQuoteBlock(text, docTitle, created.page_number, created.id), highlight: created, anchor }, note);
  };

  const addFigure = async (area: Rect, anchor: Quote['anchor'], choose: boolean): Promise<void> => {
    if (!docTitle) return;
    const note = choose ? undefined : currentTarget(panelId);

    const created = await createFromArea(area);
    if (created) addOrAsk({ markdown: formatFigureBlock(docTitle, created.page_number, created.id), highlight: created, anchor }, note);
  };

  return { pending, setPending, send, addText, addFigure, sessionId };
}

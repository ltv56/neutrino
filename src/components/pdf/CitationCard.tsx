import React, { useEffect, useState } from 'react';
import { highlightAccent } from '@/lib/highlightAccent';
import type { PageCitation } from '@/lib/citations/citedAt';
import type { PaperFacts } from '@/lib/citations/library';
import { joinBroken, progressLabel, recall } from '@/lib/citations/recall';
import { log } from '@/lib/logger';
import { documentService, highlightService, noteLinkService } from '@/services';
import type { Highlight } from '@/types';
import { FOCUS_RING_CLASS } from '@/constants/sidebar';

interface CitationCardProps {
  cited: PageCitation[];
  /** Something in the card opened a paper or a note. */
  onDone: () => void;
  /** The content came in: the card has its final size. */
  onReady: () => void;
  /** Goes to the list of references. Without it a click on the citation does that. */
  onShowReference?: () => void;
  /** In the dock: the buttons go beside the title, as below the highlights they would be out of view. */
  isWide?: boolean;
}

interface PaperNotes {
  /** The name in the library, which is what a tab shows. */
  name: string;
  readTo: number;
  highlights: Highlight[];
  notes: { id: string; title: string }[];
}

async function loadPaper(id: string): Promise<PaperNotes> {
  const [document, highlights, links] = await Promise.all([
    documentService.getById(id),
    highlightService.getByDocument(id),
    noteLinkService.getDocumentBacklinks(id),
  ]);
  const notes = new Map(links.incoming.map(({ link, source_title }) => [link.source_note_id, source_title]));
  return {
    name: document.title,
    readTo: document.reading_progress,
    highlights,
    notes: [...notes].map(([noteId, title]) => ({ id: noteId, title })),
  };
}

const openPaper = (paper: PaperFacts, name: string, at?: Highlight): void => {
  window.dispatchEvent(
    new CustomEvent('open-document-split-view', {
      detail: { documentId: paper.id, title: name, page: at?.page_number, highlightId: at?.id ?? null },
    })
  );
};

const openNote = ({ id, title }: { id: string; title: string }): void => {
  window.dispatchEvent(new CustomEvent('open-note-split-view', { detail: { noteId: id, title } }));
};

const HIGHLIGHT_EVENTS = ['highlight-created', 'highlights-changed'];
const ROW = `-mx-1.5 block w-[calc(100%+12px)] rounded px-1.5 py-1 text-left hover:bg-[var(--bg-popup-hover)] ${FOCUS_RING_CLASS}`;
const BUTTON = `h-[26px] rounded-md px-2.5 hover:bg-[var(--bg-popup-hover)] ${FOCUS_RING_CLASS}`;
const BUTTON_STYLE = { border: '1px solid var(--pane-focus)', background: 'var(--bg-secondary)' };
const count = (n: number, what: string): string => `${n} ${what}${n === 1 ? '' : 's'}`;

const ReferenceButton: React.FC<{ onClick: () => void }> = ({ onClick }) => (
  <button
    type="button"
    data-tooltip="Go to it in the list of references"
    className={BUTTON}
    style={{ color: 'var(--fg-secondary)' }}
    onClick={onClick}
  >
    Reference
  </button>
);

const HighlightRow: React.FC<{ highlight: Highlight; onOpen: () => void }> = ({ highlight, onOpen }) => (
  <button type="button" className={`${ROW} flex! gap-2`} onClick={onOpen}>
    <span className="w-[3px] shrink-0 self-stretch rounded-full" style={{ background: highlightAccent(highlight) }} />
    <span className="min-w-0 flex-1">
      <span className="line-clamp-2">{joinBroken(highlight.content?.trim() || 'Figure')}</span>
      {highlight.note?.trim() && (
        <span className="line-clamp-2" style={{ color: 'var(--fg-secondary)' }}>
          {highlight.note}
        </span>
      )}
    </span>
    <span className="shrink-0" style={{ color: 'var(--fg-tertiary)' }}>
      p.&nbsp;{highlight.page_number}
    </span>
  </button>
);

interface LibraryPaperProps extends Omit<CitationCardProps, 'cited'> {
  paper: PaperFacts;
}

const LibraryPaper: React.FC<LibraryPaperProps> = ({ paper, onDone, onReady, onShowReference, isWide }) => {
  const [known, setKnown] = useState<PaperNotes | null>(null);

  useEffect(() => {
    let isStale = false;
    const load = (): void => {
      loadPaper(paper.id).then(
        (loaded) => {
          if (!isStale) setKnown(loaded);
        },
        (error) => log.warn('[citations] Failed to load a cited paper:', paper.id, error)
      );
    };
    load();
    // a card beside the page stays while the paper is read in the other pane
    for (const name of HIGHLIGHT_EVENTS) window.addEventListener(name, load);
    return () => {
      isStale = true;
      for (const name of HIGHLIGHT_EVENTS) window.removeEventListener(name, load);
    };
  }, [paper.id]);

  useEffect(() => {
    if (known) onReady();
  }, [known, onReady]);

  if (!known) return null;
  const { shown, more } = recall(known.highlights);
  const total = shown.length + more;
  const [note, ...otherNotes] = known.notes;
  const act = (run: () => void) => (): void => {
    run();
    onDone();
  };
  const buttons = (
    <>
      <button type="button" className={BUTTON} style={BUTTON_STYLE} onClick={act(() => openPaper(paper, known.name))}>
        Open beside
      </button>
      {onShowReference && <ReferenceButton onClick={onShowReference} />}
    </>
  );
  return (
    <div className="grid gap-2">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className={`${isWide ? 'line-clamp-1' : 'line-clamp-3'} text-[13px] font-semibold leading-snug`}>
            {paper.paper_title || known.name}
          </div>
          <div className="mt-0.5" style={{ color: 'var(--fg-secondary)' }}>
            {progressLabel(known.readTo, paper.page_count)}
            {total > 0 && ` · ${count(total, 'highlight')}`}
          </div>
        </div>
        {isWide && <div className="flex shrink-0 gap-1">{buttons}</div>}
      </div>
      {shown.length > 0 && (
        <div>
          {shown.map((highlight) => (
            <HighlightRow key={highlight.id} highlight={highlight} onOpen={act(() => openPaper(paper, known.name, highlight))} />
          ))}
        </div>
      )}
      {note && (
        <button type="button" className={`${ROW} -my-1 truncate`} onClick={act(() => openNote(note))}>
          <span style={{ color: 'var(--fg-secondary)' }}>Your note: </span>
          {note.title}
          {otherNotes.length > 0 && <span style={{ color: 'var(--fg-tertiary)' }}> +{otherNotes.length}</span>}
        </button>
      )}
      {!isWide && (
        <div className="flex items-center gap-1.5">
          {buttons}
          {more > 0 && (
            <span className="ml-auto whitespace-nowrap" style={{ color: 'var(--fg-tertiary)' }}>
              {more} more
            </span>
          )}
        </div>
      )}
    </div>
  );
};

const withoutLabel = (text: string): string => text.replace(/^\s*(?:\[[^\]]{1,12}\]|\d{1,3}\.)\s*/, '');

/** What a citation stands for: a paper in the library with what the reader marked in it, or the text of the reference. */
const CitationCard: React.FC<CitationCardProps> = ({ cited, isWide, onDone, onReady, onShowReference }) => {
  const [first] = cited;
  const isPaper = cited.length === 1 && first.paper !== null;
  useEffect(() => {
    if (!isPaper) onReady();
  }, [isPaper, onReady]);

  if (isPaper && first.paper) {
    return (
      <LibraryPaper
        key={first.paper.id}
        paper={first.paper}
        isWide={isWide}
        onDone={onDone}
        onReady={onReady}
        onShowReference={onShowReference}
      />
    );
  }
  if (cited.length === 1) {
    return (
      <div className="grid gap-1.5">
        {/* a long list of authors must not push the title out where there is room for it */}
        <div className={onShowReference ? 'line-clamp-12' : 'line-clamp-5'}>{withoutLabel(first.reference.text)}</div>
        <div className="flex items-center justify-between" style={{ color: 'var(--fg-tertiary)' }}>
          Not in your library
          {onShowReference && <ReferenceButton onClick={onShowReference} />}
        </div>
      </div>
    );
  }

  const inLibrary = cited.filter(({ paper }) => paper !== null).length;
  const open = async (paper: PaperFacts): Promise<void> => {
    onDone();
    try {
      openPaper(paper, (await documentService.getById(paper.id)).title);
    } catch (error) {
      log.warn('[citations] Failed to open a cited paper:', paper.id, error);
    }
  };
  return (
    <div className="grid gap-1.5">
      <div className="flex items-center justify-between" style={{ color: 'var(--fg-secondary)' }}>
        <span>
          {count(cited.length, 'paper')} · {inLibrary > 0 ? `${inLibrary} in your library` : 'none in your library'}
        </span>
        {onShowReference && <ReferenceButton onClick={onShowReference} />}
      </div>
      <div className="-mx-1.5 max-h-[240px] overflow-y-auto">
        {cited.map(({ reference, paper }) =>
          paper ? (
            <button key={reference.text} type="button" className={`${ROW} mx-0 w-full font-medium`} onClick={() => void open(paper)}>
              <span className="line-clamp-2">{paper.paper_title || withoutLabel(reference.text)}</span>
            </button>
          ) : (
            <div key={reference.text} className="px-1.5 py-1" style={{ color: 'var(--fg-secondary)' }}>
              <span className="line-clamp-2">{withoutLabel(reference.text)}</span>
            </div>
          )
        )}
      </div>
    </div>
  );
};

export default CitationCard;

import { WidgetType, type EditorView } from '@codemirror/view';
import { warmDocument } from '@/components/pdf/pagePreview';
import { highlightService } from '@/services';
import { isPageVisible, subscribePage } from '@/lib/visiblePages';
import { anchorRects, type Rect } from '@/lib/highlightGeometry';
import type { Highlight } from '@/types';
import type { QuoteEmbed } from '../../../../lib/wikilink';
import { openDocumentByTitle } from '../openDocumentByTitle';
import { figureImage } from './figureImage';
import { hidePreview, renderPreview, showPreview, whenSeen } from './quotePreview';

const HOVER_DELAY_MS = 400;
// Stored positions carry no page size; A4/Letter height is close enough for a 24px map
const ASSUMED_PAGE_HEIGHT = 820;

// A small formula blown up to the width of the note would shout over the text
const MAX_FIGURE_ZOOM = 1.6;
const MAX_FIGURE_HEIGHT = 420;

// Known boxes, so a figure that scrolls back in takes its full height at once
const areas = new Map<string, Rect>();

const cleanups = new WeakMap<HTMLElement, () => void>();

export class QuoteEmbedWidget extends WidgetType {
  private readonly embed: QuoteEmbed;
  private readonly noteText: string | undefined;

  constructor(embed: QuoteEmbed, noteText?: string) {
    super();
    this.embed = embed;
    this.noteText = noteText;
  }

  eq(other: QuoteEmbedWidget): boolean {
    const a = this.embed;
    const b = other.embed;
    return this.noteText === other.noteText && a.highlightId === b.highlightId && a.title === b.title && a.page === b.page;
  }

  toDOM(view: EditorView): HTMLElement {
    const { title, page, highlightId } = this.embed;
    const card = document.createElement('span');
    card.className = 'cm-quote-embed';
    card.setAttribute('role', 'button');
    card.dataset.tooltip = 'Open in split view';

    const text = card.appendChild(document.createElement('span'));
    text.className = 'cm-quote-embed-body';
    const quote = text.appendChild(document.createElement('span'));
    quote.className = 'cm-quote-embed-text';
    const source = text.appendChild(document.createElement('span'));
    source.className = 'cm-quote-embed-source';
    source.textContent = `p.${page} · ${title}`;
    // Filled before the lookup so the card keeps its height when the highlight arrives
    if (this.noteText) quote.textContent = `“${this.noteText}”`;

    let picture: HTMLElement | undefined;
    const addPicture = (area: Rect): HTMLElement => {
      card.classList.add('is-figure');
      quote.remove();
      const frame = document.createElement('span');
      frame.className = 'cm-figure';
      const image = frame.appendChild(document.createElement('img'));
      image.alt = `Figure from page ${page} of ${title}`;
      image.draggable = false;
      image.style.aspectRatio = `${area.width} / ${area.height}`;
      image.style.width = `${Math.min(area.width * MAX_FIGURE_ZOOM, (MAX_FIGURE_HEIGHT * area.width) / area.height)}px`;
      text.prepend(frame);
      return frame;
    };
    const knownArea = this.noteText ? undefined : areas.get(highlightId);
    if (knownArea) picture = addPicture(knownArea);

    let disposed = false;
    let sourceDocument: string | undefined;
    let unsubscribe: (() => void) | undefined;
    let hoverTimer: number | undefined;
    cleanups.set(card, () => {
      disposed = true;
      unsubscribe?.();
      window.clearTimeout(hoverTimer);
      hidePreview(true);
    });

    void highlightService
      .getById(highlightId)
      .catch(() => null)
      .then((highlight) => {
        if (disposed) return;
        sourceDocument = highlight?.document_id;
        const area = highlight?.position_data?.area;
        if (highlight && area) {
          areas.set(highlightId, area);
          picture ??= addPicture(area);
          view.requestMeasure();
          unsubscribe = showFigure(highlight, area, picture);
          return;
        }
        if (picture) {
          picture.remove();
          text.prepend(quote);
          card.classList.remove('is-figure');
          view.requestMeasure();
        }
        const content = highlight?.content?.replace(/\s+/g, ' ').trim();
        const shown = this.noteText ?? content;
        card.classList.toggle('is-orphaned', !shown);
        // textContent only: the quote comes from an untrusted PDF
        quote.textContent = shown ? `“${shown}”` : 'No longer marked in the PDF';
        if (highlight) unsubscribe = addLocator(highlight);
        else if (this.noteText) source.textContent = `p.${page} · ${title} · highlight removed`;
      });

    const showFigure = (highlight: Highlight, area: Rect, frame: HTMLElement): (() => void) => {
      const image = frame.querySelector('img')!;
      return whenSeen(card, () => {
        figureImage({ highlightId, documentId: highlight.document_id, page: highlight.page_number, area })
          .then((url) => {
            if (!disposed) image.src = url;
          })
          .catch((err) => {
            console.error('[figure]', err);
            if (disposed) return;
            frame.remove();
            source.textContent = `p.${page} · ${title} · could not read the PDF`;
            view.requestMeasure();
          });
      });
    };

    const addLocator = (highlight: Highlight): (() => void) => {
      const { document_id: documentId, page_number: pageNumber, position_data: position } = highlight;
      const locator = card.appendChild(document.createElement('span'));
      locator.className = 'cm-quote-locator';
      locator.tabIndex = 0;
      locator.dataset.tooltip = '';
      locator.setAttribute('aria-label', `Preview page ${pageNumber}`);
      const mark = locator.appendChild(document.createElement('i'));
      const y = anchorRects(position)[0]?.y ?? 0;
      mark.style.top = `${Math.min(85, Math.max(8, (y / ASSUMED_PAGE_HEIGHT) * 100))}%`;

      const target = { highlightId, documentId, page: pageNumber, title, position };
      const peek = (): void => {
        if (isPageVisible(documentId, pageNumber)) {
          window.dispatchEvent(
            new CustomEvent('pdf:jump-to-page', { detail: { documentId, page: pageNumber, highlightId } })
          );
          return;
        }
        showPreview(target, card);
      };
      locator.addEventListener('mouseenter', () => {
        window.clearTimeout(hoverTimer);
        // Render during the hover delay so the preview is usually ready when it opens
        if (!isPageVisible(documentId, pageNumber)) void renderPreview(target).catch(() => {});
        hoverTimer = window.setTimeout(peek, HOVER_DELAY_MS);
      });
      locator.addEventListener('mouseleave', () => {
        window.clearTimeout(hoverTimer);
        hidePreview();
      });
      locator.addEventListener('keydown', (event) => {
        if (event.key === ' ') peek();
        else if (event.key === 'Escape') hidePreview(true);
        else return;
        event.preventDefault();
        event.stopPropagation();
      });
      locator.addEventListener('blur', () => hidePreview());

      const setShown = (shown: boolean): void => {
        locator.classList.toggle('is-shown', shown);
        if (shown) hidePreview(true);
      };
      setShown(isPageVisible(documentId, pageNumber));
      const unsubscribeShown = subscribePage(documentId, pageNumber, setShown);
      const stopWarming = whenSeen(card, () => warmDocument(documentId));
      return () => {
        unsubscribeShown();
        stopWarming();
      };
    };

    card.addEventListener('mousedown', (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      event.stopPropagation();
      window.clearTimeout(hoverTimer);
      hidePreview(true);
      void openDocumentByTitle(title, page, highlightId, sourceDocument);
    });
    return card;
  }

  destroy(dom: HTMLElement): void {
    cleanups.get(dom)?.();
  }
}

import { WidgetType } from '@codemirror/view';
import { highlightService } from '@/services';
import { isPageVisible, subscribePage } from '@/lib/visiblePages';
import { anchorRects } from '@/lib/highlightGeometry';
import type { Highlight } from '@/types';
import type { QuoteEmbed } from '../../../../lib/wikilink';
import { openDocumentByTitle } from '../openDocumentByTitle';
import { hidePreview, renderPreview, showPreview, warmWhenSeen } from './quotePreview';

const HOVER_DELAY_MS = 400;
// Stored positions carry no page size; A4/Letter height is close enough for a 24px map
const ASSUMED_PAGE_HEIGHT = 820;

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

  toDOM(): HTMLElement {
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
        const content = highlight?.content?.replace(/\s+/g, ' ').trim();
        const shown = this.noteText ?? content;
        card.classList.toggle('is-orphaned', !shown);
        // textContent only: the quote comes from an untrusted PDF
        quote.textContent = shown ? `“${shown}”` : 'Highlight not found';
        if (highlight) unsubscribe = addLocator(highlight);
        else if (this.noteText) source.textContent = `p.${page} · ${title} · highlight removed`;
      });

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
      const stopWarming = warmWhenSeen(card, documentId);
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

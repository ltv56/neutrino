import type { PaperFacts } from '@/lib/citations/library';
import type { Highlight } from '@/types';

/** Opens a paper in the other pane. `name`: the one in the library, as its tab shows it. */
export function openPaper(paper: Pick<PaperFacts, 'id'>, name: string, at?: Highlight): void {
  window.dispatchEvent(
    new CustomEvent('open-document-split-view', {
      detail: { documentId: paper.id, title: name, page: at?.page_number, highlightId: at?.id ?? null },
    })
  );
}

import type { PaperCitations } from '@/lib/citations';
import { toTextItems } from '@/lib/citations/fromPdf';
import type { CitationPage, PageLink } from '@/lib/citations/types';
import { readLinks, resolveDestination, type LinkedPdf, type LinkTarget } from '@/lib/pdfLinks';

export interface CitingPdf extends LinkedPdf {
  getPage: (page: number) => Promise<{
    getTextContent: () => Promise<{ items: readonly object[] }>;
    getAnnotations: () => Promise<unknown[]>;
  }>;
}

// A longer one is a book: seconds of work, and its lists of references come after each chapter
const MAX_PAGES = 200;
const MAX_KEPT = 10;
const TIMEOUT_MS = 30_000;

const NONE: PaperCitations = { references: [], citations: [] };
const kept = new Map<string, Promise<PaperCitations>>();

type Target = PageLink['spot'] | null;

async function targetOf(pdf: CitingPdf, dest: string | unknown[]): Promise<Target> {
  const explicit = typeof dest === 'string' ? await pdf.getDestination(dest).catch(() => null) : dest;
  if (!explicit) return null;
  const spot = await resolveDestination(pdf, explicit);
  if (!spot) return null;
  // FitR from the left edge shows a whole page: its top is not the place of the reference
  const isWholePage = (explicit[1] as { name?: unknown } | undefined)?.name === 'FitR' && (spot.left ?? 0) < 2;
  return isWholePage ? { page: spot.page, x: null, y: null } : { page: spot.page, x: spot.left, y: spot.top };
}

export async function readPages(pdf: CitingPdf): Promise<CitationPage[]> {
  const named = new Map<string, Promise<Target>>();
  const locate = (dest: string | unknown[]): Promise<Target> => {
    if (typeof dest !== 'string') return targetOf(pdf, dest);
    const target = named.get(dest) ?? targetOf(pdf, dest);
    named.set(dest, target);
    return target;
  };
  const isInside = (link: LinkTarget): link is { dest: string | unknown[] } => 'dest' in link;

  const pages: CitationPage[] = [];
  // one at a time, so a page the reader turns to is drawn in between
  for (let n = 1; n <= pdf.numPages; n++) {
    const page = await pdf.getPage(n);
    const [{ items }, annotations] = await Promise.all([page.getTextContent(), page.getAnnotations()]);
    const links = await Promise.all(
      readLinks(annotations).map(async (link): Promise<PageLink | null> => {
        const spot = isInside(link) ? await locate(link.dest) : null;
        return spot && isInside(link) ? { rect: link.rect, name: typeof link.dest === 'string' ? link.dest : null, spot } : null;
      })
    );
    pages.push({ items: toTextItems(items), links: links.filter((link) => link !== null) });
  }
  return pages;
}

// Off the main thread: a paper with hundreds of references takes up to two seconds
function analyse(pages: CitationPage[]): Promise<PaperCitations> {
  const worker = new Worker(new URL('./citations.worker.ts', import.meta.url), { type: 'module' });
  return new Promise<PaperCitations>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error('Reading the citations took too long')), TIMEOUT_MS);
    worker.onmessage = ({ data }: MessageEvent<PaperCitations>) => {
      window.clearTimeout(timer);
      resolve(data);
    };
    worker.onerror = (event) => {
      window.clearTimeout(timer);
      reject(new Error(event.message || 'The citation worker failed'));
    };
    worker.postMessage(pages);
  }).finally(() => worker.terminate());
}

const whenIdle = (): Promise<void> => new Promise((resolve) => window.requestIdleCallback(() => resolve(), { timeout: 2000 }));

/** The references of an open paper and where it cites them. Read once, in the background. */
export function loadCitations(documentId: string, pdf: CitingPdf): Promise<PaperCitations> {
  if (pdf.numPages > MAX_PAGES) return Promise.resolve(NONE);
  const known = kept.get(documentId);
  if (known) return known;
  const read = whenIdle()
    .then(() => readPages(pdf))
    .then(analyse);
  read.catch(() => kept.delete(documentId));
  kept.set(documentId, read);
  for (const id of kept.keys()) {
    if (kept.size <= MAX_KEPT) break;
    kept.delete(id);
  }
  return read;
}

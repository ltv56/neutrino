/** Left, bottom, right, top, in PDF units: y grows upwards. */
type PdfRect = readonly [number, number, number, number];

export type LinkTarget = { url: string } | { dest: string | unknown[] };
export type PdfLink = { rect: PdfRect } & LinkTarget;

export interface Spot {
  page: number;
  left: number | null;
  top: number | null;
}

/** Where to scroll to, in page units from the top left, and what to flash there. */
export interface PageSpot {
  page: number;
  x: number;
  y: number;
  mark: { left: number; width: number } | null;
}

interface PageSize {
  width: number;
  height: number;
  viewBox: number[];
  convertToViewportPoint: (x: number, y: number) => number[];
}

/** The part of a pdf.js document that a link needs. */
export interface LinkedPdf {
  numPages: number;
  getDestination: (id: string) => Promise<unknown[] | null>;
  getPageIndex: (ref: { num: number; gen: number }) => Promise<number>;
}

// The PDF is untrusted: an address may only open a browser or a mail app
const SCHEMES = new Set(['http:', 'https:', 'mailto:']);

const isOpenable = (url: unknown): url is string =>
  typeof url === 'string' && URL.canParse(url) && SCHEMES.has(new URL(url).protocol);

const isRect = (rect: unknown): rect is PdfRect => Array.isArray(rect) && rect.length === 4 && rect.every(Number.isFinite);

/** Links to a place in the document or on the web. Attachments, scripts and links to other files are left out. */
export function readLinks(annotations: unknown[]): PdfLink[] {
  return annotations.flatMap((annotation): PdfLink[] => {
    const { subtype, rect, url, dest } = (annotation ?? {}) as Record<string, unknown>;
    if (subtype !== 'Link' || !isRect(rect)) return [];
    if (isOpenable(url)) return [{ rect, url }];
    return (typeof dest === 'string' && dest !== '') || Array.isArray(dest) ? [{ rect, dest }] : [];
  });
}

const area = ([left, bottom, right, top]: PdfRect): number => (right - left) * (top - bottom);

/** The link under a point given in PDF units; the smallest when several overlap. */
export function linkAt<T extends { rect: PdfRect }>(links: T[], x: number, y: number): T | undefined {
  return links
    .filter(({ rect: [left, bottom, right, top] }) => x >= left && x <= right && y >= bottom && y <= top)
    .sort((a, b) => area(a.rect) - area(b.rect))[0];
}

const isRef = (value: unknown): value is { num: number; gen: number } =>
  typeof value === 'object' && value !== null && 'num' in value && 'gen' in value;

const place = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null);

/** Where a link inside the document leads, or null when it is broken. */
export async function resolveDestination(pdf: LinkedPdf, dest: string | unknown[]): Promise<Spot | null> {
  try {
    const explicit = typeof dest === 'string' ? await pdf.getDestination(dest) : dest;
    if (!Array.isArray(explicit)) return null;
    const [target, fit, ...args] = explicit as unknown[];
    const index = isRef(target) ? await pdf.getPageIndex(target) : target;
    if (typeof index !== 'number' || !Number.isInteger(index) || index < 0 || index >= pdf.numPages) return null;

    const at = (left: unknown, top: unknown): Spot => ({ page: index + 1, left: place(left), top: place(top) });
    switch ((fit as { name?: unknown } | undefined)?.name) {
      case 'XYZ':
        return at(args[0], args[1]);
      case 'FitH':
      case 'FitBH':
        return at(null, args[0]);
      case 'FitV':
      case 'FitBV':
        return at(args[0], null);
      case 'FitR':
        return at(args[0], args[3]);
      default:
        return at(null, null);
    }
  } catch {
    return null;
  }
}

// About one column of a paper: the destination says where its text starts, not where it ends
const MARK_WIDTH = 220;

const clamp = (value: number, max: number): number => Math.min(Math.max(value, 0), max);

/** Puts a destination on the page as it is drawn; one outside the page moves to its edge. */
export function placeOnPage(viewport: PageSize, { page, left, top }: Spot): PageSpot {
  const [pageLeft, , , pageTop] = viewport.viewBox;
  const point = viewport.convertToViewportPoint(left ?? pageLeft, top ?? pageTop);
  const x = clamp(point[0], viewport.width);
  const y = clamp(point[1], viewport.height);
  const width = left === null ? viewport.width : Math.min(MARK_WIDTH, viewport.width - x);
  return { page, x, y, mark: top === null || width <= 0 ? null : { left: x, width } };
}

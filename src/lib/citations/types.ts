/** Left, bottom, right, top, in PDF units: y grows upwards. */
export type Box = readonly [number, number, number, number];

export interface TextItem {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  endsLine: boolean;
}

export interface PageLink {
  rect: Box;
  /** The name of the destination, such as `cite.vaswani2017`. */
  name: string | null;
  /** `y` is null when the link only names a page. */
  spot: { page: number; x: number | null; y: number | null };
}

/** What finding citations needs from one page. */
export interface CitationPage {
  items: TextItem[];
  links: PageLink[];
}

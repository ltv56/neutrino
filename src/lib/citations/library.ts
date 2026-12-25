import { withoutParticle } from './authors';
import type { ReferenceEntry } from './bibliography';
import type { TextLine } from './lines';
import { plain, squash } from './text';

/** What the app knows of a paper in the library. */
export interface PaperFacts {
  id: string;
  /** Null until the PDF was read for it. */
  paper_title: string | null;
  doi: string | null;
  arxiv_id: string | null;
  /** The text of page one. */
  page1: string;
  /** 0 until the text of the PDF was read. */
  page_count: number;
  /** Null until the references were read. */
  reference_count: number | null;
}

export interface LibraryPaper {
  id: string;
  titleKey: string;
  doi: string | null;
  arxivId: string | null;
  /** Physical Review papers are cited by volume and number, without a title. */
  place: RegExp | null;
  page1Key: string;
}

const MIN_TITLE = 15;
const MAX_TITLE = 300;
export const DOI = /\b10\.\d{4,9}\/[^\s"'<>{}|\\^`]+/gi;
export const ARXIV = /(?:arxiv[:.]\s*(?:abs\/)?|arxiv\.org\/(?:abs|pdf)\/|abs\/)(\d{4}\.\d{4,5})/gi;
const PHYS_REV = [/PhysRev(?:Lett|[A-EX])\.(\d+)\.(\d+)/i, /Phys\.?\s*Rev\.?\s*(?:Lett|[A-EX])\.?\s*(\d+)\s*,\s*(\d{4,6})/i];

const doisIn = (text: string): string[] =>
  (text.match(DOI) ?? []).map((doi) => doi.toLowerCase().replace(/[.,;:)\]]+$/, ''));

export function toLibraryPaper({ id, paper_title, doi, arxiv_id, page1 }: Omit<PaperFacts, 'page_count' | 'reference_count'>): LibraryPaper {
  const place = PHYS_REV.map((pattern) => pattern.exec(page1)).find((match) => match !== null);
  // An id found on page two only may be that of a paper it cites
  const shown = page1.toLowerCase();
  const own = (value: string | null): string | null => (value && shown.includes(value.toLowerCase()) ? value.toLowerCase() : null);
  return {
    id,
    titleKey: squash(paper_title ?? ''),
    // eLife prints the DOI of the abstract, one level below that of the paper
    doi: own(doi)?.replace(/(elife\.\d{5})\.\d+$/, '$1') ?? null,
    arxivId: own(arxiv_id),
    place: place ? new RegExp(`Phys.*\\b${place[1]}\\s*,\\s*${place[2]}\\b`) : null,
    page1Key: squash(page1),
  };
}

/** The text before and after a title in a reference, or null when it is not there. */
function around(text: string, titleKey: string): { before: string; after: string } | null {
  const letters = [...text];
  const places: number[] = [];
  let key = '';
  letters.forEach((letter, i) => {
    for (const c of squash(letter)) {
      key += c;
      places.push(i);
    }
  });
  const at = key.indexOf(titleKey);
  if (at < 0) return null;
  return {
    before: letters.slice(0, places[at]).join(''),
    after: letters.slice(places[at + titleKey.length - 1] + 1).join(''),
  };
}

const ABOUT_ANOTHER = /\b(?:data from|comments? on|reply to|response to|correction(?: to)?|erratum(?: to)?|review of)\W*$/i;

/** The title stands alone in the reference: not part of a longer one, not of a comment on the paper. */
function hasTitle(text: string, titleKey: string): boolean {
  const rest = around(text, titleKey);
  if (!rest || ABOUT_ANOTHER.test(rest.before)) return false;
  const startsHere = /(?:^|[.,:;)”"“'’\]?]|\d[a-z]?|et al)\s*$/.test(rest.before);
  return startsHere && /^\s*(?:$|[.,;?!”"’'[(]|In\b)/.test(rest.after);
}

/** The paper in the library that a reference stands for; null when there is none or it is not certain. */
export function findInLibrary({ text, authors }: Pick<ReferenceEntry, 'text' | 'authors'>, library: LibraryPaper[]): LibraryPaper | null {
  const written = plain(text);
  // a DOI may be broken at the end of a line
  const joined = written.replace(/(doi\.org\/|doi:?\s*|10\.\d{4,9}\/\S*)\s+(?=\S)/gi, '$1');
  const dois = [...doisIn(written), ...doisIn(joined)];
  const arxivIds = [...written.matchAll(ARXIV)].map((match) => match[1]);
  const byId = library.find(
    ({ doi, arxivId }) => (doi !== null && dois.includes(doi)) || (arxivId !== null && arxivIds.includes(arxivId))
  );
  const certain = byId ?? library.find(({ place }) => place?.test(written));
  if (certain) return certain;

  const key = squash(written);
  const author = authors[0] ?? '';
  const byTitle = library.filter(
    ({ titleKey, page1Key }) =>
      titleKey.length >= MIN_TITLE &&
      key.includes(titleKey) &&
      (author.length < 3 || page1Key.includes(author) || page1Key.includes(withoutParticle(author))) &&
      hasTitle(written, titleKey)
  );
  return byTitle.length === 1 ? byTitle[0] : null;
}

/** The title of a paper: the one in the file if page one shows it too, else the largest text there. */
export function paperTitle(page1: TextLine[], fileTitle: string | null): string {
  // not a table of contents, nor a page in one size
  const isTitle = (text: string): boolean =>
    text.split(' ').length >= 3 && squash(text).length >= MIN_TITLE && text.length <= MAX_TITLE && !/\.{4}/.test(text);
  const inFile = (fileTitle ?? '').replace(/\s+/g, ' ').trim();
  const shown = squash(page1.map((line) => line.text).join(' '));
  let title = isTitle(inFile) && shown.includes(squash(inFile)) ? inFile : '';
  if (!title) {
    const sizes = [...new Set(page1.map((line) => line.height))].sort((a, b) => b - a).slice(0, 6);
    const texts = sizes.map((size) =>
      page1
        .filter((line) => Math.abs(line.height - size) < 0.4)
        .map((line) => line.text.trim())
        .join(' ')
        .replace(/\s+/g, ' ')
    );
    title = texts.find(isTitle) ?? '';
  }
  // Nature prints the kind of article in front
  return title.replace(/^Comment:\s*/, '');
}

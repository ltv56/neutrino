import { surnames, withoutParticle } from './authors';
import { ARXIV, DOI } from './library';
import { withoutLabel } from './recall';
import { plain, squash, yearsIn } from './text';

const MIN_TITLE = 15;

interface Parts {
  authors: string;
  title: string;
  rest: string;
}

// "Ann Lee. Title", "Lee A, Ray B. Title", "Lee, A. & Ray, B. C. Title", "Lee A: Title"; not "Jane A. Smith, ..."
const TITLE_NEXT = String.raw`(?=["“]?[\p{Lu}\d][^\s,]*(?:,\d+)?\s+(?!(?:and|et|van|de|von)\b)(?:[^\s,.]+\s+){0,3}?\p{Ll}{2,}[\s.:?\-])`;
const AUTHORS_END = new RegExp(
  String.raw`\p{Ll}{2}\.\s+(?=["“\p{Lu}\d])|\p{L}\s\p{Lu}{1,3}\.\s+${TITLE_NEXT}|\p{L},\s(?:\p{Lu}\.[\s\-]*){1,3}${TITLE_NEXT}|et al\.,?\s+(?=\p{Lu})|\p{Ll}\s\p{Lu}{1,3}:\s`,
  'u'
);
const YEAR = /\(?(?<![\d.:/])(?:1[6-9]|20)\d{2}[a-z]?\)?[.,:]?\s+(?=["“[]?[\p{L}\d])/u;
const TITLE_END = /[.?!](?=\s+[\p{Lu}\d([]|\s*$)|\.\s+(?=In\b|arXiv)|,\s+(?=arXiv|\d{4}\b|In\s)/u;
const QUOTED = /[“"]([^”"]{15,300}?)[,.]?[”"]/;

function partsOf(body: string): Parts | null {
  const end = AUTHORS_END.exec(body);
  const afterAuthors = end ? end.index + end[0].length : -1;
  // a quote further on is part of the title
  const quoted = QUOTED.exec(body);
  if (quoted && (!end || quoted.index <= afterAuthors)) {
    return { authors: body.slice(0, quoted.index), title: quoted[1], rest: body.slice(quoted.index + quoted[0].length) };
  }
  const year = YEAR.exec(body);
  const afterYear = year ? year.index + year[0].length : -1;
  const isYearFirst = year !== null && squash(body.slice(afterYear)).length > 25 && (!end || year.index <= afterAuthors + 1);
  const from = isYearFirst ? afterYear : afterAuthors;
  if (from < 0) return null;
  const text = body.slice(from);
  const stop = TITLE_END.exec(text.slice(8));
  const at = stop ? stop.index + 8 : text.length;
  return { authors: body.slice(0, from), title: text.slice(0, at), rest: text.slice(at) };
}

/** Joined where a line of the PDF ended; left out when it may go on. */
function doisIn(text: string): string[] {
  const more = /(10\.\d{4,9}\/[^\s"'<>{}|\\^`]*[.\-_/(])\s+(?=[a-z\d])/g;
  const joined = text
    .replace(/\b10\.\s+(?=\d{4,9}\/)/g, '10.')
    .replace(/(10\.\d{4,9}\/)\s+(?=\S)/g, '$1')
    .replace(more, '$1')
    .replace(more, '$1');
  return (joined.match(DOI) ?? [])
    .map((doi) => doi.toLowerCase().replace(/[.,;:)\]]+$/, ''))
    .filter((doi) => /\/.*\d/.test(doi) && !doi.endsWith('-'));
}

/** Volume and first page: "86:638", "86(3), 638", "2: e124". */
function placeIn(text: string): string | null {
  const place = /\b(\d{1,4})\s*(?:\(\s*[\d\-–]+\s*\)\s*)?[,:;]\s*(?:pp?\.\s*)?([a-z]?\d{2,7})\b/i.exec(
    text.replace(DOI, '').replace(/arxiv\S*/gi, '')
  );
  return place ? `${place[1]}:${place[2].toLowerCase()}` : null;
}

/** What a reference can be known by in the list of another paper. Two that share a key are the same work. */
export function referenceKeys(reference: string): string[] {
  const text = plain(reference);
  const keys = new Set(doisIn(text).map((doi) => `doi:${doi}`));
  for (const [, id] of text.matchAll(ARXIV)) keys.add(`arxiv:${id}`);

  const parts = partsOf(withoutLabel(text).trim());
  const author = parts ? withoutParticle(surnames(parts.authors.trim())[0] ?? '') : '';
  if (!parts || author.length < 2) return [...keys];

  const title = squash(parts.title);
  if (title.length >= MIN_TITLE && parts.title.trim().split(/\s+/).length >= 3) keys.add(`title:${author}:${title}`);

  const year = (yearsIn(parts.authors)[0] ?? yearsIn(parts.rest)[0])?.slice(0, 4);
  const place = placeIn(parts.rest);
  if (year && place && !place.startsWith(`${year}:`)) keys.add(`place:${author}:${year}:${place}`);
  return [...keys];
}

/** A paper of the reader, by the name to show. */
export interface CitingPaper {
  id: string;
  title: string;
}

/** The papers that cite each of these references too. `found`: by the key they have in common. */
export function citingEach(references: string[][], found: (CitingPaper & { key: string })[]): CitingPaper[][] {
  const byKey = new Map<string, CitingPaper[]>();
  for (const { key, id, title } of found) byKey.set(key, [...(byKey.get(key) ?? []), { id, title }]);
  return references.map((keys) => {
    const papers = new Map(keys.flatMap((key) => byKey.get(key) ?? []).map((paper) => [paper.id, paper]));
    return [...papers.values()];
  });
}

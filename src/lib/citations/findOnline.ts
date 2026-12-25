import { ARXIV, DOI } from './library';
import { joinBroken, withoutLabel } from './recall';

const MAX_QUERY = 300;

/** Where to look for a paper that is not in the library: its own page when the reference names one, else a search. */
export function findOnline(text: string): string {
  const [arxiv] = text.matchAll(ARXIV);
  if (arxiv) return `https://arxiv.org/abs/${arxiv[1]}`;

  const doi = text.match(DOI)?.[0].replace(/[.,;:)\]]+$/, '');
  // one that ends in a hyphen goes on in the next line of the PDF
  if (doi && !doi.endsWith('-')) return `https://doi.org/${encodeURIComponent(doi).replace(/%2F/gi, '/')}`;

  const query = joinBroken(withoutLabel(text)).trim();
  // the title comes after the authors, who can be hundreds
  const end = query.length > MAX_QUERY ? query.slice(-MAX_QUERY).replace(/^\S*\s+/, '') : query;
  return `https://scholar.google.com/scholar?q=${encodeURIComponent(end)}`;
}

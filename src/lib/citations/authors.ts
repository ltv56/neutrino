import { squash } from './text';

const PARTICLE = 'van|von|der|den|del|de|di|la|le|da|dos|du|al|el';
const isParticle = (word: string): boolean => new RegExp(`^(?:${PARTICLE})$`, 'i').test(word);

/** "vanderberg" -> "berg": a citation may leave the particles out. */
export const withoutParticle = (name: string): string =>
  name.replace(new RegExp(`^(?:(?:${PARTICLE}|ten|ter)(?=.{3}))+`), '');

function surname(author: string): string {
  const words = author.replace(/[()´`¨]/g, '').trim().split(/\s+/).filter(Boolean);
  const names = words.filter((word) => /\p{Ll}/u.test(word) && /\p{L}{2}/u.test(word));
  const last = words.at(-1);
  if (names.length === 0 || last === undefined) return '';
  // "Van Essen DC": the initials come last
  if (/^[\p{Lu}\-.]{1,4}$/u.test(last)) return squash(names.join(''));
  const end = words.lastIndexOf(names[names.length - 1]);
  let start = end;
  while (start > 0 && isParticle(words[start - 1])) start--;
  return squash(words.slice(start, end + 1).join(''));
}

/** Surnames of the authors at the start of a reference, "Ann Lee" and "Lee A" alike. */
export function surnames(reference: string): string[] {
  const year = reference.search(/\(?(?:18|19|20)\d{2}/);
  const sentence = reference.search(/\p{Ll}{2}\.\s+(?=[\p{Lu}“"\d])/u);
  const ends = [year, sentence < 0 ? -1 : sentence + 2].filter((end) => end > 0);
  return reference
    .slice(0, Math.min(400, ...ends))
    .split(/,|;|&|\band\b|\bet al\b/)
    .map(surname)
    .filter((name) => name.length > 1);
}

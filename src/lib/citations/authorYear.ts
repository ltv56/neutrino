import { withoutParticle } from './authors';
import type { ReferenceEntry } from './bibliography';
import { plain, squash, yearsIn } from './text';

type Kind = 'group' | 'pair' | 'single';

const kindOf = (text: string): Kind => {
  if (/et\s*al/i.test(text)) return 'group';
  return /\band\b|&|[a-z]and[A-Z]/.test(text) ? 'pair' : 'single';
};

/** How well an entry fits "Lee et al., 2019"; null when it does not. `names` is squashed. */
function fit(entry: ReferenceEntry, names: string, year: string, kind: Kind): number | null {
  const [first, second] = entry.authors;
  if (!first) return null;
  const isSameYear = entry.years.includes(year);
  if (!isSameYear && !entry.years.some((other) => other.slice(0, 4) === year.slice(0, 4))) return null;

  const bareFirst = withoutParticle(first);
  const found = [names, withoutParticle(names)].find((name) => name.startsWith(first) || name.startsWith(bareFirst));
  let rest = '';
  if (found !== undefined) {
    rest = found.slice(found.startsWith(first) ? first.length : bareFirst.length);
    // "Li" must not answer for "Liu"
    if (!/^$|^etal|^and|^\d/.test(rest) && !entry.authors.slice(1).some((name) => rest.startsWith(name))) return null;
  } else if (names.length <= 9 || !/^\p{Lu}/u.test(entry.body) || !squash(entry.body.slice(0, 80)).startsWith(names)) {
    // an organisation is written out: "WU-Minn HCP Consortium"
    return null;
  }

  const count = entry.authors.length;
  const base = isSameYear ? 2 : 0;
  if (kind === 'pair') {
    if (!second || !rest.replace(/^and/, '').startsWith(second)) return base - 3;
    return base + (count === 2 ? 3 : 1);
  }
  if (kind === 'group') return base + (count > 2 ? 1 : count === 2 ? -1 : 0);
  if (count < 2 && rest && !/^\d/.test(rest)) return null;
  return base + (count === 1 ? 1 : 0);
}

/**
 * The entry that "Lee and Chen, 2019" means, or null when none or several fit.
 * `order` is its place in the list, when a link tells: it decides between several.
 */
export function byAuthorYear(entries: ReferenceEntry[], text: string, order?: number): ReferenceEntry | null {
  const written = plain(text).replace(/-\s+/g, '');
  const year = yearsIn(written).at(-1);
  if (year === undefined) return null;
  const names = squash(written.slice(0, written.lastIndexOf(year))).replace(/^(?:see|eg|cf|and|in|also|ie)+/, '');
  if (names.length < 2) return null;

  const kind = kindOf(written);
  const fits = entries.flatMap((entry, i) => {
    const score = fit(entry, names, year, kind);
    return score === null || score < 0 ? [] : [{ entry, score, place: i + 1 }];
  });
  const top = Math.max(...fits.map(({ score }) => score));
  const best = fits.filter(({ score }) => score === top);
  if (best.length > 1 && order === undefined) return null;
  best.sort((a, b) => Math.abs(a.place - (order ?? 0)) - Math.abs(b.place - (order ?? 0)));
  return best[0]?.entry ?? null;
}

import { byAuthorYear } from './authorYear';
import type { ReferenceEntry } from './bibliography';
import type { TextLine } from './lines';
import type { Box, CitationPage, PageLink } from './types';

export interface Citation {
  page: number;
  entry: ReferenceEntry;
  /** Where it stands: more than one when it breaks over lines. */
  boxes: Box[];
}

interface Mention {
  page: number;
  link: PageLink;
  boxes: Box[];
  text: string;
  /** What stands before it in its line. */
  before: string;
}

const isCitationName = (name: string | null): boolean => /cit|bib|ref|(?:^|-)c\d/i.test(name ?? '');

/** Places that links named as citations lead to. */
export function citationTargets(pages: CitationPage[]): PageLink['spot'][] {
  return pages.flatMap(({ links }) => links.filter(({ name }) => isCitationName(name)).map(({ spot }) => spot));
}

/** The text under a rectangle. The width of single letters is not known, so it is only about right. */
function textUnder(lines: TextLine[], [left, bottom, right, top]: Box): { text: string; line: TextLine; at: number } | null {
  let found: { text: string; line: TextLine; at: number } | null = null;
  for (const line of lines) {
    if (line.y + line.height * 0.8 < bottom || line.y > top) continue;
    let text = '';
    let at: number | null = null;
    for (const part of line.parts) {
      const middle = part.y + part.height * 0.35;
      if (middle < bottom - 1 || middle > top + 1) continue;
      const step = part.width / Math.max(part.text.length, 1);
      [...part.text].forEach((letter, i) => {
        const x = part.x + step * (i + 0.5);
        if (x <= left - 0.4 || x >= right + 0.4) return;
        at ??= part.at + i;
        text += letter;
      });
    }
    if (text.trim() && at !== null) found = { text: found ? `${found.text} ${text}` : text, line, at };
  }
  return found && { ...found, text: found.text.trim() };
}

/** One citation can be several links: its name and its year, or the two ends of a broken line. */
function isSameMention(last: Mention, page: number, link: PageLink): boolean {
  const [, bottom, right] = last.link.rect;
  const isSameTarget = link.name !== null ? last.link.name === link.name : last.link.spot.y === link.spot.y && last.link.spot.page === link.spot.page;
  if (last.page !== page || !isSameTarget || Math.abs(bottom - link.rect[1]) >= 30) return false;
  const isApart = Math.abs(bottom - link.rect[1]) < 3 && link.rect[0] - right > 25;
  return !isApart;
}

function linkMentions(pages: CitationPage[], lines: TextLine[], entries: ReferenceEntry[]): Mention[] {
  const inList = new Set(entries.flatMap((entry) => entry.lines));
  const mentions: Mention[] = [];
  pages.forEach(({ links }, i) => {
    const page = i + 1;
    const onPage = lines.filter((line) => line.page === page);
    for (const link of links) {
      const under = textUnder(onPage, link.rect);
      if (!under || inList.has(under.line)) continue;
      const last = mentions.at(-1);
      if (last && isSameMention(last, page, link)) {
        last.text += ` ${under.text}`;
        last.link = link;
        last.boxes.push(link.rect);
      } else {
        const before = under.line.text.slice(Math.max(0, under.at - 60), under.at);
        mentions.push({ page, link, boxes: [link.rect], text: under.text, before });
      }
    }
  });
  return mentions;
}

function entryAt(entries: ReferenceEntry[], { page, x, y }: { page: number; x: number | null; y: number }): ReferenceEntry | null {
  const near = entries
    .filter((entry) => entry.page === page && (x === null || Math.abs(entry.x - x) < 45))
    .map((entry) => ({ entry, distance: Math.abs(y - entry.height - entry.y) }))
    .sort((a, b) => a.distance - b.distance)[0];
  return near && near.distance < 22 ? near.entry : null;
}

function entryOf({ link: { name, spot }, text, before }: Mention, entries: ReferenceEntry[]): ReferenceEntry | null {
  if (!entries.some((entry) => entry.lines.some((line) => line.page === spot.page))) return null;
  if (spot.y !== null) return entryAt(entries, { ...spot, y: spot.y });

  // the link only names the page: read the number or the names it stands on
  const order = /(?:ref|bib|cr|^c|^b)\D{0,3}0*(\d{1,3})$/i.exec(name ?? '')?.[1];
  if (entries[0].label !== null) {
    const labelled = (label: string | undefined): ReferenceEntry | undefined =>
      entries.find((entry) => entry.label === label && Math.abs(entry.page - spot.page) <= 1);
    return labelled(order) ?? labelled(/^\W*(\d{1,3})\W*$/.exec(text)?.[1]) ?? null;
  }
  const place = order === undefined ? undefined : Number(order);
  return byAuthorYear(entries, text, place) ?? byAuthorYear(entries, `${before.replace(/^.*[;(]/, '')} ${text}`, place);
}

/** Citations that the PDF itself links to its list of references. */
export function linkCitations(pages: CitationPage[], lines: TextLine[], entries: ReferenceEntry[]): Citation[] {
  return linkMentions(pages, lines, entries).flatMap((mention): Citation[] => {
    const entry = entryOf(mention, entries);
    return entry ? [{ page: mention.page, entry, boxes: mention.boxes }] : [];
  });
}

import { stripMarkdown } from './stripMarkdown';

export interface MatchSegment {
  text: string;
  match: boolean;
}

export interface RecentDocumentInput {
  id: string;
  title: string;
  reading_progress?: number | null;
  updated_at: string;
}

export interface RecentNoteInput {
  id: string;
  title: string;
  content: string;
  updated_at: string;
}

export interface RecentPaletteItem {
  kind: 'document' | 'note';
  id: string;
  title: string;
  subtitle: string;
  updatedAt: string;
}

export function splitMatchSegments(text: string, query: string): MatchSegment[] {
  const tokens = query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);

  if (tokens.length === 0 || text.length === 0) {
    return [{ text, match: false }];
  }

  const lower = text.toLowerCase();
  const ranges: Array<[number, number]> = [];

  for (const token of tokens) {
    let start = 0;
    while (start < lower.length) {
      const idx = lower.indexOf(token, start);
      if (idx === -1) break;
      ranges.push([idx, idx + token.length]);
      start = idx + token.length;
    }
  }

  if (ranges.length === 0) {
    return [{ text, match: false }];
  }

  ranges.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  const merged: Array<[number, number]> = [ranges[0]];
  for (let i = 1; i < ranges.length; i++) {
    const prev = merged[merged.length - 1];
    const curr = ranges[i];
    if (curr[0] <= prev[1]) {
      prev[1] = Math.max(prev[1], curr[1]);
    } else {
      merged.push(curr);
    }
  }

  const segments: MatchSegment[] = [];
  let cursor = 0;
  for (const [start, end] of merged) {
    if (start > cursor) {
      segments.push({ text: text.slice(cursor, start), match: false });
    }
    segments.push({ text: text.slice(start, end), match: true });
    cursor = end;
  }
  if (cursor < text.length) {
    segments.push({ text: text.slice(cursor), match: false });
  }

  return segments;
}

export function buildRecentItems(
  docs: RecentDocumentInput[],
  notes: RecentNoteInput[],
  limit = 6
): RecentPaletteItem[] {
  const docItems: RecentPaletteItem[] = docs.map((d) => ({
    kind: 'document',
    id: d.id,
    title: d.title,
    subtitle: d.reading_progress && d.reading_progress > 0 ? `PDF • p.${d.reading_progress}` : 'PDF',
    updatedAt: d.updated_at,
  }));

  const noteItems: RecentPaletteItem[] = notes.map((n) => ({
    kind: 'note',
    id: n.id,
    title: n.title,
    subtitle: stripMarkdown(n.content.slice(0, 400)) || 'Note',
    updatedAt: n.updated_at,
  }));

  return [...docItems, ...noteItems]
    // Parse instead of string compare: RFC 3339 fraction digits vary
    .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
    .slice(0, limit);
}

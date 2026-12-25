import type { InboxItem } from '@/services/inbox';
import { findMath } from './markdownMath';
import { stripMarkdown } from './stripMarkdown';

export type InboxAction = 'next' | 'previous' | 'open' | 'keep' | 'move' | 'delete' | 'undo';

const KEYS: Record<string, InboxAction> = {
  arrowdown: 'next',
  j: 'next',
  arrowup: 'previous',
  k: 'previous',
  enter: 'open',
  e: 'keep',
  m: 'move',
  delete: 'delete',
  z: 'undo',
};

/** A Vietnamese keyboard (Telex) types these in place of the E or J just pressed. */
const TYPED: Record<string, InboxAction> = { ê: 'keep', ẹ: 'next', ệ: 'next' };

type Pressed = Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'altKey' | 'metaKey' | 'shiftKey' | 'repeat'>;

export function inboxKey({ key, code, ctrlKey, altKey, metaKey, shiftKey, repeat }: Pressed): InboxAction | null {
  const pressed = key.toLowerCase();
  if (altKey || metaKey) return null;
  if (ctrlKey) return pressed === 'z' && !shiftKey && !repeat ? 'undo' : null;
  // typed by another program, not by a key
  const action = (code ? KEYS[pressed] : TYPED[pressed]) ?? null;
  return repeat && action !== 'next' && action !== 'previous' ? null : action;
}

export interface Selected {
  id: string;
  /** Where it was in the list: the note that takes its place is selected next. */
  index: number;
}

/** -1 when the list is empty. */
export function selectedIndex(ids: string[], { id, index }: Selected): number {
  const at = ids.indexOf(id);
  return at === -1 ? Math.min(index, ids.length - 1) : at;
}

export type InboxView = 'stacks' | 'list';

interface Group {
  source: string;
  items: InboxItem[];
}

/** `isAlone`: among the stacks, so nothing above the note says where it is from. */
export type InboxRow = { id: string } & (
  | ({ kind: 'stack'; isOpen: boolean } & Group)
  | { kind: 'note'; item: InboxItem; isInStack: boolean; isAlone: boolean; heading?: Group }
  | { kind: 'more'; source: string; left: number }
);

/** A stack opens by this many notes at a time. */
export const STACK_STEP = 5;

export const sourceOf = ({ note_type, source }: InboxItem): string | null =>
  source ?? (note_type === 'quick-capture' ? 'Quick notes' : null);

function groupBySource(items: InboxItem[]): (Group & { key: string })[] {
  const groups = new Map<string, Group & { key: string }>();
  for (const item of items) {
    const key = item.source ?? `:${item.note_type}`;
    const group = groups.get(key);
    if (group) group.items.push(item);
    else groups.set(key, { key, source: sourceOf(item) ?? 'No source', items: [item] });
  }
  return [...groups.values()];
}

/** `shown`: how many notes each open stack shows, by the id of its row. */
export function inboxRows(items: InboxItem[], shown: ReadonlyMap<string, number>, view: InboxView = 'stacks'): InboxRow[] {
  return groupBySource(items).flatMap(({ key, ...group }): InboxRow[] => {
    const notes = group.items.map((item, index): InboxRow => ({
      kind: 'note',
      id: item.id,
      item,
      isInStack: view === 'stacks' && group.items.length > 1,
      isAlone: view === 'stacks' && group.items.length === 1,
      heading: view === 'list' && index === 0 ? group : undefined,
    }));
    if (view === 'list' || notes.length === 1) return notes;

    const id = `stack:${key}`;
    const count = shown.get(id) ?? 0;
    const stack: InboxRow = { kind: 'stack', id, isOpen: count > 0, ...group };
    const left = notes.length - count;
    const more: InboxRow[] = count > 0 && left > 0 ? [{ kind: 'more', id: `more:${key}`, source: group.source, left }] : [];
    return [stack, ...notes.slice(0, count), ...more];
  });
}

/** The notes a row stands for. */
export const notesOf = (row: InboxRow): InboxItem[] => {
  if (row.kind === 'stack') return row.items;
  return row.kind === 'note' ? [row.item] : [];
};

/** null when they are in different sessions. */
export const sessionIdOf = (items: InboxItem[]): string | null =>
  items.every(({ session_id }) => session_id === items[0]?.session_id) ? (items[0]?.session_id ?? null) : null;

export const sessionOf = (items: InboxItem[]): string | null => (sessionIdOf(items) ? items[0].session_title : null);

/** The text of a note as it is shown in the list. Never empty. */
export function shownLines({ note_type, text, title }: InboxItem): string[] {
  const isCapture = note_type === 'capture';
  // A formula over several lines is one line of the list
  const whole = isCapture
    ? text
    : findMath(text).reduceRight((rest, { from, to }) => rest.slice(0, from) + rest.slice(from, to).replace(/\n/g, ' ') + rest.slice(to), text);
  const lines = whole
    .split('\n')
    .map((line) => (isCapture ? line.trim() : stripMarkdown(line)))
    .filter(Boolean);
  return lines.length ? lines : [title];
}

type Undo = () => Promise<void>;

/** Sorts one after the other. One that fails is left where it is; throws only when none could be sorted. */
export async function sortAll<T>(items: T[], sort: (item: T) => Promise<Undo>): Promise<{ count: number; undo: Undo }> {
  const undos: Undo[] = [];
  const errors: unknown[] = [];
  const attempt = async (action: () => Promise<void>): Promise<void> => {
    try {
      await action();
    } catch (err) {
      errors.push(err);
    }
  };

  for (const item of items) await attempt(async () => void undos.push(await sort(item)));
  if (undos.length === 0 && errors.length > 0) throw errors[0];

  const undo = async (): Promise<void> => {
    errors.length = 0;
    for (const back of [...undos].reverse()) await attempt(back);
    if (errors.length > 0) throw errors[0];
  };
  return { count: undos.length, undo };
}

/** The copies go first: with the note gone, the newest of them would come up in its place. */
export const withCopies =
  (sort: (item: InboxItem) => Promise<Undo>, putAway: (id: string) => Promise<Undo>) =>
  async (item: InboxItem): Promise<Undo> => {
    const undos: Undo[] = [];
    if (item.copies.length > 0) {
      try {
        undos.push((await sortAll(item.copies, putAway)).undo);
      } catch (err) {
        // they stay in the list
        console.error('Failed to put copies away:', err);
      }
    }
    try {
      undos.unshift(await sort(item));
    } catch (err) {
      for (const undo of undos) await undo();
      throw err;
    }
    return async () => {
      for (const undo of undos) await undo();
    };
  };

/** The note to sort now. Skipped ones, oldest skip first, come round again after all the others. */
export function upNext(items: InboxItem[], skipped: string[]): InboxItem | undefined {
  const fresh = items.find(({ id }) => !skipped.includes(id));
  if (fresh) return fresh;
  const first = skipped.find((id) => items.some((item) => item.id === id));
  return items.find(({ id }) => id === first);
}

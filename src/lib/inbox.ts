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

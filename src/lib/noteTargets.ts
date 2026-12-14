// Open note editors that can take a quote. An open note must be edited through its editor,
// or the editor's next autosave would overwrite a direct database write.
export interface NoteTarget {
  id: string;
  title: () => string;
  insert: (block: string) => void;
  remove: (block: string) => boolean; // false when the block is no longer there
}

const targets: NoteTarget[] = []; // least recently used first

export function registerTarget(target: NoteTarget): () => void {
  targets.push(target);
  return () => {
    const at = targets.indexOf(target);
    if (at !== -1) targets.splice(at, 1);
  };
}

export function focusTarget(id: string): void {
  const at = targets.findIndex((t) => t.id === id);
  if (at !== -1) targets.push(...targets.splice(at, 1));
}

export const currentTarget = (): NoteTarget | undefined => targets[targets.length - 1];

export const findTarget = (id: string): NoteTarget | undefined => targets.find((t) => t.id === id);

/** The last copy of an inserted block, with its line break. */
export function blockRange(content: string, block: string): { from: number; to: number } | null {
  const from = content.lastIndexOf(block);
  if (from === -1) return null;
  const end = from + block.length;
  return { from, to: content[end] === '\n' ? end + 1 : end };
}

/** Null when the block is gone, for instance because the quote was edited. */
export function removeBlock(content: string, block: string): string | null {
  const range = blockRange(content, block);
  return range ? content.slice(0, range.from) + content.slice(range.to) : null;
}

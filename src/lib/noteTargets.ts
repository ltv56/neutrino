// Open note editors that can take a quote. An open note must be edited through its editor,
// or the editor's next autosave would overwrite a direct database write.
export interface NoteTarget {
  id: string;
  panelId?: string; // set for a note in the side panel of a PDF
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

export function focusTarget(target: NoteTarget): void {
  const at = targets.indexOf(target);
  if (at !== -1) targets.push(...targets.splice(at, 1));
}

const lastUsed = (matches: (target: NoteTarget) => boolean): NoteTarget | undefined => [...targets].reverse().find(matches);

const inPanel = (panelId: string | undefined, id?: string): NoteTarget | undefined =>
  panelId === undefined ? undefined : targets.find((t) => t.panelId === panelId && (id === undefined || t.id === id));

/** Where a quote goes: the note beside its own PDF, else the note tab used last. */
export const currentTarget = (panelId?: string): NoteTarget | undefined => inPanel(panelId) ?? lastUsed((t) => t.panelId === undefined);

/** An editor of the note. Two can have it open: the one beside the PDF comes first, else the one used last. */
export const findTarget = (id: string, panelId?: string): NoteTarget | undefined => inPanel(panelId, id) ?? lastUsed((t) => t.id === id);

export const isNoteTabShown = (id: string): boolean => targets.some((t) => t.id === id && t.panelId === undefined);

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

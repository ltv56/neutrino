export interface ShortcutTargetLike {
  tagName?: string;
  isContentEditable?: boolean;
  closest?: (selector: string) => unknown;
}

// What Esc and the other keys belong to while it is open
export const OVERLAYS = '[role="dialog"], .command-palette-content, [role="menu"]';

const EDITABLE_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT']);

export function isEditableEventTarget(target: ShortcutTargetLike | null | undefined): boolean {
  if (!target) return false;
  if (target.isContentEditable) return true;
  if (target.tagName && EDITABLE_TAGS.has(target.tagName.toUpperCase())) return true;
  if (target.closest?.('.cm-editor, [contenteditable="true"], input, textarea, select')) {
    return true;
  }
  return false;
}

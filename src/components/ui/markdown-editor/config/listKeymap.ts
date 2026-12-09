import { EditorView } from '@codemirror/view';
import type { KeyBinding } from '@codemirror/view';

/**
 * Handle Enter key in markdown lists
 * - Creates new list items automatically
 */
const handleEnterInList = (view: EditorView): boolean => {
  const { state } = view;
  const { from, to } = state.selection.main;

  // Only handle if cursor is at single position (not a selection)
  if (from !== to) return false;

  const line = state.doc.lineAt(from);
  const lineText = line.text;

  // Check for incomplete bullet: just - or * without space
  const incompleteBulletMatch = lineText.match(/^(\s*)([*-])$/);
  if (incompleteBulletMatch) {
    const [, indent, marker] = incompleteBulletMatch;

    // Complete the bullet by adding space, then create new bullet
    view.dispatch({
      changes: [
        {
          from: line.from,
          to: line.to,
          insert: `${indent}${marker} `
        },
        {
          from: line.to,
          to: line.to,
          insert: `\n${indent}${marker} `
        }
      ],
      selection: { anchor: line.to + indent.length + marker.length + 2 }
    });
    return true;
  }

  // Check for task list FIRST: - [ ] item or - [x] item (must precede bulletMatch)
  const taskMatch = lineText.match(/^(\s*)([*-])\s+\[([ xX])\]\s+(.*)$/);
  if (taskMatch) {
    const [, indent, marker, , body] = taskMatch;
    if (body.trim() === '' && from === line.to) {
      view.dispatch({
        changes: { from: line.from, to: line.to, insert: '' },
        selection: { anchor: line.from },
      });
      return true;
    }

    const insertion = `\n${indent}${marker} [ ] `;
    view.dispatch({
      changes: { from, to, insert: insertion },
      selection: { anchor: from + insertion.length },
    });
    return true;
  }

  // Check for bullet list: - item or * item
  const bulletMatch = lineText.match(/^(\s*)([*-])\s+(.*)$/);
  if (bulletMatch) {
    const [, indent, marker, body] = bulletMatch;
    if (body.trim() === '' && from === line.to) {
      view.dispatch({
        changes: { from: line.from, to: line.to, insert: '' },
        selection: { anchor: line.from },
      });
      return true;
    }

    const insertion = `\n${indent}${marker} `;
    view.dispatch({
      changes: { from, to, insert: insertion },
      selection: { anchor: from + insertion.length },
    });
    return true;
  }

  // Check for numbered list: 1. item
  const numberedMatch = lineText.match(/^(\s*)(\d+)\.\s+(.*)$/);
  if (numberedMatch) {
    const [, indent, num, body] = numberedMatch;
    if (body.trim() === '' && from === line.to) {
      view.dispatch({
        changes: { from: line.from, to: line.to, insert: '' },
        selection: { anchor: line.from },
      });
      return true;
    }

    const nextNum = parseInt(num, 10) + 1;
    const insertion = `\n${indent}${nextNum}. `;
    view.dispatch({
      changes: { from, to, insert: insertion },
      selection: { anchor: from + insertion.length },
    });
    return true;
  }

  return false;
};

/**
 * Handle Tab key in markdown lists (indent)
 */
const handleTabInList = (view: EditorView): boolean => {
  const { state } = view;
  const { from, to } = state.selection.main;

  if (from !== to) return false;

  const line = state.doc.lineAt(from);
  const lineText = line.text;

  // Check if we're in any kind of list
  if (lineText.match(/^\s*([*-]|\d+\.)\s+/) || lineText.match(/^\s*[*-]\s+\[([ xX])\]\s+/)) {
    view.dispatch({
      changes: {
        from: line.from,
        to: line.from,
        insert: '  ' // 2 spaces indent
      },
      selection: { anchor: from + 2 }
    });
    return true;
  }

  return false;
};

/**
 * Handle Shift+Tab key in markdown lists (outdent)
 */
const handleShiftTabInList = (view: EditorView): boolean => {
  const { state } = view;
  const { from, to } = state.selection.main;

  if (from !== to) return false;

  const line = state.doc.lineAt(from);
  const lineText = line.text;

  // Check if line starts with spaces
  const spaceMatch = lineText.match(/^(\s{1,2})/);
  if (spaceMatch && (lineText.match(/^\s*([*-]|\d+\.)\s+/) || lineText.match(/^\s*[*-]\s+\[([ xX])\]\s+/))) {
    const spacesToRemove = spaceMatch[1].length;
    view.dispatch({
      changes: {
        from: line.from,
        to: line.from + spacesToRemove,
        insert: ''
      },
      selection: { anchor: from - spacesToRemove }
    });
    return true;
  }

  return false;
};

export const listKeymap: KeyBinding[] = [
  {
    key: 'Enter',
    run: handleEnterInList
  },
  {
    key: 'Tab',
    run: handleTabInList
  },
  {
    key: 'Shift-Tab',
    run: handleShiftTabInList
  }
];

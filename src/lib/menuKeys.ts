import type { KeyboardEvent } from 'react';

/** Arrow keys move the focus between the items of a menu (Home and End too), or of one row inside it. */
export function moveMenuFocus(e: KeyboardEvent<HTMLElement>, rowSelector: string, direction: 'column' | 'row' = 'column'): void {
  const rows = [...e.currentTarget.querySelectorAll<HTMLElement>(rowSelector)];
  const at = rows.indexOf(document.activeElement as HTMLElement);
  const next =
    direction === 'row'
      ? { ArrowRight: at + 1, ArrowLeft: at - 1 }[e.key]
      : { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: rows.length - 1 }[e.key];
  if (next === undefined) return;
  e.preventDefault();
  rows[(next + rows.length) % rows.length]?.focus();
}

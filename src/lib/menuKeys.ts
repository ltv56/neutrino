import type { KeyboardEvent } from 'react';

/** Arrow keys, Home and End move the focus between the rows of a menu. */
export function moveMenuFocus(e: KeyboardEvent<HTMLElement>, rowSelector: string): void {
  const rows = [...e.currentTarget.querySelectorAll<HTMLElement>(rowSelector)];
  const at = rows.indexOf(document.activeElement as HTMLElement);
  const next = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: rows.length - 1 }[e.key];
  if (next === undefined) return;
  e.preventDefault();
  rows[(next + rows.length) % rows.length]?.focus();
}

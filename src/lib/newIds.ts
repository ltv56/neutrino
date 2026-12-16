// Ids in `next` that were not in `prev`. A null baseline (first load, new scope) reports nothing,
// so opening a list never animates every row.
export function diffNewIds(prev: ReadonlySet<string> | null, next: readonly string[]): Set<string> {
  const added = new Set<string>();
  if (!prev) return added;
  for (const id of next) {
    if (!prev.has(id)) added.add(id);
  }
  return added;
}

// Stable keys for rows whose ids change on every save: the text plus how many times it came before.
export function occurrenceKeys(texts: readonly string[]): string[] {
  const seen = new Map<string, number>();
  return texts.map((text) => {
    const n = seen.get(text) ?? 0;
    seen.set(text, n + 1);
    return `${n}:${text}`;
  });
}

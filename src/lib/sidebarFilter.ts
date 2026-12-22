// NFD does not decompose đ/Đ, so map them by hand.
export function fold(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase();
}

export function matchesFilter(title: string, query: string): boolean {
  const needle = fold(query.trim());
  return needle === '' || fold(title).includes(needle);
}

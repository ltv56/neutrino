const KEY = 'neutrino.noteTableStyle';

/** Every cell with a border, or a rounded frame with a shaded header. */
export type TableStyle = 'grid' | 'framed';

export function tableStyle(): TableStyle {
  try {
    return window.localStorage.getItem(KEY) === 'framed' ? 'framed' : 'grid';
  } catch {
    return 'grid';
  }
}

/** Read by the CSS, so open notes change without being drawn again. */
const apply = (): void => {
  document.documentElement.dataset.noteTables = tableStyle();
};

export function setTableStyle(next: TableStyle): void {
  try {
    window.localStorage.setItem(KEY, next);
  } catch {
    // storage is only a convenience
  }
  apply();
}

export function installTableStyle(): void {
  apply();
  // The floating note is a window of its own
  window.addEventListener('storage', (e) => {
    if (e.key === KEY) apply();
  });
}

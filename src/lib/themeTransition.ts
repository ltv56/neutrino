import { flushSync } from 'react-dom';

// Runs a theme change inside a View Transition so the whole window cross-fades instead of snapping.
// `apply` must update React state and the data-theme attribute synchronously.
export const withThemeTransition = (apply: () => void): void => {
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduced || typeof document.startViewTransition !== 'function') {
    apply();
    return;
  }
  document.startViewTransition(() => flushSync(apply));
};

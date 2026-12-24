import { FOCUS_RING_CLASS } from '@/constants/sidebar';

export const FIND_BUTTON = `w-6 h-6 grid place-items-center rounded text-[var(--fg-secondary)] hover:bg-[var(--bg-popup-hover)] hover:text-[var(--fg-primary)] disabled:opacity-35 disabled:pointer-events-none transition-colors cursor-pointer ${FOCUS_RING_CLASS}`;
export const FIND_INPUT =
  'w-40 min-w-0 h-6 px-1.5 border-0 bg-transparent text-[var(--fg-primary)] placeholder:text-[var(--fg-tertiary)] focus:outline-none';

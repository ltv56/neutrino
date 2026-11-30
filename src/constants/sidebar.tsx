// Show the sidebar filter only once the session list is long enough to need it.
export const SIDEBAR_FILTER_THRESHOLD = 15;

export const FOCUS_RING_CLASS =
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)] focus-visible:-outline-offset-2';

// Shared by the footer theme and settings buttons so they stay identical.
export const SIDEBAR_ICON_BUTTON_CLASS =
  `flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-tertiary)] hover:text-[var(--fg-primary)] ${FOCUS_RING_CLASS}`;

import type { InboxView } from './inbox';

const KEY = 'neutrino.inboxView';

export const inboxView = (): InboxView => (localStorage.getItem(KEY) === 'list' ? 'list' : 'stacks');

export const setInboxView = (view: InboxView): void => localStorage.setItem(KEY, view);

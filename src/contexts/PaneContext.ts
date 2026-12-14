import { createContext } from 'react';

// Which split pane a view sits in, so per-view state is not shared between the two
export const PaneContext = createContext<'primary' | 'secondary'>('primary');

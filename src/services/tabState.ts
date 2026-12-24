/**
 * Simple tab state persistence using localStorage
 * Similar to VSCode/Obsidian approach
 */
import { log } from '../lib/logger';

export interface TabState {
  id: string;
  type: 'document' | 'note' | 'chat' | 'welcome' | 'library' | 'sessions' | 'trash' | 'inbox';
  title: string;
  documentId?: string;
  noteId?: string;
  // Document-specific state
  currentPage?: number;
  scrollPosition?: number;
}

export interface WorkspaceState {
  tabs: TabState[];
  activeTabId: string;
  secondaryTabs: TabState[];
  activeSecondaryTabId?: string;
  splitViewOpen: boolean;
  splitRatio?: number;
  sessionId?: string;
}

const STORAGE_KEY = 'neutrino_workspace_state';

export const tabStateService = {
  /**
   * Save current workspace state to localStorage
   */
  saveState(state: WorkspaceState): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      log.debug('[TabState] Saved', state.tabs.length, 'tabs');
    } catch (error) {
      console.error('[TabState] Failed to save state:', error);
    }
  },

  /**
   * Load workspace state from localStorage
   */
  loadState(): WorkspaceState | null {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (!saved) return null;

      const state = JSON.parse(saved) as WorkspaceState;
      log.debug('[TabState] Loaded', state.tabs.length, 'tabs');
      return state;
    } catch (error) {
      console.error('[TabState] Failed to load state:', error);
      return null;
    }
  },

  /**
   * Clear workspace state
   */
  clearState(): void {
    try {
      localStorage.removeItem(STORAGE_KEY);
      log.debug('[TabState] Cleared workspace state');
    } catch (error) {
      console.error('[TabState] Failed to clear state:', error);
    }
  },
};

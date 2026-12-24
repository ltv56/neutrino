import { invoke } from '@tauri-apps/api/core';

export interface ShortcutEntry {
  accelerator: string;
  enabled: boolean;
}

export interface GlobalShortcutsConfig {
  main_window: ShortcutEntry;
  floating_note: ShortcutEntry;
  capture_selection: ShortcutEntry;
}

export const windowService = {
  async showMainWindow(): Promise<void> {
    await invoke('show_main_window');
  },

  async getGlobalShortcuts(): Promise<GlobalShortcutsConfig> {
    return invoke<GlobalShortcutsConfig>('get_global_shortcuts');
  },

  async updateGlobalShortcuts(config: GlobalShortcutsConfig): Promise<GlobalShortcutsConfig> {
    return invoke<GlobalShortcutsConfig>('update_global_shortcuts', { config });
  },
};

import { invoke } from '@tauri-apps/api/core';

export interface BackupConfig {
  enabled: boolean;
  folder: string | null;
}

export interface BackupStatus {
  enabled: boolean;
  folder: string;
  is_default: boolean;
  unavailable: boolean;
  latest_ms: number | null;
}

export const backupService = {
  getSettings(): Promise<BackupStatus> {
    return invoke<BackupStatus>('get_backup_settings');
  },

  updateSettings(config: BackupConfig): Promise<BackupStatus> {
    return invoke<BackupStatus>('update_backup_settings', { config });
  },

  backUpNow(): Promise<string> {
    return invoke<string>('back_up_now');
  },

  openFolder(): Promise<void> {
    return invoke('open_backup_folder');
  },
};

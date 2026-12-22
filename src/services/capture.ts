import { invoke } from '@tauri-apps/api/core';

export interface CaptureConfig {
  clipboard_enabled: boolean;
}

export const captureService = {
  getSettings(): Promise<CaptureConfig> {
    return invoke<CaptureConfig>('get_capture_settings');
  },

  updateSettings(config: CaptureConfig): Promise<void> {
    return invoke('update_capture_settings', { config });
  },
};

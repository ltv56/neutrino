import React, { useEffect, useState } from 'react';
import { captureService, type CaptureConfig } from '@/services/capture';
import { SettingToggleRow } from './SettingToggleRow';

export const CaptureSettings: React.FC = () => {
  // undefined until loaded, so the switches never show a wrong state
  const [config, setConfig] = useState<CaptureConfig | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);

  const report = (err: unknown): void => setError(err instanceof Error ? err.message : String(err));

  useEffect(() => {
    captureService.getSettings().then(setConfig).catch(report);
  }, []);

  const toggle = async (key: keyof CaptureConfig): Promise<void> => {
    if (!config) return;
    const next = { ...config, [key]: !config[key] };
    try {
      await captureService.updateSettings(next);
      setConfig(next);
      setError(null);
    } catch (err) {
      report(err);
    }
  };

  if (!config && !error) return null;

  return (
    <>
      <SettingToggleRow
        title="Offer copied text in notes"
        description="Watches the clipboard while Neutrino runs, so you can insert text copied in other apps."
        checked={config?.clipboard_enabled ?? false}
        onToggle={() => void toggle('clipboard_enabled')}
      />
      <SettingToggleRow
        title="One note per source"
        description="Text saved from other apps goes into one note for each page or document. Off: every passage is its own note."
        checked={config?.one_note_per_source ?? false}
        onToggle={() => void toggle('one_note_per_source')}
      />
      {error && (
        <div className="py-2 text-xs" style={{ color: 'var(--danger)', borderColor: 'var(--border-light)' }}>
          {error}
        </div>
      )}
    </>
  );
};

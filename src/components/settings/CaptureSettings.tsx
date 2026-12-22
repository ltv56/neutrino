import React, { useEffect, useState } from 'react';
import { captureService } from '@/services/capture';
import { SettingToggleRow } from './SettingToggleRow';

export const CaptureSettings: React.FC = () => {
  // undefined until loaded, so the switch never shows a wrong state
  const [enabled, setEnabled] = useState<boolean | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);

  const report = (err: unknown): void => setError(err instanceof Error ? err.message : String(err));

  useEffect(() => {
    captureService.getSettings().then((config) => setEnabled(config.clipboard_enabled)).catch(report);
  }, []);

  const toggle = async (): Promise<void> => {
    try {
      await captureService.updateSettings({ clipboard_enabled: !enabled });
      setEnabled(!enabled);
      setError(null);
    } catch (err) {
      report(err);
    }
  };

  if (enabled === undefined && !error) return null;

  return (
    <>
      <SettingToggleRow
        title="Offer copied text in notes"
        description="Watches the clipboard while Neutrino runs, so you can insert text copied in other apps."
        checked={enabled ?? false}
        onToggle={() => void toggle()}
      />
      {error && (
        <div className="py-2 text-xs" style={{ color: 'var(--danger)', borderColor: 'var(--border-light)' }}>
          {error}
        </div>
      )}
    </>
  );
};

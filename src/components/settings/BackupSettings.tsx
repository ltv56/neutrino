import React, { useEffect, useState } from 'react';
import { open } from '@tauri-apps/plugin-dialog';
import { TriangleAlert } from 'lucide-react';
import { FOCUS_RING_CLASS } from '@/constants/sidebar';
import { backupService, type BackupConfig, type BackupStatus } from '@/services/backup';
import { SettingToggleRow } from './SettingToggleRow';

const BUTTON_CLASS = `h-7 px-2.5 shrink-0 rounded-md text-xs border border-[var(--border)] bg-[var(--bg-secondary)] text-[var(--fg-primary)] hover:bg-[var(--bg-active)] transition-colors disabled:opacity-50 ${FOCUS_RING_CLASS}`;
const TITLE_CLASS = 'text-[13px] font-medium text-[var(--fg-primary)]';

// The last two parts stay whole; a long path is cut before them.
function splitPath(path: string): [string, string] {
  const parts = path.split(/(?=[\\/])/);
  return [parts.slice(0, -2).join(''), parts.slice(-2).join('')];
}

function formatLatest(ms: number): string {
  const date = new Date(ms);
  const time = date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  if (date.toDateString() === new Date().toDateString()) return `today, ${time}`;
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

export const BackupSettings: React.FC = () => {
  const [status, setStatus] = useState<BackupStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  useEffect(() => {
    backupService
      .getSettings()
      .then(setStatus)
      .catch((err) => setError(String(err)));
  }, []);

  const run = async (action: () => Promise<void>): Promise<void> => {
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      await action();
    } catch (err) {
      setError(String(err));
      // The settings can be saved even when the copy after them failed.
      await backupService.getSettings().then(setStatus).catch(() => {});
    } finally {
      setBusy(false);
    }
  };

  if (!status) {
    return error ? (
      <div className="py-3 text-xs" style={{ color: 'var(--danger)' }}>
        {error}
      </div>
    ) : null;
  }

  const [head, tail] = splitPath(status.folder);
  const latest = status.latest_ms ? formatLatest(status.latest_ms) : 'No backup yet';
  const chosen = status.is_default ? null : status.folder;
  const save = (config: BackupConfig): Promise<void> =>
    run(async () => setStatus(await backupService.updateSettings(config)));

  const changeFolder = async (): Promise<void> => {
    const picked = await open({ directory: true, defaultPath: status.folder });
    if (typeof picked === 'string') await save({ enabled: status.enabled, folder: picked });
  };

  const backUpNow = (): Promise<void> =>
    run(async () => {
      const path = await backupService.backUpNow();
      const next = await backupService.getSettings();
      setStatus(next);
      setDone(path.startsWith(next.folder) ? 'Backed up just now' : 'Backed up to the default folder');
    });

  return (
    <>
      <div
        className="pt-3 text-[11px] font-semibold uppercase tracking-wider"
        style={{ color: 'var(--fg-tertiary)', borderColor: 'transparent' }}
      >
        Backup
      </div>
      <SettingToggleRow
        title="Daily backup"
        description="One copy a day, newest 7 kept. A copy is always made before an update changes your data."
        checked={status.enabled}
        onToggle={() => {
          if (!busy) void save({ enabled: !status.enabled, folder: chosen });
        }}
      />
      <div className="py-3" style={{ borderColor: 'var(--border-light)' }}>
        <div className={TITLE_CLASS}>Backup folder</div>
        <div
          className="mt-1.5 h-7 px-2 flex items-center rounded-md text-xs font-mono whitespace-nowrap border border-[var(--border-light)] bg-[var(--bg-secondary)] text-[var(--fg-secondary)]"
          data-tooltip={status.folder}
        >
          <span className="truncate">{head}</span>
          <span className="shrink-0 max-w-full truncate">{tail}</span>
        </div>
        {status.unavailable && (
          <div
            className="mt-2 px-2 py-1.5 flex items-start gap-1.5 rounded-md text-xs"
            style={{
              color: 'var(--warning)',
              backgroundColor: 'color-mix(in srgb, var(--warning) 12%, transparent)',
              boxShadow: 'inset 0 0 0 1px color-mix(in srgb, var(--warning) 35%, transparent)',
            }}
          >
            <TriangleAlert size={13} strokeWidth={1.75} className="shrink-0 mt-px" />
            Neutrino cannot write to this folder. Backups go to the default folder.
          </div>
        )}
        <div className="mt-2 flex gap-2">
          <button type="button" disabled={busy} onClick={() => void changeFolder()} className={BUTTON_CLASS}>
            Change…
          </button>
          <button
            type="button"
            onClick={() => void run(() => backupService.openFolder())}
            className={BUTTON_CLASS}
          >
            Open folder
          </button>
          {!status.is_default && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void save({ enabled: status.enabled, folder: null })}
              className={BUTTON_CLASS}
            >
              Use default
            </button>
          )}
        </div>
      </div>
      <div className="py-3 flex items-center justify-between gap-4" style={{ borderColor: 'var(--border-light)' }}>
        <div aria-live="polite">
          <div className={TITLE_CLASS}>Latest backup</div>
          <div className="text-xs mt-0.5 text-[var(--fg-tertiary)]">{done ?? latest}</div>
        </div>
        <button type="button" disabled={busy} onClick={() => void backUpNow()} className={BUTTON_CLASS}>
          Back up now
        </button>
      </div>
      {error && (
        <div className="py-2 text-xs" style={{ color: 'var(--danger)', borderColor: 'var(--border-light)' }}>
          {error}
        </div>
      )}
    </>
  );
};

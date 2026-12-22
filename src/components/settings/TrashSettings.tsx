import React, { useEffect, useState } from 'react';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { FOCUS_RING_CLASS } from '@/constants/sidebar';
import { expiredCount } from '@/lib/trash';
import { trashService } from '@/services/trash';

const CHOICES = [7, 30, 90];

interface Shorter {
  days: number;
  count: number;
}

export const TrashSettings: React.FC = () => {
  // undefined until loaded: null already means "never".
  const [days, setDays] = useState<number | null | undefined>(undefined);
  const [shorter, setShorter] = useState<Shorter | null>(null);
  const [error, setError] = useState<string | null>(null);

  const report = (err: unknown): void => setError(err instanceof Error ? err.message : String(err));

  useEffect(() => {
    trashService.getSettings().then((config) => setDays(config.auto_empty_days)).catch(report);
  }, []);

  const save = async (next: number | null): Promise<void> => {
    try {
      await trashService.updateSettings({ auto_empty_days: next });
      setDays(next);
      setError(null);
    } catch (err) {
      report(err);
    }
  };

  const choose = async (next: number | null): Promise<void> => {
    try {
      // Ask first: a shorter limit removes notes that cannot come back.
      const count = next === null ? 0 : expiredCount(await trashService.list(), next, new Date());
      if (next !== null && count > 0) setShorter({ days: next, count });
      else await save(next);
    } catch (err) {
      report(err);
    }
  };

  if (days === undefined && !error) return null;

  return (
    <>
      <div
        className="pt-3 text-[11px] font-semibold uppercase tracking-wider"
        style={{ color: 'var(--fg-tertiary)', borderColor: 'transparent' }}
      >
        Trash
      </div>
      <div className="py-3 flex items-center justify-between gap-4" style={{ borderColor: 'var(--border-light)' }}>
        <div>
          <label htmlFor="trash-days" className="text-[13px] font-medium text-[var(--fg-primary)]">
            Empty Trash automatically
          </label>
          <div className="text-xs mt-0.5 text-[var(--fg-tertiary)]">
            Notes are removed this long after you delete them.
          </div>
        </div>
        <select
          id="trash-days"
          value={days === undefined || days === null ? 'never' : String(days)}
          onChange={(e) => void choose(e.target.value === 'never' ? null : Number(e.target.value))}
          className={`h-7 px-2 shrink-0 rounded-md text-xs border border-[var(--border)] bg-[var(--bg-secondary)] text-[var(--fg-primary)] ${FOCUS_RING_CLASS}`}
        >
          {CHOICES.map((choice) => (
            <option key={choice} value={choice}>
              {choice} days
            </option>
          ))}
          <option value="never">Never</option>
        </select>
      </div>
      {error && (
        <div className="py-2 text-xs" style={{ color: 'var(--danger)', borderColor: 'var(--border-light)' }}>
          {error}
        </div>
      )}
      <ConfirmDialog
        isOpen={shorter !== null}
        title={`Keep notes for ${shorter?.days} days?`}
        message={
          shorter
            ? `${shorter.count} ${shorter.count === 1 ? 'note' : 'notes'} in Trash ${shorter.count === 1 ? 'is' : 'are'} older than ${shorter.days} days and will be permanently deleted.`
            : ''
        }
        confirmLabel={shorter ? `Remove ${shorter.count} ${shorter.count === 1 ? 'note' : 'notes'}` : ''}
        onConfirm={() => {
          if (!shorter) return;
          setShorter(null);
          // Listing purges with the saved limit.
          void save(shorter.days).then(() => trashService.list()).catch(report);
        }}
        onCancel={() => setShorter(null)}
        variant="danger"
      />
    </>
  );
};

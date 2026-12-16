import { useEffect, useState } from 'react';
import { diffNewIds } from '@/lib/newIds';

// Longer than the row enter animation, so the class is not removed while it runs.
const FRESH_MS = 300;
const NONE: ReadonlySet<string> = new Set();

interface Track {
  key: string;
  scope: string;
  ready: boolean;
  seen: ReadonlySet<string> | null;
  fresh: ReadonlySet<string>;
}

// Ids that appeared since the last render of the same scope, for a short time. Feed it the
// unfiltered list, so searching or filtering never counts as new rows. `ready` is false until
// the scope's first load finished; nothing is fresh before that.
export function useNewIds(ids: readonly string[], scope: string, ready: boolean): ReadonlySet<string> {
  const key = ids.join('\u0000');
  const [track, setTrack] = useState<Track>({
    key,
    scope,
    ready,
    seen: ready ? new Set(ids) : null,
    fresh: NONE,
  });

  // Derived during render, so the row is first painted with its enter class.
  if (track.key !== key || track.scope !== scope || track.ready !== ready) {
    const sameScope = ready && track.scope === scope;
    const added = diffNewIds(sameScope ? track.seen : null, ids);
    setTrack({
      key,
      scope,
      ready,
      seen: ready ? new Set(ids) : null,
      fresh: sameScope && added.size > 0 ? new Set([...track.fresh, ...added]) : sameScope ? track.fresh : NONE,
    });
  }

  const hasFresh = track.fresh.size > 0;
  useEffect(() => {
    if (!hasFresh) return;
    const timer = window.setTimeout(() => setTrack((t) => ({ ...t, fresh: NONE })), FRESH_MS);
    return () => window.clearTimeout(timer);
  }, [hasFresh, track.fresh]);

  return track.fresh;
}

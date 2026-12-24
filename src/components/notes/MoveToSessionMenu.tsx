import React from 'react';
import { Check } from 'lucide-react';
import AnchoredMenu from '@/components/layout/sidebar/AnchoredMenu';
import { useSessionsContext } from '@/hooks';

interface MoveToSessionMenuProps {
  anchor: HTMLElement;
  /** The session the note is in. */
  sessionId: string | null;
  onPick: (sessionId: string) => void;
  onClose: () => void;
}

const ROW_CLASS = 'relative flex h-7 w-full items-center gap-2 rounded-md px-2 text-left text-xs';

const MoveToSessionMenu: React.FC<MoveToSessionMenuProps> = ({ anchor, sessionId, onPick, onClose }) => {
  const { sessions } = useSessionsContext();
  const hasOther = sessions.some(({ id }) => id !== sessionId);

  return (
    <AnchoredMenu anchor={anchor} onClose={onClose}>
      <div className="flex max-h-[300px] w-60 flex-col">
        <div className="shrink-0 px-2 pb-1 pt-0.5 text-xs" style={{ color: 'var(--fg-tertiary)' }}>
          Move to
        </div>
        <div className="custom-scrollbar min-h-0 overflow-y-auto">
          {sessions.map(({ id, title }) =>
            id === sessionId ? (
              <div key={id} className={ROW_CLASS} style={{ color: 'var(--fg-tertiary)' }}>
                <span className="min-w-0 flex-1 truncate">{title}</span>
                <Check size={13} strokeWidth={2.2} className="shrink-0" aria-label="It is here now" />
              </div>
            ) : (
              <button
                key={id}
                type="button"
                role="menuitem"
                onClick={() => onPick(id)}
                className={`${ROW_CLASS} outline-none focus-visible:bg-[var(--bg-popup-hover)]`}
                style={{ color: 'var(--fg-primary)' }}
              >
                <span className="min-w-0 flex-1 truncate">{title}</span>
              </button>
            )
          )}
          {!hasOther && (
            <div className={ROW_CLASS} style={{ color: 'var(--fg-tertiary)' }}>
              No other session yet
            </div>
          )}
        </div>
      </div>
    </AnchoredMenu>
  );
};

export default MoveToSessionMenu;

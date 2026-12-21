import React, { useSyncExternalStore } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import Tooltip from '@/components/common/Tooltip';
import { FOCUS_RING_CLASS } from '@/constants/sidebar';
import { navHistory } from '@/lib/navHistory';

const button = `p-1 rounded text-[var(--fg-secondary)] enabled:hover:bg-[var(--bg-active)] disabled:opacity-30 transition-colors ${FOCUS_RING_CLASS}`;

const NavigationButtons: React.FC = () => {
  const canGoBack = useSyncExternalStore(navHistory.subscribe, navHistory.canGoBack);
  const canGoForward = useSyncExternalStore(navHistory.subscribe, navHistory.canGoForward);

  return (
    <div className="flex items-center gap-1" data-no-drag>
      <Tooltip content="Back (Alt+←)" placement='bottom-right'>
        <button
          type="button"
          aria-label="Back"
          disabled={!canGoBack}
          onClick={() => window.dispatchEvent(new Event('workspace:go-back'))}
          className={button}
        >
          <ChevronLeft size={16} />
        </button>
      </Tooltip>
      <Tooltip content="Forward (Alt+→)" placement='bottom-left'>
        <button
          type="button"
          aria-label="Forward"
          disabled={!canGoForward}
          onClick={() => window.dispatchEvent(new Event('workspace:go-forward'))}
          className={button}
        >
          <ChevronRight size={16} />
        </button>
      </Tooltip>
    </div>
  );
};

export default NavigationButtons;

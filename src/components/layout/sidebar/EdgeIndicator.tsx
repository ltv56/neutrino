import React from 'react';
import { FOCUS_RING_CLASS } from '@/constants/sidebar';

interface EdgeIndicatorProps {
  // viaKeyboard is true for Enter or Space, so the caller can move focus into the sidebar.
  onIndicatorClick?: (viaKeyboard: boolean) => void;
}

const EdgeIndicator: React.FC<EdgeIndicatorProps> = ({ onIndicatorClick }) => {
  return (
    <button
      type="button"
      data-edge-indicator="true"
      aria-label="Show sidebar"
      data-tooltip="Show sidebar"
      data-tooltip-placement="right"
      className={`group fixed left-0 z-[101] flex cursor-pointer items-center justify-start pl-0.5 pointer-events-auto ${FOCUS_RING_CLASS}`}
      style={{
        top: 'calc(var(--titlebar-height) + var(--tabbar-height))',
        width: '12px',
        height: 'calc(100vh - var(--titlebar-height) - var(--tabbar-height))',
      }}
      // Keyboard activation reports zero clicks.
      onClick={(e) => onIndicatorClick?.(e.detail === 0)}
    >
      <span className="pointer-events-none block h-16 w-1 origin-left rounded-[2px] bg-[var(--fg-tertiary)] opacity-35 [transform:scale(0.75,0.6875)] transition-[transform,opacity,background-color] duration-150 ease-out motion-reduce:transition-none group-hover:bg-[var(--fg-secondary)] group-hover:opacity-90 group-hover:[transform:scale(1)] group-focus-visible:bg-[var(--fg-secondary)] group-focus-visible:opacity-90 group-focus-visible:[transform:scale(1)]" />
    </button>
  );
};

export default EdgeIndicator;

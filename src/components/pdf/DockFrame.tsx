import React from 'react';
import { useExitFade, type ExitOptions } from '@/lib/useExitFade';

interface DockFrameProps {
  title: string;
  /** Beside the title. */
  after?: React.ReactNode;
  /** At the right end of the title row. */
  end?: React.ReactNode;
  listRef?: React.Ref<HTMLDivElement>;
  children: React.ReactNode;
}

// Sinks back the way it rose; the clone stays pinned while the page grows into the freed room.
const DOCK_EXIT: ExitOptions = {
  ms: 160,
  overlay: true,
  keyframes: [
    { transform: 'translateY(0)', opacity: 1 },
    { transform: 'translateY(14px)', opacity: 0 },
  ],
};

/** A panel under the page, for panes too narrow for a column beside it: nothing covers the text. */
const DockFrame: React.FC<DockFrameProps> = ({ title, after, end, listRef, children }) => {
  const exitRef = useExitFade<HTMLDivElement>(undefined, DOCK_EXIT);
  return (
    <div
      ref={exitRef}
      data-comment-dock
      className="comment-dock-in mx-2 mb-1 flex shrink-0 flex-col overflow-hidden rounded-2xl"
      style={{
        // a fixed height: a dock that grew with its rows moved the page every time a comment opened or the page turned
        height: 'min(184px, 40%)',
        backgroundColor: 'var(--bg-card)',
        border: '1px solid color-mix(in srgb, var(--fg-primary) 7%, transparent)',
        boxShadow: '0 -6px 24px rgba(0,0,0,0.28)',
      }}
    >
      <div className="flex shrink-0 items-center gap-2 px-3.5 pb-1 pt-2.5 text-[11px] font-medium" style={{ color: 'var(--fg-tertiary)' }}>
        <span>{title}</span>
        {after}
        {end && <span className="ml-auto">{end}</span>}
      </div>
      <div ref={listRef} className="comment-dock-list min-h-0 flex-1 overflow-y-auto px-1.5 pb-1.5">
        {children}
      </div>
    </div>
  );
};

export default DockFrame;

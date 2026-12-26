import React, { useEffect, useRef, useState } from 'react';
import { useExitFade, type ExitOptions } from '@/lib/useExitFade';

const MIN_CONTENT_WIDTH = 360;

// Slides back out the way it came in; docked, the clone is pinned over the spot while the content widens beneath it.
const PANEL_EXIT: ExitOptions = {
  ms: 220,
  overlay: true,
  easing: 'cubic-bezier(0.32, 0, 0.67, 0)',
  keyframes: [
    { transform: 'translateX(0)', opacity: 1 },
    { transform: 'translateX(100%)', opacity: 0 },
  ],
};

interface SidePanelFrameProps {
  isOpen: boolean;
  resizeLabel: string;
  header: React.ReactNode;
  width: number;
  minWidth?: number;
  maxWidth?: number;
  onWidth: (width: number) => void;
  // Takes its own column beside the content instead of covering it.
  docked?: boolean;
  children: React.ReactNode;
}

/** The panel at the right of a pane: slides in and out, and its left edge can be dragged. */
const SidePanelFrame: React.FC<SidePanelFrameProps> = ({
  isOpen,
  resizeLabel,
  header,
  width,
  minWidth = 240,
  maxWidth = 480,
  onWidth,
  docked = false,
  children,
}) => {
  const [isResizing, setIsResizing] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const exitRef = useExitFade(panelRef, PANEL_EXIT);
  const prevIsOpenRef = useRef(isOpen);
  const [shouldAnimate, setShouldAnimate] = useState(false);

  // One that was open from the start does not slide in
  useEffect(() => {
    setShouldAnimate(!prevIsOpenRef.current && isOpen);
    prevIsOpenRef.current = isOpen;
  }, [isOpen]);

  useEffect(() => {
    if (!isResizing) return;

    const handleMouseMove = (e: MouseEvent) => {
      // Measured from the parent, so a pane in a split view resizes correctly.
      const parent = panelRef.current?.parentElement?.getBoundingClientRect();
      const widest = docked && parent ? Math.min(maxWidth, parent.width - MIN_CONTENT_WIDTH) : maxWidth;
      onWidth(Math.max(minWidth, Math.min(widest, (parent?.right ?? window.innerWidth) - e.clientX)));
    };
    const handleMouseUp = () => setIsResizing(false);

    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);
    return () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isResizing, docked, minWidth, maxWidth, onWidth]);

  if (!isOpen) return null;

  return (
    <div
      ref={exitRef}
      // An inset rounded card like the sidebar, so it never looks cut into the pane edge.
      className={`${docked ? 'relative flex-shrink-0' : 'absolute z-50'} m-1.5 flex select-none flex-col rounded-lg ${
        shouldAnimate ? 'panel-slide-in' : ''
      }`}
      style={{
        width: `${width}px`,
        height: 'calc(100% - 0.75rem)',
        // a width kept from a wider pane
        ...(docked ? { maxWidth: `calc(100% - ${MIN_CONTENT_WIDTH}px)` } : { right: 0, top: 0 }),
        backgroundColor: 'var(--bg-panel)',
        border: '1px solid var(--border)',
        boxShadow: docked ? undefined : '0 8px 28px rgba(0, 0, 0, 0.3)',
      }}
    >
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label={resizeLabel}
        className="group absolute -left-2 top-0 z-[100] flex h-full w-2 cursor-col-resize justify-center"
        onMouseDown={() => setIsResizing(true)}
      >
        <div
          className="h-full w-px transition-colors group-hover:bg-[var(--fg-tertiary)]"
          style={{ backgroundColor: isResizing ? 'var(--fg-tertiary)' : 'transparent' }}
        />
      </div>
      {header}
      {children}
    </div>
  );
};

export default SidePanelFrame;

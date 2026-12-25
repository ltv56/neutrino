import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { moveMenuFocus } from '@/lib/menuKeys';
import { useSlidingHover } from '@/lib/useSlidingHover';
import { useExitFade } from '@/lib/useExitFade';

interface AnchoredMenuProps {
  // Pressing the trigger is not an outside click, so its own toggle can close the menu.
  anchor: HTMLElement;
  onClose: () => void;
  // The edge of the trigger the menu lines up with.
  align?: 'start' | 'end';
  // Above keeps what is under the trigger in sight.
  side?: 'below' | 'above';
  children: React.ReactNode;
}

const GAP = 4;
const VIEWPORT_MARGIN = 8;
const ROWS = '[role^="menuitem"]:not(:disabled)';

// Fixed in a portal so the scrolling sidebar list cannot clip it.
const AnchoredMenu: React.FC<AnchoredMenuProps> = ({ anchor, onClose, align = 'end', side = 'below', children }) => {
  const menuRef = useRef<HTMLDivElement>(null);
  const hoverRef = useRef<HTMLDivElement>(null);
  useSlidingHover(menuRef, hoverRef, '[role^="menuitem"]');
  const exitFadeRef = useExitFade(menuRef);
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null);

  useLayoutEffect(() => {
    const menu = menuRef.current;
    if (!menu) return;
    const rect = anchor.getBoundingClientRect();
    const { width, height } = menu.getBoundingClientRect();
    const below = rect.bottom + GAP;
    const fitsBelow = below + height <= window.innerHeight - VIEWPORT_MARGIN;
    const above = rect.top - GAP - height;
    const goesAbove = side === 'above' ? above >= VIEWPORT_MARGIN : !fitsBelow;
    const top = goesAbove ? Math.max(VIEWPORT_MARGIN, above) : below;
    const left = Math.max(
      VIEWPORT_MARGIN,
      Math.min(align === 'start' ? rect.left : rect.right - width, window.innerWidth - width - VIEWPORT_MARGIN)
    );
    setPosition({ top, left });
  }, [anchor, align, side]);

  // autoFocus on a row does nothing: the menu is still hidden when it mounts
  useLayoutEffect(() => {
    if (position) menuRef.current?.querySelector<HTMLElement>(ROWS)?.focus();
  }, [position]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      anchor.focus();
      onClose();
    };
    const handleMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (menuRef.current?.contains(target) || anchor.contains(target)) return;
      onClose();
    };

    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handleMouseDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handleMouseDown);
    };
  }, [anchor, onClose]);

  return createPortal(
    <div
      ref={exitFadeRef}
      role="menu"
      data-sidebar-menu="true"
      data-sliding-hover="true"
      className={`p-1 rounded-lg ${position ? 'motion-popover' : ''}`}
      style={{
        position: 'fixed',
        top: position?.top ?? 0,
        left: position?.left ?? 0,
        // Hidden until measured so it never flashes at the wrong spot.
        visibility: position ? 'visible' : 'hidden',
        // Above comment cards (1000) and hover toolbars (999), below toasts (10000).
        zIndex: 1100,
        backgroundColor: 'var(--bg-popup)',
        border: '1px solid var(--pane-focus)',
        boxShadow: 'var(--shadow-popup)',
        minWidth: '176px',
      }}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => moveMenuFocus(e, ROWS)}
    >
      <div ref={hoverRef} className="sliding-hover-indicator" aria-hidden="true" />
      {children}
    </div>,
    document.body
  );
};

export default AnchoredMenu;

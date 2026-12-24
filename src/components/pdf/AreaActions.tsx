import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Rect } from '@/lib/highlightGeometry';
import { placeSelectionToolbar } from '@/lib/selectionToolbarPosition';
import { FOCUS_RING_CLASS } from '@/constants/sidebar';

interface AreaActionsProps {
  /** The box on screen, from the top left of the page. */
  box: Rect;
  pageWidth: number;
  onAddToNote: (choose: boolean) => void;
  onComment: () => void;
  onKeep: () => void;
  onClose: () => void;
}

const CANVAS_OFFSET = 16;
const BUTTON_CLASS = `rounded-full px-2.5 py-1 text-xs whitespace-nowrap text-[var(--fg-primary)] hover:bg-[var(--bg-popup-hover)] transition-colors ${FOCUS_RING_CLASS}`;

/** What to do with a figure that was just boxed, for readers who want to choose each time. */
const AreaActions: React.FC<AreaActionsProps> = ({ box, pageWidth, onAddToNote, onComment, onKeep, onClose }) => {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    if (ref.current) setSize({ width: ref.current.offsetWidth, height: ref.current.offsetHeight });
  }, []);

  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });
  useEffect(() => {
    const onDown = (e: MouseEvent): void => {
      if (!ref.current?.contains(e.target as Node)) onCloseRef.current();
    };
    window.document.addEventListener('mousedown', onDown, true);
    return () => window.document.removeEventListener('mousedown', onDown, true);
  }, []);

  const { left, top } = placeSelectionToolbar({
    x: box.x,
    top: box.y,
    bottom: box.y + box.height,
    pageWidth,
    toolbarWidth: size.width,
    toolbarHeight: size.height,
    canvasOffset: CANVAS_OFFSET,
  });

  return (
    <div
      ref={ref}
      role="toolbar"
      aria-label="Figure actions"
      className="absolute flex gap-0.5 rounded-full p-1 motion-popover origin-bottom"
      style={{
        left,
        top,
        zIndex: 999,
        background: 'var(--bg-popup)',
        border: '1px solid var(--pane-focus)',
        boxShadow: 'var(--shadow-popup)',
        visibility: size.width ? undefined : 'hidden',
      }}
    >
      <button type="button" className={BUTTON_CLASS} data-tooltip="Shift: choose the note" onClick={(e) => onAddToNote(e.shiftKey)}>
        Add to note
      </button>
      <button type="button" className={BUTTON_CLASS} onClick={onComment}>
        Comment
      </button>
      <button type="button" className={BUTTON_CLASS} onClick={onKeep}>
        Keep on page
      </button>
    </div>
  );
};

export default AreaActions;

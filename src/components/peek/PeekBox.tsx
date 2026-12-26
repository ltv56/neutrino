import React from 'react';
import { createPortal } from 'react-dom';
import { useExitFade } from '@/lib/useExitFade';

interface PeekBoxProps {
  boxRef: React.RefObject<HTMLDivElement | null>;
  children: React.ReactNode;
}

/** The frame of a quick preview. Whoever shows it also places it. */
const PeekBox: React.FC<PeekBoxProps> = ({ boxRef, children }) => {
  const exitFadeRef = useExitFade(boxRef);
  return createPortal(
    <div
      ref={exitFadeRef}
      role="region"
      aria-label="Quick preview"
      className="quote-peek peek motion-popover"
      // a click in the preview must not take the focus off the row or the note
      onMouseDown={(e) => e.preventDefault()}
    >
      {children}
    </div>,
    document.body
  );
};

export default PeekBox;

import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useExitFade } from '@/lib/useExitFade';

interface DialogProps {
  isOpen: boolean;
  onClose: () => void;
  ariaLabel?: string;
  dismissible?: boolean;
  zIndex?: number;
  className?: string;
  style?: React.CSSProperties;
  children: React.ReactNode;
}

// Open dialogs, newest last: Esc belongs to the top one only.
const openDialogs: symbol[] = [];

export const Dialog: React.FC<DialogProps> = ({
  isOpen,
  onClose,
  ariaLabel,
  dismissible = true,
  zIndex = 1200,
  className = '',
  style,
  children,
}) => {
  const exitFadeRef = useExitFade<HTMLDivElement>();

  // Read through a ref: a new onClose must not move this dialog to the top.
  const escapeRef = useRef<(() => void) | null>(null);
  escapeRef.current = dismissible ? onClose : null;

  useEffect(() => {
    if (!isOpen) return;
    const self = Symbol();
    openDialogs.push(self);
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && openDialogs.at(-1) === self && escapeRef.current) {
        e.preventDefault();
        escapeRef.current();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      openDialogs.splice(openDialogs.indexOf(self), 1);
    };
  }, [isOpen]);

  if (!isOpen) return null;

  return createPortal(
    <div
      ref={exitFadeRef}
      className="fixed inset-0 flex items-center justify-center p-4 motion-modal-backdrop"
      style={{
        backgroundColor: 'rgba(0, 0, 0, 0.52)',
        backdropFilter: 'blur(2px)',
        zIndex,
      }}
      onMouseDown={(e) => {
        if (dismissible && e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={ariaLabel}
        data-no-drag
        className={`rounded-xl shadow-2xl motion-modal-panel ${className}`}
        style={{
          backgroundColor: 'var(--bg-primary)',
          border: '1px solid var(--border)',
          ...style,
        }}
      >
        {children}
      </div>
    </div>,
    document.body
  );
};

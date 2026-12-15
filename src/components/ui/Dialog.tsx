import React, { useEffect } from 'react';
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

  useEffect(() => {
    if (!isOpen || !dismissible) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, dismissible, onClose]);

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

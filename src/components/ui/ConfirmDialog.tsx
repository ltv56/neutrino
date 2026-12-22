import React, { useEffect } from 'react';
import { X } from 'lucide-react';
import { Dialog } from './Dialog';

interface ConfirmDialogProps {
  isOpen: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
  onClose?: () => void;
  variant?: 'danger' | 'warning' | 'info';
  dismissible?: boolean;
  // Which button Enter hits when the dialog opens; pick the safe one.
  initialFocus?: 'confirm' | 'cancel';
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  isOpen,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  onConfirm,
  onCancel,
  onClose,
  variant = 'danger',
  dismissible = true,
  initialFocus = 'cancel',
}) => {
  const cancelButtonRef = React.useRef<HTMLButtonElement>(null);
  const confirmButtonRef = React.useRef<HTMLButtonElement>(null);

  // Handle Ctrl/Cmd+Enter confirm shortcut (Esc is handled by Dialog)
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        onConfirm();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onConfirm]);

  useEffect(() => {
    if (!isOpen) return;
    const target = initialFocus === 'confirm' ? confirmButtonRef : cancelButtonRef;
    // Small delay so the open animation starts first
    const timer = setTimeout(() => target.current?.focus(), 100);
    return () => clearTimeout(timer);
  }, [isOpen, initialFocus]);

  if (!isOpen) return null;

  const getColor = () => {
    switch (variant) {
      case 'danger':
        return 'var(--danger)';
      case 'warning':
        return 'var(--warning)';
      default:
        return 'var(--accent)';
    }
  };

  const getRingColor = () => {
    switch (variant) {
      case 'danger':
        return 'var(--danger-ring)';
      case 'warning':
        return 'var(--warning-ring)';
      default:
        return 'var(--accent-bg)';
    }
  };

  return (
    <Dialog
      isOpen={isOpen}
      // Esc and the backdrop mean "close" when the dialog has a way to close
      onClose={onClose ?? onCancel}
      ariaLabel={title}
      dismissible={dismissible}
      zIndex={9999}
      style={{ width: '440px', maxWidth: '90vw' }}
    >
      {/* Content */}
        <div className="px-5 py-4">
          <div className="flex items-start justify-between mb-2">
            <h3
              className="text-sm font-semibold"
              style={{ color: 'var(--fg-primary)' }}
            >
              {title}
            </h3>
            {onClose && (
              <button
                aria-label="Close"
                onClick={onClose}
                className="p-1 rounded hover:bg-[var(--bg-tertiary)] transition-colors -mt-1 -mr-1"
                style={{ color: 'var(--fg-tertiary)' }}
              >
                <X size={16} />
              </button>
            )}
          </div>
          <p
            className="break-words"
            style={{
              color: 'var(--fg-secondary)',
              lineHeight: '1.4',
              fontSize: '13px'
            }}
          >
            {message}
          </p>
        </div>

        {/* Actions */}
        <div
          className="px-5 py-3 flex items-center justify-end gap-2 border-t"
          style={{ borderColor: 'var(--border)' }}
        >
          <button
            ref={confirmButtonRef}
            onClick={onConfirm}
            className="px-3 py-1.5 rounded transition-colors"
            style={{
              color: 'white',
              backgroundColor: getColor(),
              border: 'none',
              outline: 'none',
              boxShadow: 'none',
              fontSize: '13px'
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.opacity = '0.85';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.opacity = '1';
            }}
            onFocus={(e) => {
              e.currentTarget.style.boxShadow = `0 0 0 2px ${getRingColor()}`;
            }}
            onBlur={(e) => {
              e.currentTarget.style.boxShadow = 'none';
            }}
          >
            {confirmLabel}
          </button>
          <button
            ref={cancelButtonRef}
            onClick={onCancel}
            className="px-3 py-1.5 rounded transition-colors"
            style={{
              color: 'var(--fg-primary)',
              backgroundColor: 'var(--bg-tertiary)',
              borderWidth: '1px',
              borderStyle: 'solid',
              borderColor: 'var(--border)',
              outline: 'none',
              boxShadow: 'none',
              fontSize: '13px'
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.backgroundColor = 'var(--bg-active)';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.backgroundColor = 'var(--bg-tertiary)';
            }}
            onFocus={(e) => {
              e.currentTarget.style.boxShadow = '0 0 0 2px var(--bg-active)';
            }}
            onBlur={(e) => {
              e.currentTarget.style.boxShadow = 'none';
            }}
          >
            {cancelLabel}
          </button>
        </div>
    </Dialog>
  );
};

export default ConfirmDialog;

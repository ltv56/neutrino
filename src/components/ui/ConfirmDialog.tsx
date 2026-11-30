import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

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

  // Handle keyboard shortcuts
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && dismissible) {
        e.preventDefault();
        onCancel();
      } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        onConfirm();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onConfirm, onCancel, dismissible]);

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

  const getBgColor = () => {
    switch (variant) {
      case 'danger':
        return 'var(--danger-bg)';
      case 'warning':
        return 'var(--warning-bg)';
      default:
        return 'var(--accent-bg)';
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

  const dialogContent = (
    <div
      className="fixed inset-0 flex items-center justify-center"
      style={{
        backgroundColor: 'rgba(0, 0, 0, 0.5)',
        animation: 'fadeIn 0.15s ease-out',
        zIndex: 9999,
      }}
      onClick={dismissible ? onCancel : undefined}
    >
      <style>{`
        @keyframes slideUp {
          from {
            opacity: 0;
            transform: translateY(10px);
          }
          to {
            opacity: 1;
            transform: translateY(0);
          }
        }
      `}</style>

      <div
        role="dialog"
        aria-modal="true"
        className="rounded-lg shadow-xl mx-4"
        style={{
          backgroundColor: 'var(--bg-secondary)',
          border: '1px solid var(--border)',
          animation: 'slideUp 0.2s cubic-bezier(0.16, 1, 0.3, 1)',
          width: '460px',
          maxWidth: '90vw',
        }}
        onClick={(e) => e.stopPropagation()}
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
      </div>
    </div>
  );

  return createPortal(dialogContent, document.body);
};

export default ConfirmDialog;

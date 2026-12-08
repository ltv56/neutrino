import React, { useEffect } from 'react';
import { X } from 'lucide-react';
import { StatusIcon } from './StatusIcon';

export type ToastType = 'success' | 'error' | 'info';

export interface ToastAction {
  label: string;
  onClick: () => void;
}

interface ToastProps {
  message: string;
  type?: ToastType;
  duration?: number;
  action?: ToastAction;
  onClose: () => void;
}

export const Toast: React.FC<ToastProps> = ({
  message,
  type = 'info',
  duration = 4000,
  action,
  onClose,
}) => {
  useEffect(() => {
    if (duration > 0) {
      const timer = setTimeout(onClose, duration);
      return () => clearTimeout(timer);
    }
  }, [duration, onClose]);

  return (
    <div
      className="flex items-center gap-3 px-3 py-2.5 rounded-lg shadow-lg"
      style={{
        backgroundColor: 'var(--bg-secondary)',
        border: '1px solid var(--border)',
        minWidth: '300px',
        maxWidth: '400px',
        animation: 'slideInRight 0.3s cubic-bezier(0.16, 1, 0.3, 1)',
      }}
    >
      <style>{`
        @keyframes slideInRight {
          from {
            transform: translateX(100%);
            opacity: 0;
          }
          to {
            transform: translateX(0);
            opacity: 1;
          }
        }

        @keyframes fadeOut {
          from {
            opacity: 1;
          }
          to {
            opacity: 0;
          }
        }
      `}</style>

      <StatusIcon kind={type} />

      <div className="flex-1 min-w-0">
        <p
          className="text-sm"
          style={{
            color: 'var(--fg-primary)',
            wordBreak: 'break-word',
          }}
        >
          {message}
        </p>
      </div>

      {action && (
        <button
          type="button"
          onClick={() => {
            action.onClick();
            onClose();
          }}
          className="px-2.5 py-1 rounded-md text-xs font-medium bg-[var(--bg-tertiary)] border border-[var(--border)] hover:bg-[var(--bg-active)] transition-colors flex-shrink-0"
          style={{ color: 'var(--fg-primary)' }}
        >
          {action.label}
        </button>
      )}

      <button
        type="button"
        aria-label="Dismiss notification"
        onClick={onClose}
        className="p-0.5 rounded hover:bg-[var(--bg-active)] transition-colors flex-shrink-0"
        style={{ color: 'var(--fg-secondary)' }}
      >
        <X size={16} />
      </button>
    </div>
  );
};

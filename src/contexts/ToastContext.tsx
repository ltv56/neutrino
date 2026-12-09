import React, { createContext, useContext, useState, useCallback, useEffect, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Toast, type ToastAction, type ToastType } from '@/components/ui/Toast';

interface ToastMessage {
  id: string;
  message: string;
  type: ToastType;
  duration?: number;
  action?: ToastAction;
}

interface ToastContextType {
  showToast: (message: string, type?: ToastType, duration?: number, action?: ToastAction) => void;
  success: (message: string, duration?: number, action?: ToastAction) => void;
  error: (message: string, duration?: number) => void;
  info: (message: string, duration?: number, action?: ToastAction) => void;
}

const ToastContext = createContext<ToastContextType | undefined>(undefined);

const MAX_VISIBLE_STACK = 3;

export const ToastProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [expanded, setExpanded] = useState(false);

  const showToast = useCallback(
    (message: string, type: ToastType = 'info', duration = 4000, action?: ToastAction) => {
      const id = Math.random().toString(36).substring(2, 9);
      setToasts((prev) => [...prev, { id, message, type, duration, action }]);
    },
    []
  );

  const removeToast = useCallback((id: string) => {
    setToasts((prev) => {
      const next = prev.filter((toast) => toast.id !== id);
      if (next.length === 0) setExpanded(false);
      return next;
    });
  }, []);

  const success = useCallback((message: string, duration = 4000, action?: ToastAction) => {
    showToast(message, 'success', duration, action);
  }, [showToast]);

  const error = useCallback((message: string, duration = 5000) => {
    showToast(message, 'error', duration);
  }, [showToast]);

  const info = useCallback((message: string, duration = 4000, action?: ToastAction) => {
    showToast(message, 'info', duration, action);
  }, [showToast]);

  useEffect(() => {
    const onAppToast = (e: Event) => {
      const detail = (e as CustomEvent<{ message: string; type?: ToastType; duration?: number }>).detail;
      if (detail?.message) {
        showToast(detail.message, detail.type ?? 'info', detail.duration);
      }
    };
    window.addEventListener('app:toast', onAppToast);
    return () => window.removeEventListener('app:toast', onAppToast);
  }, [showToast]);

  const total = toasts.length;

  return (
    <ToastContext.Provider value={{ showToast, success, error, info }}>
      {children}
      {createPortal(
        <div
          onMouseEnter={() => setExpanded(true)}
          onMouseLeave={() => setExpanded(false)}
          style={{
            position: 'fixed',
            // Above the reader's bottom toolbar, clear of panel headers at the top
            bottom: '72px',
            right: '16px',
            zIndex: 10000,
            width: '340px',
            height: expanded ? `${Math.max(1, total) * 60}px` : '56px',
            pointerEvents: total > 0 ? 'auto' : 'none',
            transition: 'height 260ms cubic-bezier(0.22, 1, 0.36, 1)',
          }}
        >
          {toasts.map((toast, idx) => {
            const indexFromFront = total - 1 - idx;
            const hidden = !expanded && indexFromFront >= MAX_VISIBLE_STACK;
            const translateY = expanded
              ? -(indexFromFront * 60)
              : -(indexFromFront * 10);
            const scale = expanded ? 1 : Math.max(0.86, 1 - indexFromFront * 0.05);
            const opacity = hidden ? 0 : expanded ? 1 : Math.max(0.65, 1 - indexFromFront * 0.14);

            return (
              <div
                key={toast.id}
                style={{
                  position: 'absolute',
                  bottom: 0,
                  right: 0,
                  width: '100%',
                  zIndex: 100 - indexFromFront,
                  transform: `translateY(${translateY}px) scale(${scale})`,
                  transformOrigin: 'bottom center',
                  opacity,
                  pointerEvents: hidden ? 'none' : 'auto',
                  transition:
                    'transform 280ms cubic-bezier(0.22, 1, 0.36, 1), opacity 220ms ease',
                }}
              >
                <Toast
                  message={toast.message}
                  type={toast.type}
                  duration={toast.duration}
                  paused={expanded}
                  action={toast.action}
                  onClose={() => removeToast(toast.id)}
                />
              </div>
            );
          })}
        </div>,
        document.body
      )}
    </ToastContext.Provider>
  );
};

// hook lives next to its provider on purpose
// eslint-disable-next-line react-refresh/only-export-components
export const useToast = () => {
  const context = useContext(ToastContext);
  if (!context) {
    throw new Error('useToast must be used within a ToastProvider');
  }
  return context;
};

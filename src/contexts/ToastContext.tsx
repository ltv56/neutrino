import React, { createContext, useContext, useState, useCallback, useEffect, type ReactNode } from 'react';
import { stackOffsets } from '@/lib/toastStack';
import { createPortal } from 'react-dom';
import { Toast, type ToastAction, type ToastType } from '@/components/ui/Toast';
import { useExitFade } from '@/lib/useExitFade';

interface ToastMessage {
  id: string;
  message: string;
  type: ToastType;
  duration?: number;
  action?: ToastAction | ToastAction[];
}

interface ToastContextType {
  showToast: (message: string, type?: ToastType, duration?: number, action?: ToastAction | ToastAction[]) => void;
  success: (message: string, duration?: number, action?: ToastAction | ToastAction[]) => void;
  error: (message: string, duration?: number) => void;
  info: (message: string, duration?: number, action?: ToastAction | ToastAction[]) => void;
}

const ToastContext = createContext<ToastContextType | undefined>(undefined);

const MAX_VISIBLE_STACK = 3;
const TOAST_HEIGHT = 48; // Toast's min height, used until one is measured
const STACK_GAP = 8;

// One slot of the stack; leaves a fading clone behind when its toast goes.
const ToastSlot: React.FC<{
  id: string;
  measure: (id: string, el: HTMLDivElement | null) => void;
  style: React.CSSProperties;
  children: ReactNode;
}> = ({ id, measure, style, children }) => {
  const exitFadeRef = useExitFade<HTMLDivElement>();
  // Stable: a new ref function on every render would run the exit fade each time.
  const setRef = useCallback(
    (el: HTMLDivElement | null) => {
      measure(id, el);
      return exitFadeRef(el);
    },
    [id, measure, exitFadeRef]
  );
  return (
    <div ref={setRef} style={style}>
      {children}
    </div>
  );
};

export const ToastProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [expanded, setExpanded] = useState(false);
  const [heights, setHeights] = useState<Record<string, number>>({});

  // A toast never changes after it appears, so one measurement is enough
  const measure = useCallback((id: string, el: HTMLDivElement | null) => {
    const height = el?.offsetHeight;
    if (height) setHeights((prev) => (prev[id] === height ? prev : { ...prev, [id]: height }));
  }, []);

  const showToast = useCallback(
    (message: string, type: ToastType = 'info', duration = 4000, action?: ToastAction | ToastAction[]) => {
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

  const success = useCallback((message: string, duration = 4000, action?: ToastAction | ToastAction[]) => {
    showToast(message, 'success', duration, action);
  }, [showToast]);

  const error = useCallback((message: string, duration = 5000) => {
    showToast(message, 'error', duration);
  }, [showToast]);

  const info = useCallback((message: string, duration = 4000, action?: ToastAction | ToastAction[]) => {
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
  const stack = stackOffsets(toasts.map((t) => heights[t.id] ?? TOAST_HEIGHT), STACK_GAP);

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
            width: '360px',
            height: expanded ? `${stack.height}px` : '56px',
            pointerEvents: total > 0 ? 'auto' : 'none',
            transition: 'height 260ms cubic-bezier(0.22, 1, 0.36, 1)',
          }}
        >
          {toasts.map((toast, idx) => {
            const indexFromFront = total - 1 - idx;
            const hidden = !expanded && indexFromFront >= MAX_VISIBLE_STACK;
            const translateY = expanded ? -stack.offsets[idx] : -(indexFromFront * 10);
            const scale = expanded ? 1 : Math.max(0.86, 1 - indexFromFront * 0.05);
            const opacity = hidden ? 0 : expanded ? 1 : Math.max(0.65, 1 - indexFromFront * 0.14);

            return (
              <ToastSlot
                key={toast.id}
                id={toast.id}
                measure={measure}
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
              </ToastSlot>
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

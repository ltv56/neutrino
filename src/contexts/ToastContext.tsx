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
  /** Gives back a function that takes the toast away. */
  showToast: (message: string, type?: ToastType, duration?: number, action?: ToastAction | ToastAction[]) => () => void;
  success: (message: string, duration?: number, action?: ToastAction | ToastAction[]) => void;
  error: (message: string, duration?: number) => void;
  info: (message: string, duration?: number, action?: ToastAction | ToastAction[]) => void;
}

const ToastContext = createContext<ToastContextType | undefined>(undefined);

const MAX_VISIBLE_STACK = 3;
const TOAST_HEIGHT = 36; // Toast's min height, used until one is measured
const STACK_GAP = 8;

interface Size {
  width: number;
  height: number;
}

// One toast of the stack; leaves a fading clone behind when it goes.
const ToastSlot: React.FC<{
  id: string;
  measure: (id: string, el: HTMLDivElement | null) => void;
  style: React.CSSProperties;
  boxStyle: React.CSSProperties;
  behind: boolean;
  children: ReactNode;
}> = ({ id, measure, style, boxStyle, behind, children }) => {
  const exitFadeRef = useExitFade<HTMLDivElement>();
  // Stable: a new ref function on every render would run the exit fade each time.
  const setRef = useCallback((el: HTMLDivElement | null) => exitFadeRef(el), [exitFadeRef]);
  const boxRef = useCallback((el: HTMLDivElement | null) => measure(id, el), [id, measure]);
  return (
    <div ref={setRef} className="absolute inset-x-0 bottom-0 flex justify-end" style={style}>
      {/* the strip under it keeps the pointer inside the open stack */}
      <div
        ref={boxRef}
        className={`relative flex after:absolute after:inset-x-0 after:top-full after:h-2 ${behind ? '[&>*]:flex-1 [&>*]:overflow-hidden [&>*>*]:invisible' : ''}`}
        style={boxStyle}
      >
        {children}
      </div>
    </div>
  );
};

export const ToastProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [expanded, setExpanded] = useState(false);
  const [sizes, setSizes] = useState<Record<string, Size>>({});

  // A toast never changes after it appears, and it first shows in front at its own size
  const measure = useCallback((id: string, el: HTMLDivElement | null) => {
    const width = el?.offsetWidth;
    const height = el?.offsetHeight;
    if (width && height) setSizes((prev) => (prev[id] ? prev : { ...prev, [id]: { width, height } }));
  }, []);

  const removeToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((toast) => toast.id !== id));
    // A removed toast fires no pointerout.
    setExpanded(false);
  }, []);

  const showToast = useCallback(
    (message: string, type: ToastType = 'info', duration = 4000, action?: ToastAction | ToastAction[]) => {
      const id = Math.random().toString(36).substring(2, 9);
      setToasts((prev) => [...prev, { id, message, type, duration, action }]);
      return () => removeToast(id);
    },
    [removeToast]
  );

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
  const stack = stackOffsets(toasts.map((t) => sizes[t.id]?.height ?? TOAST_HEIGHT), STACK_GAP);
  const front = sizes[toasts[total - 1]?.id];

  return (
    <ToastContext.Provider value={{ showToast, success, error, info }}>
      {children}
      {createPortal(
        <div
          className="pointer-events-none fixed right-4"
          // above the reader's bottom toolbar
          style={{ bottom: '72px', zIndex: 10000, width: 'min(480px, calc(100vw - 32px))' }}
          onPointerOver={() => setExpanded(true)}
          onPointerOut={() => setExpanded(false)}
        >
          {toasts.map((toast, idx) => {
            const indexFromFront = total - 1 - idx;
            const behind = !expanded && indexFromFront > 0;
            const hidden = !expanded && indexFromFront >= MAX_VISIBLE_STACK;
            const translateY = expanded ? -stack.offsets[idx] : -(indexFromFront * 10);
            const scale = expanded ? 1 : Math.max(0.86, 1 - indexFromFront * 0.05);
            const opacity = hidden ? 0 : expanded ? 1 : Math.max(0.65, 1 - indexFromFront * 0.14);

            return (
              <ToastSlot
                key={toast.id}
                id={toast.id}
                measure={measure}
                behind={behind}
                style={{
                  zIndex: 100 - indexFromFront,
                  transform: `translateY(${translateY}px) scale(${scale})`,
                  // the middle of the front toast, which hugs the right edge
                  transformOrigin: `calc(100% - ${(front?.width ?? 0) / 2}px) bottom`,
                  opacity,
                  transition:
                    'transform 280ms cubic-bezier(0.22, 1, 0.36, 1), opacity 220ms ease',
                }}
                // the ones behind take the front toast's size, so none sticks out
                boxStyle={{ ...(behind ? front : undefined), pointerEvents: hidden ? 'none' : 'auto' }}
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

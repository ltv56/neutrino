import React, { useEffect, useRef, useState } from 'react';
import { Check, CircleAlert, Info, Trash, X } from 'lucide-react';

export type ToastType = 'success' | 'error' | 'info' | 'trash';

export interface ToastAction {
  label: string;
  onClick: (toast: DOMRect) => void; // its box, so a follow-up popup can grow out of it
  inline?: boolean; // a link after the message instead of a button
}

interface ToastProps {
  message: string;
  type?: ToastType;
  duration?: number;
  paused?: boolean;
  action?: ToastAction | ToastAction[];
  onClose: () => void;
}

const SWIPE_DISMISS_PX = 80;

// Colour only where it carries meaning.
const ICONS: Record<ToastType, { Icon: typeof Check; color?: string }> = {
  success: { Icon: Check, color: 'var(--success)' },
  error: { Icon: CircleAlert, color: 'var(--danger)' },
  info: { Icon: Info, color: 'var(--info)' },
  trash: { Icon: Trash },
};

export const Toast: React.FC<ToastProps> = ({
  message,
  type = 'info',
  duration = 4000,
  paused = false,
  action,
  onClose,
}) => {
  const [dragX, setDragX] = useState(0);
  const [dragging, setDragging] = useState(false);
  const startXRef = useRef<number | null>(null);

  useEffect(() => {
    if (duration <= 0 || paused || dragging) return;
    const timer = setTimeout(onClose, duration);
    return () => clearTimeout(timer);
  }, [duration, paused, dragging, onClose]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    startXRef.current = e.clientX;
    setDragging(true);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (startXRef.current === null) return;
    const delta = e.clientX - startXRef.current;
    // Allow right-swipe freely, slight resistance on left pull
    setDragX(delta > 0 ? delta : delta * 0.2);
  };

  const handlePointerEnd = () => {
    if (startXRef.current === null) return;
    startXRef.current = null;
    setDragging(false);
    if (dragX >= SWIPE_DISMISS_PX) {
      onClose();
    } else {
      setDragX(0);
    }
  };

  const actions = [action ?? []].flat();
  const swipeOpacity = dragX > 0 ? Math.max(0.25, 1 - dragX / 180) : 1;

  const { Icon, color } = ICONS[type];
  const buttons = actions.filter((a) => !a.inline);

  const run = (item: ToastAction, from: Element): void => {
    item.onClick((from.closest('.motion-toast') ?? from).getBoundingClientRect());
    onClose();
  };
  const barButton = 'h-[26px] shrink-0 rounded-[5px] hover:bg-[var(--bg-popup-hover)] transition-colors';

  return (
    <div
      role={type === 'error' ? 'alert' : 'status'}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerEnd}
      onPointerCancel={handlePointerEnd}
      className={`pointer-events-auto flex min-h-9 max-w-[min(480px,calc(100vw-32px))] items-center rounded-lg motion-toast select-none text-[13px]`}
      style={{
        backgroundColor: 'var(--bg-popup)',
        border: '1px solid var(--pane-focus)',
        boxShadow: 'var(--shadow-popup)',
        color: 'var(--fg-primary)',
        cursor: dragging ? 'grabbing' : 'grab',
        transform: `translateX(${dragX}px)`,
        opacity: swipeOpacity,
        transition: dragging
          ? 'none'
          : 'transform 240ms cubic-bezier(0.22, 1, 0.36, 1), opacity 200ms ease',
      }}
    >
      <Icon size={15} strokeWidth={1.75} aria-hidden="true" className="ml-3.5 mr-2 shrink-0 -translate-y-px" style={{ color }} />
      <p className="min-w-0 py-1.5 pr-3 leading-snug" style={{ wordBreak: 'break-word' }}>
        {message}
        {actions.filter((a) => a.inline).map((item) => (
          <button
            key={item.label}
            type="button"
            onClick={(e) => run(item, e.currentTarget)}
            className="ml-1 underline underline-offset-2 cursor-pointer text-[var(--link-text)]"
          >
            {item.label}
          </button>
        ))}
      </p>
      {buttons.map((item) => (
        <button key={item.label} type="button" onClick={(e) => run(item, e.currentTarget)} className={`${barButton} px-2 font-semibold`}
          // lifted towards the text colour so it reads on the popup in both themes
          style={{ color: 'color-mix(in srgb, var(--accent-glyph) 80%, var(--fg-primary))' }}
        >
          {item.label}
        </button>
      ))}
      <button type="button" aria-label="Dismiss notification" onClick={onClose} className={`${barButton} ml-0.5 mr-1 grid w-[26px] place-items-center`} style={{ color: 'var(--fg-secondary)' }}>
        <X size={15} strokeWidth={1.75} className="-translate-y-px" />
      </button>
    </div>
  );
};

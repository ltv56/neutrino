import React, { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { StatusIcon } from './StatusIcon';

export type ToastType = 'success' | 'error' | 'info';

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

  return (
    <div
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerEnd}
      onPointerCancel={handlePointerEnd}
      className="flex min-h-12 items-center gap-2.5 px-3 py-2.5 rounded-lg motion-toast select-none"
      style={{
        backgroundColor: 'var(--bg-popup)',
        border: '1px solid var(--pane-focus)',
        boxShadow: 'var(--shadow-popup)',
        width: '100%',
        cursor: dragging ? 'grabbing' : 'grab',
        transform: `translateX(${dragX}px)`,
        opacity: swipeOpacity,
        transition: dragging
          ? 'none'
          : 'transform 240ms cubic-bezier(0.22, 1, 0.36, 1), opacity 200ms ease',
      }}
    >
      <StatusIcon kind={type} />

      <div className="flex-1 min-w-0">
        <p
          className="text-[13px] leading-snug"
          style={{
            color: 'var(--fg-primary)',
            wordBreak: 'break-word',
          }}
        >
          {message}
          {actions.filter((a) => a.inline).map((item) => (
            <button
              key={item.label}
              type="button"
              onClick={(e) => {
                item.onClick((e.currentTarget.closest('.motion-toast') ?? e.currentTarget).getBoundingClientRect());
                onClose();
              }}
              className="ml-1 underline underline-offset-2 cursor-pointer text-[var(--link-text)]"
            >
              {item.label}
            </button>
          ))}
        </p>
      </div>

      {actions.filter((a) => !a.inline).map((item) => (
        <button
          key={item.label}
          type="button"
          onClick={(e) => {
            item.onClick((e.currentTarget.closest('.motion-toast') ?? e.currentTarget).getBoundingClientRect());
            onClose();
          }}
          className="px-2.5 py-1 rounded-md text-xs font-medium bg-[var(--bg-popup-hover)] border border-[var(--pane-focus)] hover:brightness-110 transition-colors flex-shrink-0"
          style={{ color: 'var(--fg-primary)' }}
        >
          {item.label}
        </button>
      ))}

      <button
        type="button"
        aria-label="Dismiss notification"
        onClick={onClose}
        className="p-0.5 rounded hover:bg-[var(--bg-active)] transition-colors flex-shrink-0"
        style={{ color: 'var(--fg-secondary)' }}
      >
        <X size={15} strokeWidth={1.75} />
      </button>
    </div>
  );
};

import React, { type ReactNode, type RefObject } from 'react';
import { X, Minus, History, Plus, ExternalLink } from 'lucide-react';
import Tooltip from '@/components/common/Tooltip';
import { FOCUS_RING_CLASS } from '@/constants/sidebar';
import { getCurrentWindow, getAllWindows } from '@tauri-apps/api/window';

interface FloatingNoteTitleBarProps {
  showRecentMenu: boolean;
  setShowRecentMenu: (show: boolean) => void;
  recentButtonRef: RefObject<HTMLButtonElement | null>;
  children?: ReactNode;
}

const ICON_BTN = `flex h-7 w-7 items-center justify-center rounded-md text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-tertiary)] hover:text-[var(--fg-primary)] ${FOCUS_RING_CLASS}`;

export const FloatingNoteTitleBar: React.FC<FloatingNoteTitleBarProps> = ({
  showRecentMenu,
  setShowRecentMenu,
  recentButtonRef,
  children,
}) => {
  const handleNewNote = () => {
    window.dispatchEvent(new CustomEvent('floating-note-new'));
  };

  const handleOpenMainApp = async () => {
    try {
      const windows = await getAllWindows();
      const mainWindow = windows.find((w) => w.label === 'main');
      if (mainWindow) {
        await mainWindow.unminimize();
        await mainWindow.show();
        await mainWindow.setFocus();
      }
    } catch (error) {
      console.error('Failed to open main app:', error);
    }
  };

  const handleMinimize = async () => {
    const window = getCurrentWindow();
    await window.minimize();
  };

  const handleClose = async () => {
    const window = getCurrentWindow();
    await window.hide();
  };

  return (
    <div
      data-tauri-drag-region
      className="flex h-9 shrink-0 items-center justify-between px-2.5 select-none"
      style={{
        backgroundColor: 'var(--bg-secondary)',
        borderBottom: '1px solid var(--border-light)',
      }}
    >
      <div className="flex items-center gap-2">
        <img
          src="/neutrino.png"
          alt="Neutrino"
          className="w-4 h-4 shrink-0 object-contain"
        />
        <Tooltip content="Open main app" placement="bottom">
          <button
            type="button"
            onClick={handleOpenMainApp}
            className={`flex items-center gap-1 rounded px-1 py-0.5 text-xs font-medium text-[var(--fg-secondary)] hover:text-[var(--fg-primary)] transition-colors ${FOCUS_RING_CLASS}`}
          >
            <span>Quick Capture</span>
            <ExternalLink size={11} strokeWidth={1.75} className="opacity-65" />
          </button>
        </Tooltip>
      </div>

      <div className="flex items-center gap-0.5">
        <Tooltip content="New note" placement="bottom">
          <button type="button" aria-label="New note" onClick={handleNewNote} className={ICON_BTN}>
            <Plus size={14} strokeWidth={1.75} />
          </button>
        </Tooltip>

        <div className="relative">
          <Tooltip content="Recent drafts" placement="bottom">
            <button
              type="button"
              aria-label="Recent drafts"
              ref={recentButtonRef}
              onClick={() => setShowRecentMenu(!showRecentMenu)}
              className={ICON_BTN}
            >
              <History size={14} strokeWidth={1.75} />
            </button>
          </Tooltip>
          {children}
        </div>

        <div className="mx-1 h-3.5 w-px" style={{ backgroundColor: 'var(--border)' }} />

        <Tooltip content="Minimize" placement="bottom">
          <button type="button" aria-label="Minimize" onClick={handleMinimize} className={ICON_BTN}>
            <Minus size={14} strokeWidth={1.75} />
          </button>
        </Tooltip>

        <Tooltip content="Hide (Ctrl+Shift+F)" placement="bottom-left">
          <button
            type="button"
            aria-label="Close"
            onClick={handleClose}
            className={`flex h-7 w-7 items-center justify-center rounded-md text-[var(--fg-secondary)] transition-colors hover:bg-[var(--danger-bg)] hover:text-[var(--danger)] ${FOCUS_RING_CLASS}`}
          >
            <X size={14} strokeWidth={1.75} />
          </button>
        </Tooltip>
      </div>
    </div>
  );
};

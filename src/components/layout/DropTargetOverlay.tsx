import React from 'react';
import { createPortal } from 'react-dom';
import { FileUp, LibraryBig } from 'lucide-react';
import { useExitFade } from '@/lib/useExitFade';
import type { DropTarget } from '@/lib/dropImport';

interface DropTargetOverlayProps {
  visible: boolean;
  sessionTitle?: string;
  activeTarget: DropTarget;
  libraryZoneRef: React.RefObject<HTMLDivElement | null>;
}

export const DropTargetOverlay: React.FC<DropTargetOverlayProps> = ({
  visible,
  sessionTitle,
  activeTarget,
  libraryZoneRef,
}) => {
  const exitRef = useExitFade<HTMLDivElement>();

  if (!visible) return null;

  const sessionActive = Boolean(sessionTitle) && activeTarget === 'session';
  const libraryActive = !sessionTitle || activeTarget === 'library';

  const zoneStyle = (active: boolean): React.CSSProperties => ({
    backgroundColor: active
      ? 'color-mix(in srgb, var(--accent-glyph) 7%, var(--bg-primary))'
      : 'var(--bg-primary)',
    border: active ? '1.5px solid var(--accent-glyph)' : '1px solid var(--border)',
    opacity: active ? 1 : 0.76,
    transform: active ? 'scale(1.01)' : 'scale(1)',
    boxShadow: active
      ? '0 14px 34px rgba(0, 0, 0, 0.28)'
      : '0 8px 22px rgba(0, 0, 0, 0.2)',
  });

  return createPortal(
    <div
      ref={exitRef}
      className="fixed inset-0 flex items-center justify-center pointer-events-none drop-overlay-enter"
      style={{
        zIndex: 9500,
        backgroundColor: 'rgba(0, 0, 0, 0.36)',
        backdropFilter: 'blur(2px)',
      }}
      aria-live="polite"
    >
      <div className="w-full max-w-sm px-4 flex flex-col gap-2.5 drop-overlay-card-enter">
        {sessionTitle && (
          <div
            className="rounded-xl px-5 py-6 text-center transition-[background-color,border-color,opacity,transform,box-shadow] duration-150 ease-out motion-reduce:transition-none"
            style={zoneStyle(sessionActive)}
          >
            <div
              className="mx-auto mb-2.5 w-9 h-9 rounded-lg flex items-center justify-center transition-colors duration-150 ease-out"
              style={{
                backgroundColor: sessionActive ? 'var(--accent-bg)' : 'var(--bg-secondary)',
                color: sessionActive ? 'var(--accent-glyph)' : 'var(--fg-secondary)',
              }}
            >
              <FileUp size={18} strokeWidth={1.75} />
            </div>
            <p className="text-sm font-semibold truncate" style={{ color: 'var(--fg-primary)' }}>
              Add to &ldquo;{sessionTitle}&rdquo;
            </p>
            <p className="text-xs mt-1" style={{ color: 'var(--fg-secondary)' }}>
              Drop PDF files anywhere — also saved to Library
            </p>
          </div>
        )}

        <div
          ref={libraryZoneRef}
          className="rounded-xl px-4 py-3.5 flex items-center gap-3 transition-[background-color,border-color,opacity,transform,box-shadow] duration-150 ease-out motion-reduce:transition-none"
          style={zoneStyle(libraryActive)}
        >
          <div
            className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 transition-colors duration-150 ease-out"
            style={{
              backgroundColor: libraryActive ? 'var(--accent-bg)' : 'var(--bg-secondary)',
              color: libraryActive ? 'var(--accent-glyph)' : 'var(--fg-secondary)',
            }}
          >
            <LibraryBig size={16} strokeWidth={1.75} />
          </div>
          <div className="min-w-0">
            <p className="text-[13px] font-medium" style={{ color: 'var(--fg-primary)' }}>
              {sessionTitle ? 'Library only' : 'Import to Library'}
            </p>
            <p className="text-[11px]" style={{ color: 'var(--fg-tertiary)' }}>
              {sessionTitle
                ? 'Drop here to save without adding to this session'
                : 'Drop PDF files anywhere to add them to your library'}
            </p>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};

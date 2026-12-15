import React, { useState } from 'react';
import { Clipboard, Code2, Link2, X, ChevronDown, ChevronUp } from 'lucide-react';
import type { ClipboardContent } from '@/types';

interface SmartCaptureCardProps {
  clipboardData: ClipboardContent;
  onInsert: () => void;
  onDismiss: () => void;
  isDismissing?: boolean;
  onExpand?: () => void;
  onCollapse?: () => void;
}

const SmartCaptureCard: React.FC<SmartCaptureCardProps> = ({
  clipboardData,
  onInsert,
  onDismiss,
  isDismissing = false,
  onExpand,
  onCollapse,
}) => {
  const [isExpanded, setIsExpanded] = useState(false);
  const [isHovered, setIsHovered] = useState(false);

  const { content, content_type, context, timestamp } = clipboardData;
  const sourceName = context?.app_name ? context.app_name.replace(/\.exe$/i, '') : null;
  const canExpand = content.length > 90 || content.includes('\n');

  const handleToggleExpand = () => {
    const next = !isExpanded;
    setIsExpanded(next);
    if (next) onExpand?.();
    else onCollapse?.();
  };

  const handleMouseEnter = () => {
    setIsHovered(true);
    onExpand?.();
  };

  const handleMouseLeave = () => {
    setIsHovered(false);
    if (!isExpanded) onCollapse?.();
  };

  const renderIcon = () => {
    if (content_type === 'Code') return <Code2 size={14} strokeWidth={1.75} />;
    if (content_type === 'Url') return <Link2 size={14} strokeWidth={1.75} />;
    return <Clipboard size={14} strokeWidth={1.75} />;
  };

  return (
    <div
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      className="absolute bottom-4 right-4 w-[320px] max-w-[calc(100%-32px)] z-[1000] motion-toast"
      style={{
        opacity: isDismissing ? 0 : 1,
        transform: isDismissing ? 'translateY(8px) scale(0.98)' : 'translateY(0) scale(1)',
        transition: 'opacity 180ms ease, transform 200ms cubic-bezier(0.22, 1, 0.36, 1)',
      }}
    >
      <div
        className="relative rounded-xl overflow-hidden"
        style={{
          backgroundColor: 'var(--bg-secondary)',
          border: '1px solid var(--pane-focus)',
          boxShadow: '0 10px 28px rgba(0, 0, 0, 0.36)',
        }}
      >
        {/* Auto-dismiss countdown bar (pauses while hovered or expanded) */}
        <div
          className="h-[2px] w-full overflow-hidden"
          style={{ backgroundColor: 'var(--border-light)' }}
        >
          <div
            key={timestamp}
            className="h-full origin-left"
            style={{
              backgroundColor: 'var(--accent-glyph)',
              opacity: 0.8,
              animation: 'smartCaptureCountdown 6s linear forwards',
              animationPlayState: isHovered || isExpanded ? 'paused' : 'running',
            }}
          />
        </div>

        {/* Compact primary row */}
        <div className="flex items-center gap-2.5 px-3 py-2.5">
          <span
            className="w-7 h-7 rounded-md flex items-center justify-center shrink-0"
            style={{
              backgroundColor: 'var(--bg-tertiary)',
              color: 'var(--fg-secondary)',
            }}
          >
            {renderIcon()}
          </span>

          <div className="flex-1 min-w-0">
            <div className="truncate text-[11.5px]" style={{ color: 'var(--fg-secondary)' }}>
              {sourceName ? (
                <>
                  Copied from{' '}
                  <span className="font-medium" style={{ color: 'var(--fg-primary)' }}>
                    {sourceName}
                  </span>
                </>
              ) : (
                <span className="font-medium" style={{ color: 'var(--fg-primary)' }}>
                  Clipboard
                </span>
              )}
            </div>
            <div className="truncate text-[11px] mt-0.5" style={{ color: 'var(--fg-tertiary)' }}>
              {content.replace(/\s+/g, ' ').trim()}
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {canExpand && (
              <button
                type="button"
                aria-label={isExpanded ? 'Collapse preview' : 'Expand preview'}
                onClick={handleToggleExpand}
                className="w-6 h-6 rounded-md flex items-center justify-center transition-colors hover:bg-[var(--bg-active)]"
                style={{ color: 'var(--fg-tertiary)' }}
                data-tooltip={isExpanded ? 'Collapse' : 'Preview'}
              >
                {isExpanded ? <ChevronUp size={13} strokeWidth={1.75} /> : <ChevronDown size={13} strokeWidth={1.75} />}
              </button>
            )}
            <button
              type="button"
              onClick={onInsert}
              className="h-6 px-2.5 rounded-md text-[11px] font-medium transition-colors bg-[var(--bg-tertiary)] border border-[var(--border)] hover:bg-[var(--bg-active)]"
              style={{ color: 'var(--fg-primary)' }}
            >
              Insert
            </button>
            <button
              type="button"
              aria-label="Dismiss"
              onClick={onDismiss}
              className="w-6 h-6 rounded-md flex items-center justify-center transition-colors hover:bg-[var(--bg-active)]"
              style={{ color: 'var(--fg-tertiary)' }}
              data-tooltip="Dismiss"
            >
              <X size={13} strokeWidth={1.75} />
            </button>
          </div>
        </div>

        {/* Optional expanded preview */}
        {isExpanded && (
          <div
            className="px-3 pb-3 pt-2 max-h-40 overflow-y-auto text-[11.5px] leading-relaxed whitespace-pre-wrap break-words"
            style={{
              borderTop: '1px solid var(--border-light)',
              backgroundColor: 'var(--bg-primary)',
              color: 'var(--fg-secondary)',
              fontFamily: content_type === 'Code' ? 'ui-monospace, SFMono-Regular, Menlo, monospace' : 'inherit',
            }}
          >
            {content}
          </div>
        )}
      </div>
    </div>
  );
};

export default SmartCaptureCard;

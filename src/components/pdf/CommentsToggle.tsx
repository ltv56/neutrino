import React from 'react';
import { MessageSquare } from 'lucide-react';

interface CommentsToggleProps {
  open: boolean;
  count: number;
  onToggle: () => void;
}

const CommentsToggle: React.FC<CommentsToggleProps> = ({ open, count, onToggle }) => (
  <button
    type="button"
    onClick={onToggle}
    title={open ? 'Hide comments' : 'Show comments'}
    aria-label={open ? 'Hide comments' : 'Show comments'}
    aria-pressed={open}
    className="absolute top-3 right-4 z-20 grid place-items-center cursor-pointer transition-colors"
    style={{
      width: 32,
      height: 32,
      borderRadius: '50%',
      border: '1px solid var(--border)',
      background: open ? 'var(--bg-active)' : 'var(--bg-secondary)',
      color: open ? 'var(--info-text)' : 'var(--fg-secondary)',
    }}
  >
    <MessageSquare size={15} />
    {count > 0 && (
      <span
        aria-hidden
        style={{
          position: 'absolute',
          top: -4,
          right: -4,
          minWidth: 16,
          height: 16,
          padding: '0 4px',
          borderRadius: 8,
          background: 'var(--info)',
          color: '#0b1220',
          fontSize: 10,
          fontWeight: 600,
          lineHeight: '16px',
          textAlign: 'center',
          fontVariantNumeric: 'tabular-nums',
        }}
      >
        {count}
      </span>
    )}
  </button>
);

export default CommentsToggle;

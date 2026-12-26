import React from 'react';
import { splitMatchSegments } from '@/lib/commandPalette';

interface CommandItemProps {
  icon: React.ReactNode;
  title: string;
  subtitle?: string;
  highlightQuery?: string;
  isSelected: boolean;
  onClick: () => void;
  // What the quick preview shows, see PeekHost
  peek?: string;
}

const renderHighlighted = (text: string, query?: string): React.ReactNode => {
  if (!query || !query.trim()) return text;
  const segments = splitMatchSegments(text, query);
  return segments.map((seg, i) =>
    seg.match ? (
      <strong key={i} className="font-semibold" style={{ color: 'var(--accent-glyph)' }}>
        {seg.text}
      </strong>
    ) : (
      <React.Fragment key={i}>{seg.text}</React.Fragment>
    )
  );
};

export const CommandItem: React.FC<CommandItemProps> = ({
  icon,
  title,
  subtitle,
  highlightQuery,
  isSelected,
  onClick,
  peek,
}) => {
  return (
    <div
      onClick={onClick}
      data-peek={peek}
      data-peek-selected={(peek && isSelected) || undefined}
      className="flex items-center gap-3 px-4 cursor-pointer transition-colors"
      style={{
        backgroundColor: isSelected ? 'var(--bg-active)' : 'transparent',
        paddingTop: subtitle ? '7px' : '12px',
        paddingBottom: subtitle ? '7px' : '12px',
      }}
    >
      <div className="flex-shrink-0" style={{ color: 'var(--fg-secondary)' }}>
        {icon}
      </div>
      <div className="flex-1 min-w-0">
        <div className="text-sm font-medium truncate" style={{ color: 'var(--fg-primary)' }}>
          {renderHighlighted(title, highlightQuery)}
        </div>
        {subtitle && (
          <div className="text-xs truncate mt-0.5" style={{ color: 'var(--fg-secondary)' }}>
            {renderHighlighted(subtitle, highlightQuery)}
          </div>
        )}
      </div>
      <kbd
        className="px-1.5 py-0.5 rounded text-xs font-medium"
        style={{
          backgroundColor: 'var(--bg-secondary)',
          border: '1px solid var(--border)',
          color: 'var(--fg-secondary)',
          opacity: isSelected ? 1 : 0,
        }}
      >
        ↵
      </kbd>
    </div>
  );
};

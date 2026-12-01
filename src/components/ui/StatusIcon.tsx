import React from 'react';

export type StatusKind = 'success' | 'error' | 'info' | 'warning';

interface StatusIconProps {
  kind: StatusKind;
  size?: 'sm' | 'md';
}

const GLYPHS: Record<StatusKind, { color: string; path: string }> = {
  success: { color: 'var(--success)', path: 'm8 12.5 2.7 2.7L16 9.8' },
  error: { color: 'var(--danger)', path: 'm15 9-6 6m0-6 6 6' },
  info: { color: 'var(--info)', path: 'M12 16.5V11M12 7.5h.01' },
  warning: { color: 'var(--warning)', path: 'M12 10v3.5M12 17h.01' },
};

const TRIANGLE = 'M10.27 3.5a2 2 0 0 1 3.46 0l8.2 14.2a2 2 0 0 1-1.73 3H3.8a2 2 0 0 1-1.73-3z';

const SIZES = { sm: 14, md: 17 };

// solid shape, glyph cut out in the surface colour
export const StatusIcon: React.FC<StatusIconProps> = ({ kind, size = 'md' }) => {
  const { color, path } = GLYPHS[kind];
  return (
    <svg
      aria-hidden="true"
      className="shrink-0"
      width={SIZES[size]}
      height={SIZES[size]}
      viewBox="0 0 24 24"
      fill="none"
      stroke="var(--status-glyph)"
      strokeWidth={2.6}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {kind === 'warning' ? (
        <path d={TRIANGLE} fill={color} stroke="none" />
      ) : (
        <circle cx="12" cy="12" r="11" fill={color} stroke="none" />
      )}
      <path d={path} />
    </svg>
  );
};

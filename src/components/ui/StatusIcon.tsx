import React from 'react';
import { CircleAlert, CircleCheck, Info, TriangleAlert, type LucideIcon } from 'lucide-react';

export type StatusKind = 'success' | 'error' | 'info' | 'warning';

interface StatusIconProps {
  kind: StatusKind;
  size?: 'sm' | 'md';
}

const ICONS: Record<StatusKind, { icon: LucideIcon; color: string }> = {
  success: { icon: CircleCheck, color: 'var(--success)' },
  error: { icon: CircleAlert, color: 'var(--danger)' },
  info: { icon: Info, color: 'var(--info)' },
  warning: { icon: TriangleAlert, color: 'var(--warning)' },
};

const SIZES = { sm: { box: 20, icon: 12 }, md: { box: 24, icon: 15 } };

// Outline icon in a tinted chip, so colour only sits in one small square.
export const StatusIcon: React.FC<StatusIconProps> = ({ kind, size = 'md' }) => {
  const { icon: Icon, color } = ICONS[kind];
  const { box, icon } = SIZES[size];
  return (
    <span
      aria-hidden="true"
      className="inline-grid shrink-0 place-items-center rounded-md"
      style={{
        width: box,
        height: box,
        backgroundColor: `color-mix(in srgb, ${color} 16%, transparent)`,
        color,
      }}
    >
      <Icon size={icon} strokeWidth={2.2} />
    </span>
  );
};

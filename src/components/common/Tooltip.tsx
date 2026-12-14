import React from 'react';
import type { TooltipPlacement } from '@/lib/tooltipPosition';

interface TooltipProps {
  content: string;
  children: React.ReactNode;
  delay?: number;
  placement?: TooltipPlacement;
  fullHeight?: boolean;
  fullWidth?: boolean;
}

/** Wraps a child that cannot take data-tooltip itself; see tooltipLayer. */
const Tooltip: React.FC<TooltipProps> = ({ content, children, delay, placement, fullHeight = false, fullWidth = false }) => (
  <span
    data-tooltip={content}
    data-tooltip-delay={delay}
    data-tooltip-placement={placement}
    style={{
      display: fullWidth ? 'flex' : 'inline-flex',
      width: fullWidth ? '100%' : 'auto',
      height: fullHeight ? '100%' : 'auto',
      verticalAlign: 'middle',
    }}
  >
    {children}
  </span>
);

export default Tooltip;

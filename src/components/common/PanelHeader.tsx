import React from 'react';
import { X } from 'lucide-react';
import { SIDEBAR_ICON_BUTTON_CLASS } from '@/constants/sidebar';

interface PanelHeaderProps {
  closeLabel: string;
  onClose: () => void;
  /** Under the page the panel is short, so its header is lower and has no line. */
  isCompact?: boolean;
  children: React.ReactNode;
}

const PanelHeader: React.FC<PanelHeaderProps> = ({ closeLabel, onClose, isCompact = false, children }) => (
  <div
    className={`@container flex flex-shrink-0 items-center justify-between gap-2 px-2 ${isCompact ? 'h-9 pt-1' : 'h-10'}`}
    style={isCompact ? undefined : { borderBottom: '1px solid var(--border)' }}
  >
    {children}
    <button type="button" aria-label={closeLabel} onClick={onClose} className={SIDEBAR_ICON_BUTTON_CLASS}>
      <X size={14} />
    </button>
  </div>
);

export default PanelHeader;

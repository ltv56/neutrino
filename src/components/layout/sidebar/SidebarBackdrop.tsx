import React from 'react';
import { useExitFade } from '@/lib/useExitFade';

interface SidebarBackdropProps {
  onClick?: (e: React.MouseEvent) => void;
}

const SidebarBackdrop: React.FC<SidebarBackdropProps> = ({ onClick }) => {
  const exitRef = useExitFade<HTMLDivElement>();

  return (
    <div
      ref={exitRef}
      className="fixed inset-0 motion-fade"
      style={{
        top: 'var(--titlebar-height)',
        // Light dim only: the reader stays readable while the sidebar peeks
        backgroundColor: 'rgba(0, 0, 0, 0.12)',
        zIndex: 99,
      }}
      onClick={onClick}
    />
  );
};

export default SidebarBackdrop;

import React from 'react';

interface SidebarBackdropProps {
  onClick?: (e: React.MouseEvent) => void;
}

const SidebarBackdrop: React.FC<SidebarBackdropProps> = ({ onClick }) => {
  return (
    <div
      className="fixed inset-0"
      style={{
        top: 'var(--titlebar-height)',
        // Light dim only: the reader stays readable while the sidebar peeks
        backgroundColor: 'rgba(0, 0, 0, 0.12)',
        zIndex: 99,
        animation: 'fadeIn 0.2s ease-out',
      }}
      onClick={onClick}
    />
  );
};

export default SidebarBackdrop;

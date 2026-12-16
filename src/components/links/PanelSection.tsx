import React, { useState, useDeferredValue } from 'react';
import SidebarGroupHeader from '@/components/layout/sidebar/SidebarGroupHeader';

interface PanelSectionProps {
  title: string;
  count: number;
  // Secondary sections start folded so the panel stays quiet.
  defaultCollapsed?: boolean;
  children: React.ReactNode;
}

// Same collapsible group header as the sidebar, so both panels read as one system.
const PanelSection: React.FC<PanelSectionProps> = ({ title, count, defaultCollapsed = false, children }) => {
  const [collapsed, setCollapsed] = useState(defaultCollapsed);
  const rowsHidden = useDeferredValue(collapsed);

  // An empty section is noise in a panel meant to keep the reader focused.
  if (count === 0) return null;

  return (
    <section aria-label={title} className="pb-2">
      <SidebarGroupHeader title={title} count={count} collapsed={collapsed} background="var(--bg-panel)" onToggle={() => setCollapsed(!collapsed)} />
      {!rowsHidden && <div className="flex flex-col gap-px motion-fade">{children}</div>}
    </section>
  );
};

export default PanelSection;

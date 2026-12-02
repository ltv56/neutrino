import React, { useState } from 'react';
import SidebarGroupHeader from '@/components/layout/sidebar/SidebarGroupHeader';

interface PanelSectionProps {
  title: string;
  count: number;
  // One muted line shown instead of the items when count is 0.
  emptyText: string;
  loading?: boolean;
  children: React.ReactNode;
}

// Same collapsible group header as the sidebar, so both panels read as one system.
const PanelSection: React.FC<PanelSectionProps> = ({ title, count, emptyText, loading = false, children }) => {
  const [collapsed, setCollapsed] = useState(false);

  return (
    <section aria-label={title} className="pb-2">
      <SidebarGroupHeader title={title} count={count} collapsed={collapsed} onToggle={() => setCollapsed(!collapsed)} />
      {!collapsed &&
        (count > 0 ? (
          <div className="flex flex-col gap-px">{children}</div>
        ) : (
          <p className="px-3.5 py-1 text-xs" style={{ color: 'var(--fg-tertiary)' }}>
            {loading ? 'Loading…' : emptyText}
          </p>
        ))}
    </section>
  );
};

export default PanelSection;

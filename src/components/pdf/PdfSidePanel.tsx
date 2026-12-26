import React from 'react';
import PanelHeader from '@/components/common/PanelHeader';
import SidePanelFrame from '@/components/common/SidePanelFrame';
import LinksPanel from '@/components/links/LinksPanel';
import CrossReferencesPanel from '@/components/research/CrossReferencesPanel';
import { FOCUS_RING_CLASS } from '@/constants/sidebar';
import type { SidePanel } from '@/hooks/useSidePanel';
import { moveMenuFocus } from '@/lib/menuKeys';
import { PANEL_MAX_WIDTH, PANEL_MIN_WIDTH, PANEL_TABS, type PanelTab } from '@/lib/sidePanel';
import { DockShell } from './DockFrame';

interface PdfSidePanelProps {
  documentId: string;
  panel: SidePanel;
  isOpen: boolean;
  /** Beside the page, or under it. */
  place: 'side' | 'dock';
  counts: Record<PanelTab, number>;
  highlightList: React.ReactNode;
  /** Under the links to notes. */
  citedHere: React.ReactNode;
}

const TAB_NAMES: Record<PanelTab, string> = { highlights: 'Highlights', links: 'Links' };
// The sections in it paint their headers with the color of the panel, and a dock is a card
const DOCK_SURFACE = { '--bg-panel': 'var(--bg-card)' } as React.CSSProperties;

const openNoteBeside = (noteId: string, title: string): void => {
  window.dispatchEvent(new CustomEvent('open-note-split-view', { detail: { noteId, title } }));
};
const openDocumentBeside = (documentId: string, title: string): void => {
  window.dispatchEvent(new CustomEvent('open-document-split-view', { detail: { documentId, title } }));
};

/** What belongs to the whole paper: its highlights and its links. */
const PdfSidePanel: React.FC<PdfSidePanelProps> = ({ documentId, panel, isOpen, place, counts, highlightList, citedHere }) => {
  const isDock = place === 'dock';
  const header = (
    <PanelHeader closeLabel="Close side panel" onClose={() => panel.update({ isOpen: false })} isCompact={isDock}>
      <div role="tablist" aria-label="Side panel" className="flex min-w-0 gap-0.5" onKeyDown={(e) => moveMenuFocus(e, '[role="tab"]', 'row')}>
        {PANEL_TABS.map((tab) => {
          const isSelected = tab === panel.tab;
          return (
            <button
              key={tab}
              type="button"
              role="tab"
              aria-selected={isSelected}
              tabIndex={isSelected ? 0 : -1}
              onClick={() => panel.update({ tab })}
              className={`h-7 whitespace-nowrap rounded-md px-2 text-xs transition-colors ${
                isSelected ? 'bg-[var(--bg-active)] font-semibold text-[var(--fg-primary)]' : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-active)] hover:text-[var(--fg-primary)]'
              } ${FOCUS_RING_CLASS}`}
            >
              {TAB_NAMES[tab]}
              {counts[tab] > 0 && (
                <span className="ml-1 font-normal tabular-nums" style={{ color: 'var(--fg-tertiary)' }}>
                  {counts[tab]}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </PanelHeader>
  );
  const content = (
    <div role="tabpanel" aria-label={TAB_NAMES[panel.tab]} className="flex min-h-0 flex-1 flex-col" style={isDock ? DOCK_SURFACE : undefined}>
      {panel.tab === 'highlights' ? (
        highlightList
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto pb-2 pt-1">
          <CrossReferencesPanel documentId={documentId} onNavigateToDocument={openDocumentBeside} onNavigateToNote={openNoteBeside} />
          <LinksPanel documentId={documentId} onNoteSelect={openNoteBeside} onDocumentSelect={openDocumentBeside} />
          {citedHere}
        </div>
      )}
    </div>
  );

  if (isDock) {
    return isOpen ? (
      <DockShell isTall>
        {header}
        {content}
      </DockShell>
    ) : null;
  }
  return (
    <SidePanelFrame
      isOpen={isOpen}
      resizeLabel="Resize side panel"
      header={header}
      width={panel.width}
      minWidth={PANEL_MIN_WIDTH}
      maxWidth={PANEL_MAX_WIDTH}
      onWidth={(width) => panel.update({ width })}
      docked
    >
      {content}
    </SidePanelFrame>
  );
};

export default PdfSidePanel;

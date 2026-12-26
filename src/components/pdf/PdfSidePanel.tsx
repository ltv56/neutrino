import React from 'react';
import { Rows2 } from 'lucide-react';
import PanelHeader from '@/components/common/PanelHeader';
import SidePanelFrame from '@/components/common/SidePanelFrame';
import Tooltip from '@/components/common/Tooltip';
import LinksPanel from '@/components/links/LinksPanel';
import CrossReferencesPanel from '@/components/research/CrossReferencesPanel';
import { FOCUS_RING_CLASS, SIDEBAR_ICON_BUTTON_CLASS } from '@/constants/sidebar';
import type { SidePanel } from '@/hooks/useSidePanel';
import { moveMenuFocus } from '@/lib/menuKeys';
import { PANEL_MAX_WIDTH, PANEL_MIN_WIDTH, PANEL_TABS, shownParts, type PanelTab } from '@/lib/sidePanel';
import { DockShell } from './DockFrame';

interface PdfSidePanelProps {
  documentId: string;
  panel: SidePanel;
  isOpen: boolean;
  /** Beside the page, or under it. */
  place: 'side' | 'dock';
  counts: Partial<Record<PanelTab, number>>;
  highlightList: React.ReactNode;
  note: React.ReactNode;
  /** Under the links to notes. */
  citedHere: React.ReactNode;
  onOpenNote: (noteId: string, title: string) => void;
}

const TAB_NAMES: Record<PanelTab, string> = { highlights: 'Highlights', note: 'Note', links: 'Links' };
// The sections in it paint their headers with the color of the panel, and a dock is a card
const DOCK_SURFACE = { '--bg-panel': 'var(--bg-card)' } as React.CSSProperties;

const openDocumentBeside = (documentId: string, title: string): void => {
  window.dispatchEvent(new CustomEvent('open-document-split-view', { detail: { documentId, title } }));
};

/** What belongs to the whole paper: its highlights, a note on it and its links. */
const PdfSidePanel: React.FC<PdfSidePanelProps> = ({ documentId, panel, isOpen, place, counts, highlightList, note, citedHere, onOpenNote }) => {
  const isDock = place === 'dock';
  const parts = shownParts(panel, place);
  const isStacked = parts.highlights && parts.note;
  const firstTab = PANEL_TABS.find((tab) => parts[tab]);
  const header = (
    <PanelHeader closeLabel="Close side panel" onClose={() => panel.update({ isOpen: false })} isCompact={isDock}>
      <div role="tablist" aria-label="Side panel" className="flex min-w-0 gap-0.5" onKeyDown={(e) => moveMenuFocus(e, '[role="tab"]', 'row')}>
        {PANEL_TABS.map((tab) => {
          const isSelected = parts[tab];
          const count = counts[tab] ?? 0;
          return (
            <button
              key={tab}
              type="button"
              role="tab"
              aria-selected={isSelected}
              tabIndex={tab === firstTab ? 0 : -1}
              // under the page nothing is stacked, and the choice is kept for a wide pane
              onClick={() => panel.update(isDock ? { tab } : { tab, isStacked: false })}
              className={`h-7 whitespace-nowrap rounded-md px-2 text-xs transition-colors ${
                isSelected ? 'bg-[var(--bg-active)] font-semibold text-[var(--fg-primary)]' : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-active)] hover:text-[var(--fg-primary)]'
              } ${FOCUS_RING_CLASS}`}
            >
              {TAB_NAMES[tab]}
              {count > 0 && (
                <span className="ml-1 font-normal tabular-nums @max-[320px]:hidden" style={{ color: 'var(--fg-tertiary)' }}>
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </div>
      {!isDock && (
        <Tooltip content={isStacked ? 'Show one at a time' : 'Show highlights and note together'} placement="bottom">
          <button
            type="button"
            aria-label="Show highlights and note together"
            aria-pressed={isStacked}
            onClick={() => panel.update(isStacked ? { isStacked: false } : { isStacked: true, tab: panel.tab === 'links' ? 'note' : panel.tab })}
            className={`${SIDEBAR_ICON_BUTTON_CLASS} ml-auto ${isStacked ? 'bg-[var(--bg-active)]' : ''}`}
          >
            <Rows2 size={14} />
          </button>
        </Tooltip>
      )}
    </PanelHeader>
  );
  const content = (
    <div role="tabpanel" aria-label={TAB_NAMES[panel.tab]} className="flex min-h-0 flex-1 flex-col" style={isDock ? DOCK_SURFACE : undefined}>
      {parts.highlights && <div className={`flex min-h-0 flex-col ${isStacked ? 'basis-[45%]' : 'flex-1'}`}>{highlightList}</div>}
      {parts.note && (
        <div className="flex min-h-0 flex-1 flex-col" style={isStacked ? { borderTop: '1px solid var(--border)' } : undefined}>
          {note}
        </div>
      )}
      {parts.links && (
        <div className="min-h-0 flex-1 overflow-y-auto pb-2 pt-1">
          <CrossReferencesPanel documentId={documentId} onNavigateToDocument={openDocumentBeside} onNavigateToNote={onOpenNote} />
          <LinksPanel documentId={documentId} onNoteSelect={onOpenNote} onDocumentSelect={openDocumentBeside} />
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

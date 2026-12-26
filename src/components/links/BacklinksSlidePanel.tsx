import React, { useEffect } from 'react';
import PanelHeader from '@/components/common/PanelHeader';
import SidePanelFrame from '@/components/common/SidePanelFrame';
import LinksPanel from './LinksPanel';
import ResearchQuestionsPanel from '../research/ResearchQuestionsPanel';

interface BacklinksSlidePanelProps {
  isOpen: boolean;
  onClose: () => void;
  noteId?: string;
  // Takes its own column beside the content instead of covering it.
  docked?: boolean;
  onNoteSelect?: (noteId: string, title: string) => void;
  onDocumentSelect?: (documentId: string, title: string) => void;
}

const BacklinksSlidePanel: React.FC<BacklinksSlidePanelProps> = ({
  isOpen,
  onClose,
  noteId,
  docked = false,
  onNoteSelect,
  onDocumentSelect,
}) => {
  const [width, setWidth] = React.useState(280);
  const [activeEntityType, setActiveEntityType] = React.useState<'note' | 'document' | null>(null);

  // Track active entity type (prefer an explicit note so split view never shows the other pane's links)
  useEffect(() => {
    if (noteId) {
      setActiveEntityType('note');
      return;
    }

    const handleNoteActivated = () => {
      setActiveEntityType('note');
    };

    const handleDocumentActivated = () => {
      setActiveEntityType('document');
    };

    const lastNoteEvent = window.__lastNoteActivated;
    const lastDocEvent = window.__lastDocumentActivated;

    if (lastNoteEvent) {
      setActiveEntityType('note');
    } else if (lastDocEvent) {
      setActiveEntityType('document');
    }

    window.addEventListener('note-activated', handleNoteActivated);
    window.addEventListener('document-activated', handleDocumentActivated);

    return () => {
      window.removeEventListener('note-activated', handleNoteActivated);
      window.removeEventListener('document-activated', handleDocumentActivated);
    };
  }, [noteId]);

  return (
    <SidePanelFrame
      isOpen={isOpen}
      resizeLabel="Resize links panel"
      header={
        <PanelHeader closeLabel="Close links panel" onClose={onClose}>
          <h3 className="pl-1.5 text-[13px] font-semibold" style={{ color: 'var(--fg-primary)' }}>
            Links
          </h3>
        </PanelHeader>
      }
      width={width}
      onWidth={setWidth}
      docked={docked}
    >
      <div className="flex-1 overflow-y-auto rounded-b-lg pt-1 pb-2">
        {activeEntityType === 'note' && <ResearchQuestionsPanel onNavigateToNote={onNoteSelect} />}
        <LinksPanel noteId={noteId} onNoteSelect={onNoteSelect} onDocumentSelect={onDocumentSelect} />
      </div>
    </SidePanelFrame>
  );
};

export default BacklinksSlidePanel;

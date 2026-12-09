import React, { useState, useEffect } from 'react';
import { Waypoints, BookOpen, FilePenLine } from 'lucide-react';
import PanelSection from '@/components/links/PanelSection';
import PanelItem from '@/components/links/PanelItem';
import { conceptService } from '@/services';
import type { CrossReference } from '@/services/concepts';

interface CrossReferencesPanelProps {
  documentId?: string;
  onNavigateToDocument?: (documentId: string, title: string) => void;
  onNavigateToNote?: (noteId: string, title: string) => void;
}

const CrossReferencesPanel: React.FC<CrossReferencesPanelProps> = ({
  documentId,
  onNavigateToDocument,
  onNavigateToNote,
}) => {
  const [crossRefs, setCrossRefs] = useState<CrossReference[]>([]);

  useEffect(() => {
    const loadCrossReferences = async () => {
      if (!documentId) {
        setCrossRefs([]);
        return;
      }
      try {
        const refs = await conceptService.getCrossReferences(documentId);
        setCrossRefs(refs);
      } catch (error) {
        console.error('Failed to load cross-references:', error);
      }
    };

    loadCrossReferences();
  }, [documentId]);

  if (!documentId) return null;

  return (
    <PanelSection
      title="Cross-references"
      count={crossRefs.length}
      defaultCollapsed
    >
      {crossRefs.map((ref, index) => (
        <React.Fragment key={`${ref.concept_name}-${index}`}>
          <PanelItem
            icon={Waypoints}
            title={ref.concept_name}
            meta={ref.confidence < 1 ? `${Math.round(ref.confidence * 100)}% confidence` : undefined}
          />
          {ref.documents.map((doc) => (
            <PanelItem
              key={doc.document_id}
              depth={1}
              icon={BookOpen}
              title={doc.document_title}
              meta={doc.relationship}
              onClick={() => onNavigateToDocument?.(doc.document_id, doc.document_title)}
            />
          ))}
          {ref.notes.map((note) => (
            <PanelItem
              key={note.note_id}
              depth={1}
              icon={FilePenLine}
              title={note.note_title}
              meta={note.relationship}
              onClick={() => onNavigateToNote?.(note.note_id, note.note_title)}
            />
          ))}
        </React.Fragment>
      ))}
    </PanelSection>
  );
};

export default CrossReferencesPanel;

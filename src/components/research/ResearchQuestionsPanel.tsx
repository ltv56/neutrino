import { useState, useEffect } from 'react';
import { HelpCircle } from 'lucide-react';
import { noteService, researchQuestionsService } from '@/services';
import type { ResearchQuestion } from '@/services/researchQuestions';
import { useSessionsContext } from '@/hooks';
import PanelSection from '@/components/links/PanelSection';
import PanelItem from '@/components/links/PanelItem';

interface ResearchQuestionsPanelProps {
  onNavigateToNote?: (noteId: string) => void;
}

const ResearchQuestionsPanel: React.FC<ResearchQuestionsPanelProps> = ({
  onNavigateToNote,
}) => {
  const { currentSession } = useSessionsContext();
  const [questions, setQuestions] = useState<ResearchQuestion[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const loadQuestions = async () => {
      if (!currentSession?.id) {
        setQuestions([]);
        return;
      }

      setLoading(true);
      try {
        const notes = await noteService.getAll(currentSession.id);
        const extractedQuestions = researchQuestionsService.extractQuestionsFromNotes(notes);
        setQuestions(extractedQuestions);
      } catch (error) {
        console.error('Failed to load research questions:', error);
      } finally {
        setLoading(false);
      }
    };

    loadQuestions();

    // Listen for note changes to refresh questions
    const handleNoteEvent = () => {
      loadQuestions();
    };

    window.addEventListener('note-saved', handleNoteEvent);
    window.addEventListener('note-deleted', handleNoteEvent);

    return () => {
      window.removeEventListener('note-saved', handleNoteEvent);
      window.removeEventListener('note-deleted', handleNoteEvent);
    };
  }, [currentSession?.id]);

  if (!currentSession) return null;

  return (
    <PanelSection
      title="Questions"
      count={questions.length}
      loading={loading}
      emptyText={'Write "?", "TODO:" or "Q:" in a note to track it here.'}
    >
      {questions.map((question, index) => (
        <PanelItem
          key={`${question.sourceNoteId}-${index}`}
          icon={HelpCircle}
          title={question.text}
          meta={question.sourceNoteTitle}
          onClick={() => onNavigateToNote?.(question.sourceNoteId)}
        />
      ))}
    </PanelSection>
  );
};

export default ResearchQuestionsPanel;

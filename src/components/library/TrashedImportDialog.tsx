import React, { useEffect, useRef, useState } from 'react';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { setTrashedImportHost, type TrashedChoice } from '@/lib/trashedImport';

interface Question {
  id: number;
  title: string;
  answer: (choice: TrashedChoice) => void;
}

const TrashedImportDialog: React.FC = () => {
  const [question, setQuestion] = useState<Question | null>(null);
  const nextId = useRef(0);

  useEffect(
    () =>
      setTrashedImportHost(
        (title) =>
          new Promise((resolve) => {
            nextId.current += 1;
            setQuestion({
              id: nextId.current,
              title,
              answer: (choice) => {
                setQuestion(null);
                resolve(choice);
              },
            });
          })
      ),
    []
  );

  if (!question) return null;

  return (
    <ConfirmDialog
      // remounts for the next file, so Restore is focused again
      key={question.id}
      isOpen
      variant="info"
      title="This PDF is in the Trash"
      message={`Restore "${question.title}" with its highlights and comments, or import it as a new, empty copy?`}
      confirmLabel="Restore"
      cancelLabel="Import as new"
      initialFocus="confirm"
      onConfirm={() => question.answer('restore')}
      onCancel={() => question.answer('new')}
      onClose={() => question.answer(null)}
    />
  );
};

export default TrashedImportDialog;

import React from 'react';
import type { Tab } from '@/components/layout/TabBar';
import HomeTab from '@/components/welcome/HomeTab';

let emptyTabCount = 0;

export const createEmptyTab = (id?: string): Tab => ({
  id: id ?? `empty-${Date.now()}-${emptyTabCount++}`,
  title: 'New tab',
  type: 'welcome',
  content: <HomeTab />,
});

export const createDocumentTab = (documentId: string, title: string, page?: number): Tab => ({
  id: `doc-${documentId}`,
  title: title.length > 30 ? `${title.substring(0, 30)}...` : title,
  type: 'document',
  documentId,
  page,
});

export const createNoteTab = (noteId: string | null, title?: string): Tab => {
  const displayTitle = title || 'Untitled';
  return {
    id: noteId ? `note-${noteId}` : `note-new-${Date.now()}`,
    title: displayTitle.length > 30 ? `${displayTitle.substring(0, 30)}...` : displayTitle,
    type: 'note',
    noteId: noteId || undefined,
  };
};

import React, { useEffect, useRef, useState } from 'react';
import { Compartment, Transaction } from '@codemirror/state';
import { EditorView, keymap, placeholder as placeholderExt } from '@codemirror/view';
import type { ViewUpdate } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { keepHistory, restoreState } from '@/lib/editorHistory';
import { mathSyntax } from '@/lib/markdownMath';
import { getLanguageSupport } from './markdown-editor/config/languageSupport';
import { listKeymap } from './markdown-editor/config/listKeymap';
import { blockKeymap } from './markdown-editor/config/blockKeymap';
import { formatKeymap } from './markdown-editor/config/formatKeymap';
import { markdownTheme, highlightingExtension } from './markdown-editor/theme/editorTheme';
import { livePreviewPlugin } from './markdown-editor/plugins/livePreviewPlugin';
import { tableCells } from './markdown-editor/plugins/cellEditor';
import { DiagramViewer } from '@/components/notes/DiagramViewer';
import { EXPAND_DIAGRAM, noteDiagrams, type ExpandedDiagram } from './markdown-editor/plugins/diagrams';
import { noteMath } from './markdown-editor/plugins/math';
import { selectionBubble } from './markdown-editor/plugins/selectionBubble';
import { wikiLinkClickHandler } from './markdown-editor/plugins/wikiLinkClickHandler';
import { wikiLinkAutocomplete, setWikiLinkSession, setCurrentNote } from './markdown-editor/plugins/wikiLinkAutocomplete';

interface MarkdownEditorProps {
  content: string;
  onChange: (markdown: string) => void;
  placeholder?: string;
  autoFocus?: boolean;
  readOnly?: boolean;
  onEditorReady?: (view: EditorView) => void;
  sessionId?: string; // For wiki link autocomplete
  noteId?: string; // Current note ID to exclude from suggestions
  historyKey?: string; // Undo history and cursor survive a remount under the same key
}

export const MarkdownEditor: React.FC<MarkdownEditorProps> = ({
  content,
  onChange,
  placeholder = 'Start typing...',
  autoFocus = false,
  readOnly = false,
  onEditorReady,
  sessionId,
  noteId,
  historyKey,
}) => {
  const editorRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const historyKeyRef = useRef(historyKey);
  historyKeyRef.current = historyKey;
  const editableCompartment = useRef(new Compartment());
  const isInternalUpdate = useRef(false);
  const onChangeRef = useRef(onChange);
  const pendingContent = useRef<string | null>(null);
  const [expanded, setExpanded] = useState<ExpandedDiagram | null>(null);

  // Keep onChange ref updated
  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  // Update wiki link autocomplete session and current note
  useEffect(() => {
    setWikiLinkSession(sessionId);
  }, [sessionId]);

  useEffect(() => {
    setCurrentNote(noteId);
  }, [noteId]);

  useEffect(() => {
    if (!editorRef.current) return;

    const extensions = [
      markdown({
        base: markdownLanguage,
        codeLanguages: getLanguageSupport,
        extensions: mathSyntax,
      }),
      markdownTheme,
      history(),
      keymap.of([...formatKeymap, ...blockKeymap, ...listKeymap, ...defaultKeymap, ...historyKeymap]),
      highlightingExtension,
      livePreviewPlugin,
      tableCells,
      noteMath,
      noteDiagrams,
      wikiLinkClickHandler,
      selectionBubble,
      wikiLinkAutocomplete,
      editableCompartment.current.of(EditorView.editable.of(!readOnly)),
      EditorView.contentAttributes.of(readOnly ? { tabindex: '-1' } : {}),
      EditorView.updateListener.of((update: ViewUpdate) => {
        // text from another editor of this note is saved already
        const remote = update.transactions.some((tr) => tr.annotation(Transaction.remote));
        if (update.docChanged && !remote && !isInternalUpdate.current) {
          const newContent = update.state.doc.toString();
          pendingContent.current = newContent;
          onChangeRef.current(newContent);
        }
      }),
      EditorView.lineWrapping,
      ...(readOnly || !placeholder ? [] : [placeholderExt(placeholder)]),
    ];

    const startState = restoreState(historyKeyRef.current, content, extensions);

    const view = new EditorView({
      state: startState,
      parent: editorRef.current,
    });

    viewRef.current = view;
    view.dom.addEventListener(EXPAND_DIAGRAM, (e) => setExpanded((e as CustomEvent<ExpandedDiagram>).detail));

    if (autoFocus) {
      view.focus();
    }

    // Notify parent of editor ready
    if (onEditorReady) {
      onEditorReady(view);
    }

    return () => {
      if (historyKeyRef.current) keepHistory(historyKeyRef.current, view.state);
      view.destroy();
      viewRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Update content when it changes externally
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;

    const currentContent = view.state.doc.toString();

    // Skip if this is the content we just emitted (prevent loop)
    if (pendingContent.current === content) {
      pendingContent.current = null;
      return;
    }

    // Only update if content actually different
    if (currentContent !== content) {
      isInternalUpdate.current = true;

      view.dispatch({
        changes: {
          from: 0,
          to: view.state.doc.length,
          insert: content,
        },
      });

      // Reset flag synchronously after dispatch completes
      queueMicrotask(() => {
        isInternalUpdate.current = false;
      });
    }
  }, [content]);

  // Update editable state when readOnly changes
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;

    // Reconfigure editable state using compartment
    view.dispatch({
      effects: editableCompartment.current.reconfigure(EditorView.editable.of(!readOnly))
    });

    // Force rebuild decorations by triggering selection update
    view.dispatch({
      selection: view.state.selection
    });
  }, [readOnly]);

  return (
    <>
      <div
        ref={editorRef}
        className={readOnly ? 'reading-mode' : ''}
        style={{
          height: '100%',
          overflow: 'auto',
        }}
      />
      {expanded && <DiagramViewer source={expanded.source} title={expanded.title} onClose={() => setExpanded(null)} />}
    </>
  );
};

export default MarkdownEditor;

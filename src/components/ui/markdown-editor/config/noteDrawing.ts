import type { Extension } from '@codemirror/state';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { mathSyntax } from '@/lib/markdownMath';
import { getLanguageSupport } from './languageSupport';
import { markdownTheme, highlightingExtension } from '../theme/editorTheme';
import { livePreviewPlugin } from '../plugins/livePreviewPlugin';
import { tableCells } from '../plugins/cellEditor';
import { noteDiagrams } from '../plugins/diagrams';
import { noteMath } from '../plugins/math';

// How a note looks, without what is needed to edit it.
// In two parts: the keys of the editor go between them, and their order decides which one wins.
export const noteSyntax: Extension = [
  markdown({ base: markdownLanguage, codeLanguages: getLanguageSupport, extensions: mathSyntax }),
  markdownTheme,
];

export const noteDrawing: Extension = [highlightingExtension, livePreviewPlugin, tableCells, noteMath, noteDiagrams];

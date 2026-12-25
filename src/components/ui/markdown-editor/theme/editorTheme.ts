import { EditorView } from '@codemirror/view';
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { tags } from '@lezer/highlight';

// Custom syntax highlighting with semantic class names
export const customHighlighting = HighlightStyle.define([
  // Markdown elements
  { tag: tags.heading1, class: 'cm-heading cm-heading-1' },
  { tag: tags.heading2, class: 'cm-heading cm-heading-2' },
  { tag: tags.heading3, class: 'cm-heading cm-heading-3' },
  { tag: tags.heading4, class: 'cm-heading cm-heading-4' },
  { tag: tags.heading5, class: 'cm-heading cm-heading-5' },
  { tag: tags.heading6, class: 'cm-heading cm-heading-6' },
  { tag: tags.strong, class: 'cm-strong' },
  { tag: tags.emphasis, class: 'cm-em' },
  { tag: tags.strikethrough, class: 'cm-strikethrough' },
  { tag: tags.link, class: 'cm-link' },
  { tag: tags.url, class: 'cm-url' },
  { tag: tags.monospace, class: 'cm-inlineCode' },
  { tag: tags.quote, class: 'cm-quote' },
  { tag: tags.list, class: 'cm-list' },

  // Code syntax highlighting - One Dark theme
  { tag: tags.keyword, color: 'var(--syn-keyword) !important' }, // Purple - keywords
  { tag: tags.function(tags.variableName), color: 'var(--syn-function) !important' }, // Blue - functions
  { tag: tags.string, color: 'var(--syn-string) !important' }, // Green - strings
  { tag: tags.comment, color: 'var(--syn-comment) !important', fontStyle: 'italic' }, // Gray - comments
  { tag: tags.number, color: 'var(--syn-number) !important' }, // Orange - numbers
  { tag: tags.bool, color: 'var(--syn-number) !important' }, // Orange - booleans
  { tag: tags.operator, color: 'var(--syn-operator) !important' }, // Cyan - operators
  { tag: tags.punctuation, color: 'var(--syn-punct) !important' }, // Light gray - punctuation
  { tag: tags.variableName, color: 'var(--syn-variable) !important' }, // Red - variables
  { tag: tags.className, color: 'var(--syn-type) !important' }, // Yellow - classes
  { tag: tags.typeName, color: 'var(--syn-type) !important' }, // Yellow - types
  { tag: tags.propertyName, color: 'var(--syn-variable) !important' }, // Red - properties
  { tag: tags.regexp, color: 'var(--syn-string) !important' }, // Green - regex
]);

// Theme extension - matching TipTap design
export const markdownTheme = EditorView.theme({
  '&': {
    fontSize: '14px',
    height: '100%',
    backgroundColor: 'transparent',
    fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
    letterSpacing: '0px !important',
  },
  '.cm-content': {
    padding: '0.5rem 1rem 1rem 1rem',
    caretColor: 'var(--accent-glyph)',
    minHeight: '100%',
    fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
  },

  '.cm-line': {
    // Keep lineHeight tight so the caret matches text height; padding preserves reading rhythm.
    lineHeight: '1.42',
    paddingTop: '2px',
    paddingBottom: '2px',
    color: 'var(--fg-primary)',
  },
  '.cm-cursor': {
    borderLeftColor: 'var(--accent-glyph)',
  },
  '&.cm-focused': {
    outline: 'none',
  },
  '.cm-selectionBackground, ::selection': {
    backgroundColor: 'var(--selection-bg) !important',
  },
  '&.cm-focused .cm-selectionBackground': {
    backgroundColor: 'var(--selection-bg) !important',
  },
  '.cm-activeLine': {
    backgroundColor: 'transparent',
  },
  '.cm-gutters': {
    display: 'none',
  },

  // ALL Markdown syntax - hide underlines globally
  '.cm-headerMark, .cm-heading, .cm-heading-1, .cm-heading-2, .cm-heading-3, .cm-heading-4, .cm-heading-5, .cm-heading-6': {
    textDecoration: 'none !important',
  },

  // Heading marks in edit mode - inherit size and weight from line
  '.cm-heading-mark': {
    color: 'var(--fg-secondary) !important',
    fontWeight: 'inherit !important',
    fontSize: 'inherit !important',
    opacity: '0.7',
  },

  // Inline code - red text with background (NOT in code blocks)
  '.cm-line:not(.cm-codeblock-line) .cm-inlineCode': {
    fontFamily: "'JetBrains Mono', 'SF Mono', 'Monaco', 'Inconsolata', 'Fira Code', 'Fira Mono', 'Roboto Mono', Consolas, 'Courier New', monospace !important",
    fontSize: '0.85em !important',
    color: '#eb5757 !important',
  },

  // Inline code preview - background for entire code including backticks
  '.cm-line:not(.cm-codeblock-line) .cm-inline-code-preview': {
    backgroundColor: 'rgba(135, 131, 120, 0.15) !important',
    borderRadius: '3px !important',
    padding: '0.1em 0.3em !important',
  },

  // Code blocks - reset inline code styling (remove background/padding that applies outside code blocks)
  '.cm-codeblock-line .cm-inlineCode': {
    fontFamily: "'JetBrains Mono', 'SF Mono', 'Monaco', 'Inconsolata', 'Fira Code', 'Fira Mono', 'Roboto Mono', Consolas, 'Courier New', monospace !important",
    fontSize: 'inherit !important',
    backgroundColor: 'transparent !important',
    borderRadius: '0 !important',
    padding: '0 !important',
  },

  // Code block lines - Obsidian-style unified container
  '.cm-codeblock-line': {
    position: 'relative',
    fontFamily: "'JetBrains Mono', 'SF Mono', 'Monaco', 'Inconsolata', 'Fira Code', 'Fira Mono', 'Roboto Mono', Consolas, 'Courier New', monospace !important",
    fontSize: '0.875em !important',
    backgroundColor: 'var(--code-block-bg) !important',
    borderLeft: '1px solid rgba(135, 131, 120, 0.2) !important',
    borderRight: '1px solid rgba(135, 131, 120, 0.2) !important',
    padding: '0 0.75em !important',
    margin: '0 !important',
    lineHeight: '1.6 !important',
  },
  '.cm-codeblock-first': {
    borderTop: '1px solid rgba(135, 131, 120, 0.2) !important',
    borderRadius: '5px 5px 0 0 !important',
    marginTop: '0.75em !important',
    paddingTop: '0.5em !important',
  },
  '.cm-codeblock-last': {
    borderBottom: '1px solid rgba(135, 131, 120, 0.2) !important',
    borderRadius: '0 0 5px 5px !important',
    marginBottom: '0.75em !important',
  },
  // Fence marks in edit mode - style exactly like code content
  '.cm-codeblock-fence-mark, .cm-codeblock-fence-mark *, .cm-codeblock-line .cm-fencedCode, .cm-codeblock-line .cm-codeMark': {
    fontFamily: "'JetBrains Mono', 'SF Mono', 'Monaco', 'Inconsolata', 'Fira Code', 'Fira Mono', 'Roboto Mono', Consolas, 'Courier New', monospace !important",
    fontSize: 'inherit !important',
    color: 'var(--fg-primary) !important',
    backgroundColor: 'transparent !important',
    fontWeight: 'normal !important',
  },
  '.cm-codeblock-controls': {
    position: 'absolute !important',
    top: '0.25em !important',
    left: '0 !important',
    right: '0 !important',
    display: 'flex !important',
    zIndex: '10 !important',
    height: 'inherit !important',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: '0em 0.75em',
    pointerEvents: 'none',
  },
  '.cm-codeblock-controls-left': {
    display: 'flex',
    alignItems: 'center',
    gap: '0.5em',
  },
  '.cm-codeblock-controls-right': {
    display: 'flex',
    alignItems: 'center',
    gap: '0.5em',
    pointerEvents: 'auto',
  },
  '.cm-codeblock-language': {
    fontSize: '0.7em',
    color: 'var(--fg-secondary)',
    fontFamily: "'JetBrains Mono', 'SF Mono', Monaco, Consolas, monospace",
    fontWeight: '500',
    letterSpacing: '0.05em',
    padding: '0.2em 0.45em',
    backgroundColor: 'var(--bg-tertiary)',
    borderRadius: '3px',
    pointerEvents: 'none',
  },
  '.cm-codeblock-copy-button': {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: '0.35em',
    fontSize: '0.75em',
    color: 'var(--fg-secondary)',
    border: 'none',
    borderRadius: '3px',
    cursor: 'pointer',
    transition: 'all 0.2s',
    opacity: '0.8',
    backgroundColor: 'transparent',
  },
  '.cm-codeblock-copy-button:hover': {
    opacity: '1',
    color: 'var(--fg-primary)',
    backgroundColor: 'var(--bg-active)',
  },
  '.cm-codeblock-copy-button.copied': {
    color: 'var(--success)',
  },

  // Links
  '.cm-link, .cm-url': {
    color: 'var(--link-text) !important',
    textDecoration: 'underline !important',
    cursor: 'pointer',
  },

  // Bold
  '.cm-strong, .cm-strongEmphasis': {
    fontWeight: '700 !important',
  },

  // Italic
  '.cm-em, .cm-emphasis': {
    fontStyle: 'italic !important',
  },

  // Strikethrough
  '.cm-strikethrough': {
    textDecoration: 'line-through !important',
  },

  // List markers (bullets and numbers) - primary text color
  '.cm-list-1, .cm-list-2, .cm-list-3, .cm-listMark': {
    color: 'var(--fg-primary) !important',
  },

  // Blockquote marks
  '.cm-quote, .cm-quoteMark': {
    color: 'var(--fg-secondary) !important',
    fontStyle: 'italic !important',
    fontFamily: '"Playfair Display", serif',
    fontSize: '1.1em !important',
  },
  // Task checkboxes
  '.cm-task-checkbox': {
    display: 'inline-flex',
    alignItems: 'center',
    verticalAlign: 'middle',
  },
  '.cm-task-checkbox-input': {
    width: '16px !important',
    height: '16px !important',
    minWidth: '16px',
    minHeight: '16px',
    maxWidth: '16px',
    maxHeight: '16px',
    margin: '0 0.5em 0 0',
    padding: '0 !important',
    cursor: 'pointer',
    border: '1.5px solid var(--border)',
    borderRadius: '3px',
    backgroundColor: 'transparent',
    position: 'relative',
    verticalAlign: 'middle',
    boxSizing: 'border-box !important',
    flexShrink: '0',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
  },
  '.cm-task-checkbox-input.checked': {
    backgroundColor: 'var(--accent)',
    borderColor: 'var(--accent)',
  },
  '.cm-task-checkbox-icon': {
    color: 'white',
    display: 'block',
  },
  // Bullet marker
  '.cm-bullet-marker': {
    marginRight: '0.5em',
  },
  // Horizontal rule line
  '.cm-hr-line': {
    borderTop: '2px solid rgba(135, 131, 120, 0.3)',
    margin: '1.5em 0',
    height: '2px',
  },
  // Blockquote line
  '.cm-blockquote-line': {
    borderLeft: '3px solid var(--border)',
    paddingLeft: '1em',
    color: 'var(--fg-secondary)',
    fontStyle: 'italic',
    fontFamily: '"Playfair Display", serif',
  },

  // Wiki links - [[bidirectional links]]
  '.cm-wikilink-text': {
    color: 'var(--link-text) !important',
    fontWeight: '600',
    textDecoration: 'underline !important',
    textUnderlineOffset: '2px',
    cursor: 'pointer',
  },
  '.cm-wikilink-editing': {
    backgroundColor: 'color-mix(in srgb, var(--accent-glyph) 15%, transparent) !important',
    borderRadius: '3px !important',
    color: 'var(--link-text) !important',
  },

  // Autocomplete panel styling
  '.cm-tooltip.cm-tooltip-autocomplete': {
    backgroundColor: 'var(--bg-secondary) !important',
    border: '1px solid var(--border) !important',
    borderRadius: '8px !important',
    boxShadow: '0 4px 12px rgba(0, 0, 0, 0.3) !important',
    padding: '4px !important',
    fontFamily: 'inherit !important',
  },
  '.cm-link-icon': {
    width: '14px',
    height: '14px',
    flexShrink: '0',
    fill: 'none',
    stroke: 'var(--fg-secondary)',
    strokeWidth: '1.75',
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
  },
  '.cm-tooltip-autocomplete ul': {
    // CodeMirror's own is monospace
    fontFamily: 'inherit !important',
    maxHeight: '300px !important',
    overflowY: 'auto !important',
    margin: '0 !important',
    padding: '0 !important',
    listStyle: 'none !important',
  },
  '.cm-tooltip-autocomplete ul li': {
    padding: '8px 12px !important',
    cursor: 'pointer !important',
    borderRadius: '4px !important',
    margin: '2px 0 !important',
    display: 'flex !important',
    alignItems: 'center !important',
    gap: '8px !important',
    transition: 'background-color 0.15s ease !important',
  },
  '.cm-tooltip-autocomplete ul li[aria-selected]': {
    backgroundColor: 'var(--bg-active) !important',
  },
  '.cm-completionLabel': {
    color: 'var(--fg-primary) !important',
    fontSize: '13px !important',
    fontWeight: '500 !important',
    flex: '1 !important',
  },
  '.cm-completionDetail': {
    color: 'var(--fg-tertiary) !important',
    fontSize: '11px !important',
    fontStyle: 'normal !important',
    opacity: '0.8 !important',
  },
  '.cm-completionInfo': {
    backgroundColor: 'var(--bg-tertiary) !important',
    border: '1px solid var(--border-light) !important',
    borderRadius: '6px !important',
    padding: '8px !important',
    color: 'var(--fg-secondary) !important',
    fontSize: '12px !important',
    maxWidth: '300px !important',
  },

  // Reading mode - hide all markdown syntax
  '.reading-mode .cm-heading-mark': {
    display: 'none !important',
  },
  '.reading-mode .cm-formatting, .reading-mode .cm-formatting-strong, .reading-mode .cm-formatting-em, .reading-mode .cm-formatting-strikethrough': {
    display: 'none !important',
  },
  '.reading-mode .cm-formatting-link, .reading-mode .cm-formatting-link-string': {
    display: 'none !important',
  },
  '.reading-mode .cm-formatting-code': {
    display: 'none !important',
  },
  '.reading-mode .cm-formatting-list': {
    display: 'none !important',
  },
  '.reading-mode .cm-formatting-quote': {
    display: 'none !important',
  },
  // Hide link brackets and parentheses in reading mode
  '.reading-mode .cm-link-text-start, .reading-mode .cm-link-text-end': {
    display: 'none !important',
  },
  '.reading-mode .cm-link-href-start, .reading-mode .cm-link-href-end': {
    display: 'none !important',
  },
});

export const highlightingExtension = syntaxHighlighting(customHighlighting);

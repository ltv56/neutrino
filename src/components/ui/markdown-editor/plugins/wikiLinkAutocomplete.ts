import { autocompletion } from '@codemirror/autocomplete';
import type { CompletionContext, CompletionResult, Completion } from '@codemirror/autocomplete';
import { noteLinkService } from '@/services';
import { stripMarkdown } from '@/lib/stripMarkdown';
import type { LinkTarget } from '@/types';
import { isInTable } from './tables';
import { slashCompletions } from './slashCommands';

let currentSessionId: string | undefined;
let currentNoteId: string | undefined;
let cachedResults: LinkTarget[] = [];
let cacheTime = 0;
let listenersAttached = false;

const CACHE_TTL_MS = 2000;

function invalidateCache() {
  cacheTime = 0;
}

function ensureCacheListeners() {
  if (listenersAttached || typeof window === 'undefined') return;
  listenersAttached = true;
  const events = [
    'note-created',
    'note-deleted',
    'note-title-changed',
    'vault:reload-documents',
    'session:documents-changed',
    'floating-note-saved',
  ];
  for (const ev of events) {
    window.addEventListener(ev, invalidateCache);
  }
}

async function refreshTargets(): Promise<LinkTarget[]> {
  try {
    const results = await noteLinkService.searchTargets('', currentSessionId);
    cachedResults = results;
    cacheTime = Date.now();
    return results;
  } catch {
    return cachedResults;
  }
}

export function setWikiLinkSession(sessionId: string | undefined) {
  ensureCacheListeners();
  currentSessionId = sessionId;
  cacheTime = 0;
  if (sessionId) {
    void refreshTargets();
  } else {
    cachedResults = [];
  }
}

export function setCurrentNote(noteId: string | undefined) {
  currentNoteId = noteId;
}

function wikiLinkCompletions(context: CompletionContext): CompletionResult | Promise<CompletionResult | null> | null {
  const before = context.matchBefore(/\[\[([^\]]*)/);
  // A table shown as text: the cells have an editor of their own
  if (!before || isInTable(context.state, context.pos)) return null;

  const fullQuery = before.text.substring(2);

  // Parse prefix (note:, doc:, or plain)
  let searchQuery = fullQuery;
  let filterType: 'all' | 'note' | 'doc' = 'all';

  if (fullQuery.startsWith('note:')) {
    filterType = 'note';
    searchQuery = fullQuery.substring(5);
  } else if (fullQuery.startsWith('doc:')) {
    filterType = 'doc';
    searchQuery = fullQuery.substring(4);
  }

  // Strip .md extension (including partial like .m or .) for consistent matching
  searchQuery = searchQuery.replace(/\.m?d?$/, '');

  const createOptions = (targets: LinkTarget[]): Completion[] => {
    let filtered = targets;

    // Filter by type if specified
    if (filterType === 'note') {
      filtered = filtered.filter(r => r.target_type === 'note');
    } else if (filterType === 'doc') {
      filtered = filtered.filter(r => r.target_type === 'document');
    }

    // Exclude current note
    if (currentNoteId) {
      filtered = filtered.filter(r => r.id !== currentNoteId);
    }

    return filtered.map((target: LinkTarget) => {
      const isNote = target.target_type === 'note';
      const prefix = filterType === 'note' ? 'note:' : (filterType === 'doc' ? 'doc:' : '');
      const linkText = prefix + target.title;

      return {
        label: target.title,
        detail: isNote ? 'Note' : (filterType === 'doc' ? 'Document • Add #page' : 'Document'),
        info: stripMarkdown(target.content_preview ?? '') || undefined,
        apply: linkText + ']]',
        type: target.target_type,
      };
    });
  };

  const buildResult = (targets: LinkTarget[]): CompletionResult => {
    const options = createOptions(targets);
    const filtered = searchQuery.length > 0
      ? options.filter(opt => opt.label.toLowerCase().includes(searchQuery.toLowerCase()))
      : options;

    if (filtered.length === 0) {
      return {
        from: before.from + 2,
        options: [{ label: 'No matches found', detail: 'Try a different search', apply: () => {} }],
        filter: false,
      };
    }

    return {
      from: before.from + 2,
      options: filtered,
      filter: false,
    };
  };

  ensureCacheListeners();
  const isFresh = cachedResults.length > 0 && Date.now() - cacheTime < CACHE_TTL_MS;
  if (isFresh) {
    return buildResult(cachedResults);
  }

  return refreshTargets().then(buildResult);
}

// Lucide's FilePenLine and BookOpen, the icons of notes and documents elsewhere; the list is not React
const ICONS: Record<string, string> = {
  note: 'm18 5-2.414-2.414A2 2 0 0 0 14.172 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2M21.378 12.626a1 1 0 0 0-3.004-3.004l-4.01 4.012a2 2 0 0 0-.506.854l-.837 2.87a.5.5 0 0 0 .62.62l2.87-.837a2 2 0 0 0 .854-.506zM8 18h1',
  document: 'M12 7v14M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z',
};

function drawIcon({ type }: Completion): SVGSVGElement | null {
  const shape = type && ICONS[type];
  if (!shape) return null;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('cm-link-icon');
  svg.appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'path')).setAttribute('d', shape);
  return svg;
}

const CONFIG = {
  activateOnTyping: true,
  maxRenderedOptions: 50,
  closeOnBlur: true,
  icons: false,
  // Before the label, which is at 50
  addToOptions: [{ render: drawIcon, position: 20 }],
};

export const wikiLinkAutocomplete = autocompletion({ ...CONFIG, override: [wikiLinkCompletions, slashCompletions] });

/** In a table cell, which takes no headings or lists. */
export const cellLinkAutocomplete = autocompletion({ ...CONFIG, override: [wikiLinkCompletions] });

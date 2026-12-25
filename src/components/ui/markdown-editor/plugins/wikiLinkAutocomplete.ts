import { autocompletion } from '@codemirror/autocomplete';
import type { CompletionContext, CompletionResult, Completion } from '@codemirror/autocomplete';
import { noteLinkService } from '@/services';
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
  // Typed in a cell, which has an editor of its own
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
      const icon = isNote ? '📝' : '📄';

      return {
        label: `${icon} ${target.title}`,
        detail: isNote ? 'Note' : (filterType === 'doc' ? 'Document • Add #page' : 'Document'),
        info: target.content_preview || undefined,
        apply: linkText + ']]',
        type: isNote ? 'text' : 'keyword',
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

export const wikiLinkAutocomplete = autocompletion({
  override: [wikiLinkCompletions, slashCompletions],
  activateOnTyping: true,
  maxRenderedOptions: 50,
  closeOnBlur: true,
  icons: false,
});

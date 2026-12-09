export interface WikiLinkRenameResult {
  content: string;
  count: number;
}

/**
 * Rewrite [[Old]], [[Old|alias]], [[Old#anchor]], [[Old#anchor|alias]],
 * [[note:Old]], and [[Old.md]] to point to `newTitle`, skipping fenced code
 * blocks, inline code spans, and `doc:` links.
 */
export function rewriteWikiLinksOnRename(
  content: string,
  oldTitle: string,
  newTitle: string
): WikiLinkRenameResult {
  const trimmedOld = oldTitle.trim();
  const trimmedNew = newTitle.trim();
  if (!trimmedOld || !trimmedNew || trimmedOld.toLowerCase() === trimmedNew.toLowerCase()) {
    return { content, count: 0 };
  }

  const targetLower = trimmedOld.toLowerCase();
  let count = 0;

  // Match fenced code blocks, inline code spans, or [[...]] wikilinks in a single pass.
  const tokenRegex = /(^|\n)(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:\n\2[ \t]*(?=\n|$)|$)|(`+)[^\n`]*?\3|\[\[([^[\]\n]+)\]\]/g;

  const updated = content.replace(tokenRegex, (match, _fenceLead, fenceMarker, inlineTicks, inner: string | undefined) => {
    if (fenceMarker || inlineTicks || inner === undefined) {
      return match;
    }

    // Skip document links.
    if (/^doc:/i.test(inner)) {
      return match;
    }

    let prefix = '';
    let rest = inner;
    const notePrefixMatch = /^(note:)/i.exec(rest);
    if (notePrefixMatch) {
      prefix = notePrefixMatch[1];
      rest = rest.slice(prefix.length);
    }

    // Separate |alias if present.
    let aliasPart = '';
    const pipeIdx = rest.indexOf('|');
    if (pipeIdx !== -1) {
      aliasPart = rest.slice(pipeIdx);
      rest = rest.slice(0, pipeIdx);
    }

    // Separate #anchor if present.
    let anchorPart = '';
    const hashIdx = rest.indexOf('#');
    if (hashIdx !== -1) {
      anchorPart = rest.slice(hashIdx);
      rest = rest.slice(0, hashIdx);
    }

    // Separate optional .md suffix.
    let mdSuffix = '';
    if (rest.toLowerCase().endsWith('.md')) {
      mdSuffix = rest.slice(-3);
      rest = rest.slice(0, -3);
    }

    if (rest.trim().toLowerCase() !== targetLower) {
      return match;
    }

    count += 1;
    return `[[${prefix}${trimmedNew}${mdSuffix}${anchorPart}${aliasPart}]]`;
  });

  return { content: updated, count };
}

export interface RenameRewrite {
  id: string;
  title: string;
  oldContent: string;
  newContent: string;
}

/**
 * Notes whose links must change when a note is renamed. Titles are only unique
 * within a session, so notes in other sessions are never touched.
 */
export function planRenameRewrites(
  notes: ReadonlyArray<{ id: string; title: string; content: string; session_id?: string | null }>,
  sessionId: string | null | undefined,
  oldTitle: string,
  newTitle: string
): RenameRewrite[] {
  if (!sessionId) return [];
  const plan: RenameRewrite[] = [];
  for (const n of notes) {
    if (n.session_id !== sessionId) continue;
    const { content, count } = rewriteWikiLinksOnRename(n.content, oldTitle, newTitle);
    if (count > 0 && content !== n.content) {
      plan.push({ id: n.id, title: n.title, oldContent: n.content, newContent: content });
    }
  }
  return plan;
}

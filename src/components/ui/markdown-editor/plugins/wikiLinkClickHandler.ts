import { EditorView } from '@codemirror/view';
import { findLinkTarget, openLinkTarget } from '@/services/linkTarget';
import { readWikiLink } from '../../../../lib/wikilink';
import { linkTextOf } from '../linkTextOf';

/** Ctrl+Click (Cmd on a Mac) opens a [[link]]; a plain click places the cursor. */
export const wikiLinkClickHandler = EditorView.domEventHandlers({
  mousedown: (event: MouseEvent) => {
    const isMac = navigator.platform.toUpperCase().includes('MAC');
    if (!(isMac ? event.metaKey : event.ctrlKey)) return false;
    const linkText = linkTextOf(event.target as Element);
    if (linkText === null) return false;
    event.preventDefault();
    event.stopPropagation();
    void openLink(linkText);
    return true;
  },
});

async function openLink(linkText: string): Promise<void> {
  try {
    const target = await findLinkTarget(linkText);
    if (target) return openLinkTarget(target);
    window.dispatchEvent(
      new CustomEvent('app:toast', {
        detail: { type: 'info', message: `No note or document found for "${readWikiLink(linkText).title}"` },
      })
    );
  } catch (error) {
    console.error('[WikiLink] Failed to open link:', error);
  }
}

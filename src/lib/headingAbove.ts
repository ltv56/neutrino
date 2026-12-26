import { nextFence } from './exportMarkdown';
import { stripMarkdown } from './stripMarkdown';

/** The nearest heading before a place in a note, as plain text. */
export function headingAbove(text: string, at: number): string | null {
  let fence: string | null = null;
  let heading: string | null = null;
  for (const line of text.slice(0, at).split('\n')) {
    const wasOpen = fence !== null;
    fence = nextFence(fence, line);
    if (!wasOpen && /^ {0,3}#{1,6}[ \t]+\S/.test(line)) heading = line;
  }
  return heading && (stripMarkdown(heading.replace(/[ \t]+#+[ \t]*$/, '')) || null);
}

import { nextFence } from './exportMarkdown';

export interface NoteDiagram {
  /** With the fences, whole lines. */
  from: number;
  to: number;
  source: string;
}

// Not indented: a block in a list cannot be replaced without its marker
const OPENING = /^(?:`{3,}|~{3,})[ \t]*mermaid(?:\s|$)/i;

/** The mermaid blocks of a note. One without a closing fence is still being typed. */
export function findDiagrams(text: string): NoteDiagram[] {
  if (!/mermaid/i.test(text)) return [];
  const found: NoteDiagram[] = [];
  let fence: string | null = null;
  let block: { from: number; start: number } | null = null;
  let offset = 0;
  for (const line of text.split('\n')) {
    const next = offset + line.length + 1;
    const wasOpen = fence !== null;
    fence = nextFence(fence, line);
    if (!wasOpen && fence !== null && OPENING.test(line)) block = { from: offset, start: next };
    else if (wasOpen && fence === null && block) {
      found.push({ from: block.from, to: next - 1, source: text.slice(block.start, Math.max(block.start, offset - 1)) });
      block = null;
    }
    offset = next;
  }
  return found;
}

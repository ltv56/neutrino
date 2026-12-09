/** Text to append to a note for a captured clipboard item: code in a fence, links as Markdown links. */
export function formatClipboardForNote(content: string, contentType: string): string {
  if (contentType === 'Code') return `\`\`\`\n${content}\n\`\`\``;
  if (contentType === 'Url') return `[${content}](${content})`;
  return content;
}

/** Appends a block to note text, on its own line when the note already has text. */
export function appendToNote(noteContent: string, block: string): string {
  return noteContent.trim() ? `${noteContent}\n${block}` : block;
}

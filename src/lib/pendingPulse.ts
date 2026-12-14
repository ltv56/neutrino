// A highlight to flash once the viewer that was just opened for it has mounted.
const pending = new Map<string, string>();

export function setPendingPulse(documentId: string, highlightId: string): void {
  pending.set(documentId, highlightId);
}

export function takePendingPulse(documentId: string): string | undefined {
  const id = pending.get(documentId);
  pending.delete(documentId);
  return id;
}

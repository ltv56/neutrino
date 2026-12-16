export type SaveStatus = { kind: 'saved' } | { kind: 'title-kept'; title: string } | { kind: 'failed' };

// A rejected title must not reach the database, so the body is written under the last saved one.
export function titleForSave(typed: string, lastSaved: string, rejected: boolean): string {
  return rejected && lastSaved ? lastSaved : typed;
}

export function saveStatus(state: {
  failed: boolean;
  rejected: boolean;
  typed: string;
  lastSaved: string;
}): SaveStatus {
  if (state.failed) return { kind: 'failed' };
  if (state.rejected && state.typed !== state.lastSaved) return { kind: 'title-kept', title: state.lastSaved };
  return { kind: 'saved' };
}

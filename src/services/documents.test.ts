import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import { documentService, alreadyInLibraryMessage } from './documents';
import { setTrashedImportHost, type TrashedChoice } from '@/lib/trashedImport';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));
vi.mock('./pdfIndexing', () => ({ indexDocumentPages: vi.fn() }));

const outcome = (created: boolean, restored = false): object => ({ document: { id: 'd1' }, created, added_to_session: false, restored });
const events: string[] = [];

function answer(choice: TrashedChoice): () => void {
  return setTrashedImportHost(async () => choice);
}

describe('importPDF with a trashed match', () => {
  beforeEach(() => {
    events.length = 0;
    vi.stubGlobal('window', { dispatchEvent: (e: Event) => events.push(e.type) });
    vi.mocked(invoke).mockReset().mockResolvedValueOnce({ trashed_title: 'Paper' });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('does nothing more when skipped', async () => {
    const remove = answer(null);
    await expect(documentService.importPDF('a.pdf')).resolves.toBeNull();
    expect(invoke).toHaveBeenCalledTimes(1);
    remove();
  });

  it('restores and says so', async () => {
    const remove = answer('restore');
    vi.mocked(invoke).mockResolvedValueOnce(outcome(false, true));

    const result = await documentService.importPDF('a.pdf', 's1');

    expect(invoke).toHaveBeenLastCalledWith('import_document', { sourcePath: 'a.pdf', sessionId: 's1', onTrashed: 'restore' });
    expect(result?.restored).toBe(true);
    expect(alreadyInLibraryMessage(result!)).toBe('Restored from Trash');
    expect(events).toContain('links-updated');
    remove();
  });

  it('imports a new copy', async () => {
    const remove = answer('new');
    vi.mocked(invoke).mockResolvedValueOnce(outcome(true));

    const result = await documentService.importPDF('a.pdf');

    expect(invoke).toHaveBeenLastCalledWith('import_document', { sourcePath: 'a.pdf', sessionId: null, onTrashed: 'new' });
    expect(result?.created).toBe(true);
    expect(result?.restored).toBeFalsy();
    remove();
  });
});

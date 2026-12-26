import { beforeEach, describe, expect, it, vi } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import { noteService } from './notes';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));

const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

describe('reading a note that is being saved', () => {
  let finish: Record<string, (failed?: boolean) => void>;
  const reads = (): number => vi.mocked(invoke).mock.calls.filter(([command]) => command === 'get_note').length;

  beforeEach(() => {
    finish = {};
    vi.mocked(invoke).mockReset().mockImplementation((command, args) => {
      if (command !== 'update_note') return Promise.resolve({ id: 'n1' });
      const { content } = args as { content: string };
      return new Promise((resolve, reject) => {
        finish[content] = (failed) => (failed ? reject(new Error('locked')) : resolve(undefined));
      });
    });
  });

  it('waits for every write that is on its way', async () => {
    void noteService.update('n1', 'Note', 'a');
    void noteService.update('n1', 'Note', 'ab');
    const read = noteService.getById('n1');
    finish['ab']();
    await tick();
    expect(reads()).toBe(0);
    finish['a']();
    await expect(read).resolves.toEqual({ id: 'n1' });
  });

  it('does not wait for another note, nor for one saved before', async () => {
    const saved = noteService.update('n1', 'Note', 'a');
    await noteService.getById('n2');
    finish['a']();
    await saved;
    await noteService.getById('n1');
    expect(reads()).toBe(2);
  });

  it('still reads when the write fails', async () => {
    const write = noteService.update('n1', 'Note', 'a');
    const read = noteService.getById('n1');
    finish['a'](true);
    await expect(write).rejects.toThrow('locked');
    await expect(read).resolves.toEqual({ id: 'n1' });
  });
});

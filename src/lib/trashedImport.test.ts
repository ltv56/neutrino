import { describe, it, expect } from 'vitest';
import { askTrashedImport, setTrashedImportHost, type TrashedChoice } from './trashedImport';

const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

describe('askTrashedImport', () => {
  it('skips when nothing can ask', async () => {
    await expect(askTrashedImport('A')).resolves.toBeNull();
  });

  it('asks one file at a time, in order', async () => {
    const asked: string[] = [];
    const answers: Array<(choice: TrashedChoice) => void> = [];
    const remove = setTrashedImportHost((title) => {
      asked.push(title);
      return new Promise((resolve) => answers.push(resolve));
    });

    const first = askTrashedImport('A');
    const second = askTrashedImport('B');
    await flush();
    expect(asked).toEqual(['A']);

    answers[0]('restore');
    await flush();
    expect(asked).toEqual(['A', 'B']);
    answers[1]('new');

    await expect(first).resolves.toBe('restore');
    await expect(second).resolves.toBe('new');
    remove();
  });
});

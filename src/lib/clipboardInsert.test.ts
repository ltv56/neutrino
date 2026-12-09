import { describe, it, expect } from 'vitest';
import { formatClipboardForNote, appendToNote } from './clipboardInsert';

describe('formatClipboardForNote', () => {
  it('fences code', () => {
    expect(formatClipboardForNote('a = 1', 'Code')).toBe('```\na = 1\n```');
  });
  it('turns a URL into a Markdown link', () => {
    expect(formatClipboardForNote('https://x.org', 'Url')).toBe('[https://x.org](https://x.org)');
  });
  it('keeps plain text as is', () => {
    expect(formatClipboardForNote('hello', 'Text')).toBe('hello');
  });
});

describe('appendToNote', () => {
  it('adds on a new line after existing text', () => {
    expect(appendToNote('first', 'second')).toBe('first\nsecond');
  });
  it('replaces an empty or whitespace-only note', () => {
    expect(appendToNote('', 'x')).toBe('x');
    expect(appendToNote('  \n', 'x')).toBe('x');
  });
});

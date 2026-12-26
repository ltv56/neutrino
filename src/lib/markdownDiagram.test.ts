import { describe, expect, it } from 'vitest';
import { findDiagrams } from './markdownDiagram';

const sources = (text: string): string[] => findDiagrams(text).map(({ source }) => source);

describe('findDiagrams', () => {
  it('finds a mermaid block with its fences', () => {
    const text = 'Top\n```mermaid\nflowchart LR\n  A --> B\n```\nEnd';
    const [one, ...rest] = findDiagrams(text);
    expect(rest).toEqual([]);
    expect(text.slice(one.from, one.to)).toBe('```mermaid\nflowchart LR\n  A --> B\n```');
    expect(one.source).toBe('flowchart LR\n  A --> B');
  });

  it('reads the language whatever its case, spacing or fence', () => {
    expect(sources('```Mermaid\na\n```')).toEqual(['a']);
    expect(sources('``` mermaid title\na\n```')).toEqual(['a']);
    expect(sources('~~~mermaid\n```\n~~~')).toEqual(['```']);
    expect(sources('````mermaid\n```\n````')).toEqual(['```']);
  });

  it('leaves other code and longer names alone', () => {
    expect(sources('```js\na\n```\n```\nmermaid\n```\n```mermaidjs\na\n```')).toEqual([]);
    expect(sources('````md\n```mermaid\na\n```\n````')).toEqual([]);
  });

  it('waits for the closing fence', () => {
    expect(sources('```mermaid\nflowchart LR\n\nThe rest of the note')).toEqual([]);
    expect(sources('```mermaid\na\n~~~\nb')).toEqual([]);
  });

  it('leaves blocks in quotes and lists as code', () => {
    expect(sources('> ```mermaid\n> a\n> ```')).toEqual([]);
    expect(sources('- one\n  ```mermaid\n  a\n  ```')).toEqual([]);
  });

  it('finds blocks that touch, and an empty one', () => {
    expect(sources('```mermaid\na\n```\n```mermaid\nb\n```')).toEqual(['a', 'b']);
    expect(sources('```mermaid\n```')).toEqual(['']);
  });
});

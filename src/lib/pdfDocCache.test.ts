import { describe, expect, it, vi } from 'vitest';
import { createDocCache } from './pdfDocCache';

const doc = () => ({ destroy: vi.fn(async () => {}) });

describe('createDocCache', () => {
  it('keeps the first of two loads of one document, so the viewer using it survives', () => {
    const cache = createDocCache<ReturnType<typeof doc>>(2);
    const first = doc();
    const second = doc();
    expect(cache.add('a', first)).toBe(first);
    expect(cache.add('a', second)).toBe(first);
    expect(first.destroy).not.toHaveBeenCalled();
    expect(second.destroy).toHaveBeenCalled();
  });

  it('destroys the least recently used document past the limit', () => {
    const cache = createDocCache<ReturnType<typeof doc>>(2);
    const [a, b, c] = [doc(), doc(), doc()];
    cache.add('a', a);
    cache.add('b', b);
    cache.get('a');
    cache.add('c', c);
    expect(b.destroy).toHaveBeenCalled();
    expect(cache.get('b')).toBeUndefined();
    expect(cache.get('a')).toBe(a);
  });
});

import { describe, expect, it } from 'vitest';
import { stackOffsets } from './toastStack';

describe('stackOffsets', () => {
  it('keeps one gap between toasts of different heights, newest at the bottom', () => {
    // oldest first: each offset is everything newer than it, plus the gaps
    expect(stackOffsets([48, 56, 40], 8)).toEqual({ offsets: [112, 48, 0], height: 160 });
  });

  it('is empty with no toasts', () => {
    expect(stackOffsets([], 8)).toEqual({ offsets: [], height: 0 });
  });
});

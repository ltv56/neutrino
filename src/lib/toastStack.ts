/** Where each toast sits in the open stack. Heights are listed oldest first. */
export function stackOffsets(heights: number[], gap: number): { offsets: number[]; height: number } {
  const offsets = new Array<number>(heights.length);
  let used = 0;
  for (let i = heights.length - 1; i >= 0; i--) {
    offsets[i] = used;
    used += heights[i] + gap;
  }
  return { offsets, height: Math.max(0, used - gap) };
}

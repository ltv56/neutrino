import { describe, expect, it } from 'vitest';
import { tooltipDelay } from './tooltipDelay';

describe('tooltipDelay', () => {
  it('waits for the first tooltip', () => {
    expect(tooltipDelay(450, -Infinity, 1000)).toBe(450);
  });

  it('shows at once when another tooltip has just closed', () => {
    expect(tooltipDelay(450, 1000, 1300)).toBe(0);
  });

  it('waits again after a pause', () => {
    expect(tooltipDelay(450, 1000, 1301)).toBe(450);
  });
});

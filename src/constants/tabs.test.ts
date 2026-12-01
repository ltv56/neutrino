import { describe, expect, it } from 'vitest';
import { createDocumentTab } from './tabs';

describe('createDocumentTab', () => {
  // an unset page lets the viewer restore the saved one
  it('leaves the page unset unless one is asked for', () => {
    expect(createDocumentTab('d1', 'Paper').page).toBeUndefined();
    expect(createDocumentTab('d1', 'Paper', 4).page).toBe(4);
  });
});

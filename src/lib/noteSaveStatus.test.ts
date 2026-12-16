import { describe, expect, it } from 'vitest';
import { saveStatus, titleForSave } from './noteSaveStatus';

describe('titleForSave', () => {
  it('writes the typed title when it is accepted', () => {
    expect(titleForSave('Study', 'Old', false)).toBe('Study');
  });

  it('keeps the last saved title while the typed one is rejected', () => {
    expect(titleForSave('Study / design', 'Study ', true)).toBe('Study ');
  });

  it('has nothing to keep for a note never saved', () => {
    expect(titleForSave('a/b', '', true)).toBe('a/b');
  });
});

describe('saveStatus', () => {
  const base = { failed: false, rejected: false, typed: 'Study', lastSaved: 'Study' };

  it('is saved when nothing is wrong', () => {
    expect(saveStatus(base)).toEqual({ kind: 'saved' });
  });

  it('names the title that stayed when the typed one is rejected', () => {
    expect(saveStatus({ ...base, rejected: true, typed: 'Study / design' })).toEqual({ kind: 'title-kept', title: 'Study' });
  });

  it('is saved again once the typed title is back to the saved one', () => {
    expect(saveStatus({ ...base, rejected: true })).toEqual({ kind: 'saved' });
  });

  it('reports a failed write above everything else', () => {
    expect(saveStatus({ ...base, failed: true, rejected: true, typed: 'a/b' })).toEqual({ kind: 'failed' });
  });
});

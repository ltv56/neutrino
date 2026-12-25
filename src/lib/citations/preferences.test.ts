import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { citationPreferences, setCitationPreferences, watchCitationPreferences } from './preferences';

const stored = new Map<string, string>();

beforeEach(() => {
  stored.clear();
  const target = new EventTarget();
  vi.stubGlobal('window', {
    localStorage: { getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => stored.set(key, value) },
    addEventListener: target.addEventListener.bind(target),
    removeEventListener: target.removeEventListener.bind(target),
    dispatchEvent: target.dispatchEvent.bind(target),
  });
});
afterEach(() => vi.unstubAllGlobals());

describe('citation preferences', () => {
  it('shows papers at the citation and underlines them until told otherwise', () => {
    expect(citationPreferences()).toEqual({ showAt: 'citation', isUnderlined: true });
  });

  it('keeps a choice and tells the open viewers', () => {
    const heard = vi.fn();
    const stop = watchCitationPreferences(heard);
    setCitationPreferences({ showAt: 'side' });
    setCitationPreferences({ isUnderlined: false });
    expect(citationPreferences()).toEqual({ showAt: 'side', isUnderlined: false });
    expect(heard).toHaveBeenCalledTimes(2);
    stop();
    setCitationPreferences({ isUnderlined: true });
    expect(heard).toHaveBeenCalledTimes(2);
  });

  it('is the same object until something changes', () => {
    expect(citationPreferences()).toBe(citationPreferences());
  });

  it('ignores a value it does not know, and a storage that refuses', () => {
    stored.set('neutrino.citedPapersAt', 'moon');
    expect(citationPreferences().showAt).toBe('citation');
    vi.stubGlobal('window', { get localStorage() { throw new Error('denied'); }, dispatchEvent: () => true });
    expect(citationPreferences().showAt).toBe('citation');
    expect(() => setCitationPreferences({ showAt: 'side' })).not.toThrow();
  });
});

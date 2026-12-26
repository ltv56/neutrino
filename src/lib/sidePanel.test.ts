import { describe, expect, it } from 'vitest';
import { PANEL_MAX_WIDTH, PANEL_MIN_WIDTH, panelPlace, readPanel, shownParts } from './sidePanel';

describe('readPanel', () => {
  it('starts closed, on the highlights', () => {
    expect(readPanel(null)).toMatchObject({ isOpen: false, tab: 'highlights' });
  });

  it('comes back as it was left', () => {
    const left = { isOpen: true, tab: 'note', width: 400, isStacked: true } as const;
    expect(readPanel(JSON.stringify(left))).toEqual(left);
  });

  it('survives what it cannot read', () => {
    const start = readPanel(null);
    for (const saved of ['', '{', 'null', '7', '[]', '{"isOpen":"yes","tab":"trash","width":"wide","isStacked":1}', '{"width":null}']) {
      expect(readPanel(saved)).toEqual(start);
    }
  });

  it('keeps the width within reach', () => {
    expect(readPanel('{"width":1e9}').width).toBe(PANEL_MAX_WIDTH);
    expect(readPanel('{"width":-5}').width).toBe(PANEL_MIN_WIDTH);
  });
});

describe('panelPlace', () => {
  it('stands beside the page while the page keeps its room, else under it', () => {
    expect(panelPlace(880)).toBe('side');
    expect(panelPlace(620)).toBe('side');
    expect(panelPlace(619)).toBe('dock');
    expect(panelPlace(435)).toBe('dock');
  });

  it('has no place before the pane is measured', () => {
    expect(panelPlace(0)).toBeNull();
  });
});

describe('shownParts', () => {
  const shown = (tab: 'highlights' | 'note' | 'links', isStacked: boolean, place: 'side' | 'dock') => shownParts({ tab, isStacked }, place);

  it('is one part at a time', () => {
    expect(shown('highlights', false, 'side')).toEqual({ highlights: true, note: false, links: false });
    expect(shown('note', false, 'side')).toEqual({ highlights: false, note: true, links: false });
    expect(shown('links', false, 'side')).toEqual({ highlights: false, note: false, links: true });
  });

  it('has the highlights above the note when stacked', () => {
    for (const tab of ['highlights', 'note'] as const) {
      expect(shown(tab, true, 'side')).toEqual({ highlights: true, note: true, links: false });
    }
    expect(shown('links', true, 'side')).toEqual({ highlights: false, note: false, links: true });
  });

  it('has room for one part only under the page', () => {
    expect(shown('note', true, 'dock')).toEqual({ highlights: false, note: true, links: false });
  });
});

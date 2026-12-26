import { describe, expect, it } from 'vitest';
import { PANEL_MAX_WIDTH, PANEL_MIN_WIDTH, panelPlace, readPanel } from './sidePanel';

describe('readPanel', () => {
  it('starts closed, on the highlights', () => {
    expect(readPanel(null)).toMatchObject({ isOpen: false, tab: 'highlights' });
  });

  it('comes back as it was left', () => {
    const left = { isOpen: true, tab: 'links', width: 400 } as const;
    expect(readPanel(JSON.stringify(left))).toEqual(left);
  });

  it('survives what it cannot read', () => {
    const start = readPanel(null);
    for (const saved of ['', '{', 'null', '7', '[]', '{"isOpen":"yes","tab":"trash","width":"wide"}', '{"width":null}']) {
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

import { describe, expect, it } from 'vitest';
import { placeSelectionToolbar } from './selectionToolbarPosition';

describe('placeSelectionToolbar', () => {
  const base = {
    pageWidth: 600,
    toolbarWidth: 68,
    toolbarHeight: 36,
    gap: 6,
    canvasOffset: 16,
  };

  it('places the toolbar above the first line of the selection by default', () => {
    expect(placeSelectionToolbar({ ...base, x: 100, top: 200, bottom: 230 })).toEqual({
      left: 116,
      top: 158,
      placement: 'above',
    });
  });

  it('flips below the selection when there is not enough room above', () => {
    expect(placeSelectionToolbar({ ...base, x: 100, top: 20, bottom: 38 })).toEqual({
      left: 116,
      top: 44,
      placement: 'below',
    });
  });

  it('clamps horizontally so the toolbar never extends past the page edges', () => {
    expect(placeSelectionToolbar({ ...base, x: 580, top: 200, bottom: 218 })).toEqual({
      left: 548,
      top: 158,
      placement: 'above',
    });
    expect(placeSelectionToolbar({ ...base, x: -20, top: 200, bottom: 218 })).toEqual({
      left: 16,
      top: 158,
      placement: 'above',
    });
  });
});

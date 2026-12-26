const EDITING_KEY = 'neutrino.diagramEditing';
const COLOUR_KEY = 'neutrino.diagramColour';

/** Where the drawing is while its source is edited. */
export type DiagramEditing = 'below' | 'beside';
export type DiagramColour = 'grey' | 'green';

export interface DiagramStyle {
  editing: DiagramEditing;
  colour: DiagramColour;
}

export function diagramStyle(): DiagramStyle {
  try {
    return {
      editing: window.localStorage.getItem(EDITING_KEY) === 'beside' ? 'beside' : 'below',
      colour: window.localStorage.getItem(COLOUR_KEY) === 'grey' ? 'grey' : 'green',
    };
  } catch {
    return { editing: 'below', colour: 'green' };
  }
}

/** Read by the CSS and by the drawings, which follow a change. */
const apply = ({ editing, colour }: DiagramStyle): void => {
  document.documentElement.dataset.diagramEditing = editing;
  document.documentElement.dataset.diagramColour = colour;
};

export function setDiagramStyle(change: Partial<DiagramStyle>): DiagramStyle {
  const next = { ...diagramStyle(), ...change };
  try {
    window.localStorage.setItem(EDITING_KEY, next.editing);
    window.localStorage.setItem(COLOUR_KEY, next.colour);
  } catch {
    // storage is only a convenience
  }
  apply(next);
  return next;
}

export function installDiagramStyle(): void {
  apply(diagramStyle());
  // The floating note is a window of its own
  window.addEventListener('storage', (e) => {
    if (e.key === EDITING_KEY || e.key === COLOUR_KEY) apply(diagramStyle());
  });
}

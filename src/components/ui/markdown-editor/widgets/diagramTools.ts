// Lucide: minus, plus, pencil, maximize-2
const ICONS = {
  out: '<path d="M5 12h14"/>',
  in: '<path d="M5 12h14"/><path d="M12 5v14"/>',
  edit: '<path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"/><path d="m15 5 4 4"/>',
  expand: '<path d="M15 3h6v6"/><path d="m21 3-7 7"/><path d="m3 21 7-7"/><path d="M9 21H3v-6"/>',
};

const STEP = 1.25;

interface Actions {
  edit: () => void;
  expand: () => void;
}

function button(label: string, icon: keyof typeof ICONS, onClick: () => void): HTMLButtonElement {
  const element = document.createElement('button');
  element.type = 'button';
  element.dataset.tooltip = label;
  element.setAttribute('aria-label', label);
  element.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[icon]}</svg>`;
  element.addEventListener('click', onClick);
  return element;
}

interface DiagramTools {
  dom: HTMLElement;
  /** Whether the drawing is as small as it gets. */
  setFit: (isFit: boolean) => void;
  onZoom: (zoomBy: (factor: number) => void) => void;
}

/** The buttons on a drawn diagram. */
export function diagramTools({ edit, expand }: Actions): DiagramTools {
  let zoomBy: (factor: number) => void = () => {};
  const dom = document.createElement('div');
  dom.className = 'cm-diagram-tools';
  const out = button('Zoom out', 'out', () => zoomBy(1 / STEP));
  dom.append(
    out,
    button('Zoom in', 'in', () => zoomBy(STEP)),
    button('Edit', 'edit', edit),
    button('Expand', 'expand', expand)
  );
  // A click here is not one on the drawing
  dom.addEventListener('click', (e) => e.stopPropagation());
  return {
    dom,
    setFit: (isFit) => {
      out.disabled = isFit;
    },
    onZoom: (next) => {
      zoomBy = next;
    },
  };
}

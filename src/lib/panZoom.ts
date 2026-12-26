export interface Size {
  width: number;
  height: number;
}

export interface Point {
  x: number;
  y: number;
}

/** Where the top left corner of a drawing is, and how much it is enlarged. */
export interface View extends Point {
  scale: number;
}

const MAX_FIT = 1.5;

/** The whole drawing, in the middle. */
export function fitView(drawing: Size, stage: Size): View {
  const fit = Math.min(MAX_FIT, stage.width / drawing.width, stage.height / drawing.height);
  const scale = fit > 0 ? fit : 1;
  return { scale, x: (stage.width - drawing.width * scale) / 2, y: (stage.height - drawing.height * scale) / 2 };
}

/** Another scale, with the place under a point kept there. */
export function zoomAround(view: View, wanted: number, at: Point, { min, max }: { min: number; max: number }): View {
  const scale = Math.min(max, Math.max(min, wanted));
  if (scale === view.scale) return view;
  const ratio = scale / view.scale;
  return { scale, x: at.x - (at.x - view.x) * ratio, y: at.y - (at.y - view.y) * ratio };
}

const between = (value: number, one: number, other: number): number => Math.min(Math.max(value, Math.min(one, other)), Math.max(one, other));

/** Not further than the edges of the drawing. */
export function keepInside(view: View, drawing: Size, stage: Size): View {
  const { scale, x, y } = view;
  return { scale, x: between(x, 0, stage.width - drawing.width * scale), y: between(y, 0, stage.height - drawing.height * scale) };
}

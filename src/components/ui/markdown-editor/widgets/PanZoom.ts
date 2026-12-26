import { keepInside, zoomAround, type Point, type Size, type View } from '@/lib/panZoom';
import { wheelZoom } from '@/lib/quoteView';
import type { DiagramDrawing } from './drawDiagram';

const MAX_SCALE = 6;
/** A hand that shakes while it clicks does not drag. */
const DRAG = 4;

interface PanZoomOptions {
  /** Where the drawing is when it is not zoomed; asked again before a zoom starts. */
  fit: (drawing: DiagramDrawing, stage: Size) => View;
  /** There the page places a drawing that is not zoomed, and the wheel scrolls unless Ctrl is held. */
  isInNote: boolean;
  onChange: (view: View, isFit: boolean) => void;
}

/** Zooms and moves a drawing inside its element. */
export class PanZoom {
  private readonly stage: HTMLElement;
  private readonly options: PanZoomOptions;
  private drawing: DiagramDrawing | null = null;
  private view: View = { scale: 1, x: 0, y: 0 };
  private isFit = true;
  private smallest = 1;
  private grip: Point | null = null;
  private moved = 0;

  constructor(stage: HTMLElement, options: PanZoomOptions) {
    this.stage = stage;
    this.options = options;
    stage.addEventListener('wheel', this.wheel, { passive: false });
    stage.addEventListener('pointerdown', this.press);
    stage.addEventListener('pointermove', this.move);
    stage.addEventListener('lostpointercapture', this.drop);
    // The click that ends a drag is not one on the drawing
    stage.addEventListener('click', this.click, { capture: true });
  }

  /** Starts over with a drawing that was just put into the element. */
  set(drawing: DiagramDrawing): void {
    this.drawing = drawing;
    this.fit();
  }

  fit(): void {
    if (!this.drawing) return;
    this.isFit = true;
    if (this.options.isInNote) {
      this.stage.classList.remove('is-zoomed');
      this.stage.style.height = '';
      this.drawing.svg.style.cssText = this.drawing.svg.dataset.style ?? '';
    }
    this.measure();
    if (!this.options.isInNote) this.place(this.view);
    this.options.onChange(this.view, true);
  }

  zoomBy(factor: number): void {
    const { width, height } = this.size();
    this.zoomTo(this.view.scale * factor, { x: width / 2, y: height / 2 });
  }

  destroy(): void {
    this.stage.removeEventListener('wheel', this.wheel);
    this.stage.removeEventListener('pointerdown', this.press);
    this.stage.removeEventListener('pointermove', this.move);
    this.stage.removeEventListener('lostpointercapture', this.drop);
    this.stage.removeEventListener('click', this.click, { capture: true });
  }

  private size(): Size {
    return { width: this.stage.clientWidth, height: this.stage.clientHeight };
  }

  private zoomTo(wanted: number, at: Point): void {
    if (!this.drawing) return;
    const factor = wanted / this.view.scale;
    // The width of the pane may have changed since the last time
    if (this.isFit) this.measure();
    if (this.view.scale * factor <= this.smallest * 1.001) {
      this.fit();
      return;
    }
    this.show(zoomAround(this.view, this.view.scale * factor, at, { min: this.smallest, max: Math.max(MAX_SCALE, this.smallest) }));
  }

  private measure(): void {
    if (!this.drawing) return;
    this.view = this.options.fit(this.drawing, this.size());
    this.smallest = this.view.scale;
  }

  private show(view: View): void {
    if (!this.drawing) return;
    if (this.isFit && this.options.isInNote) {
      // Held, or the note would close up when the drawing leaves the flow of the page
      this.stage.style.height = `${this.stage.clientHeight}px`;
      this.stage.classList.add('is-zoomed');
    }
    this.isFit = false;
    this.view = keepInside(view, this.drawing, this.size());
    this.place(this.view);
    this.options.onChange(this.view, false);
  }

  private place({ scale, x, y }: View): void {
    if (!this.drawing) return;
    const { svg, width, height } = this.drawing;
    // A new size, not a CSS scale, which would blur the text
    svg.style.maxWidth = 'none';
    svg.style.width = `${width * scale}px`;
    svg.style.height = `${height * scale}px`;
    svg.style.transform = `translate(${x}px, ${y}px)`;
  }

  private readonly wheel = (e: WheelEvent): void => {
    if (this.options.isInNote && !e.ctrlKey) return;
    e.preventDefault();
    const box = this.stage.getBoundingClientRect();
    const wanted = wheelZoom(this.view.scale, e.deltaY, { min: 0, max: MAX_SCALE });
    this.zoomTo(wanted, { x: e.clientX - box.left, y: e.clientY - box.top });
  };

  private readonly press = (e: PointerEvent): void => {
    this.moved = 0;
    if (e.button !== 0 || this.isFit) return;
    this.stage.setPointerCapture(e.pointerId);
    this.stage.classList.add('is-dragging');
    this.grip = { x: e.clientX, y: e.clientY };
  };

  private readonly move = (e: PointerEvent): void => {
    if (!this.grip) return;
    const x = e.clientX - this.grip.x;
    const y = e.clientY - this.grip.y;
    this.moved += Math.abs(x) + Math.abs(y);
    this.grip = { x: e.clientX, y: e.clientY };
    this.show({ scale: this.view.scale, x: this.view.x + x, y: this.view.y + y });
  };

  private readonly drop = (): void => {
    this.grip = null;
    this.stage.classList.remove('is-dragging');
  };

  private readonly click = (e: MouseEvent): void => {
    if (this.moved <= DRAG) return;
    this.moved = 0;
    e.stopPropagation();
  };
}

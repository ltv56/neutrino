import { EditorView } from '@codemirror/view';
import type { InitializeConfig, MermaidError } from 'mermaid';
import type { Size } from '@/lib/panZoom';
import { log } from '@/lib/logger';

type Mermaid = (typeof import('mermaid'))['default'];

let mermaid: Mermaid | null = null;
let loading: Promise<Mermaid> | null = null;

/** Mermaid comes with the first diagram, so notes without one do not wait for it. */
function loadMermaid(): Promise<Mermaid> {
  loading ??= import('mermaid').then(
    (loaded) => (mermaid = loaded.default),
    (err) => {
      // The next diagram tries again
      loading = null;
      throw err;
    }
  );
  return loading;
}

/** Notes can hold text from anywhere: no scripts, no pictures or links to outside. */
export const DRAWING: InitializeConfig = {
  securityLevel: 'stricter',
  theme: 'base',
  fontFamily: 'Inter, sans-serif',
  fontSize: 13,
  // Made for pages, too large beside 14 px text
  sequence: { height: 44, width: 130 },
};

const SERIES = Array.from({ length: 8 }, (_, i) => `--diagram-${i + 1}`);

/** Kinds that Mermaid paints in a colour per branch. A line of another kind that starts like this changes nothing in it. */
const PER_BRANCH = /^\s*(?:mindmap|timeline)\b/m;

const everySlot = (name: string, value: string): Record<string, string> =>
  Object.fromEntries(Array.from({ length: 12 }, (_, i) => [name + i, value]));

/** Mermaid works out shades from these, so it needs the colours themselves and not CSS variables. */
export function colours(source: string, read: (token: string) => string, isDark: boolean): InitializeConfig {
  const text = read('--fg-primary');
  const line = read('--diagram-line');
  const fill = read('--diagram-fill');
  const border = read('--diagram-border');
  const series = SERIES.map(read);
  const scale = [...series, ...series.slice(0, 4)];
  const branches = PER_BRANCH.test(source)
    ? {
        ...everySlot('mindmapSectionFill', fill),
        ...everySlot('mindmapSectionBorder', border),
        ...everySlot('timelineSlotFill', fill),
        ...everySlot('timelineSlotBorder', border),
        borderColorArray: scale.map(() => border),
        bkgColorArray: scale.map(() => fill),
        mindmapOutlinedNodes: true,
        mindmapRoundedNodes: true,
        mindmapTintedNodes: true,
        mindmapRootStrokeWidth: 1,
        timelineScaleColors: false,
        timelineTintedBoxes: true,
      }
    : { cScale: scale, cScaleLabel: scale.map(() => text), cScaleInv: scale.map(() => line) };
  return {
    themeVariables: {
      darkMode: isDark,
      // The others are wide and shrink to fit, a mind map stays at its full size
      ...(/^\s*mindmap\b/m.test(source) ? { fontSize: `${DRAWING.fontSize}px` } : {}),
      background: read('--bg-primary'),
      primaryColor: fill,
      primaryTextColor: text,
      primaryBorderColor: border,
      secondaryColor: read('--diagram-fill-alt'),
      tertiaryColor: read('--diagram-fill-alt'),
      lineColor: line,
      textColor: text,
      actorLineColor: line,
      signalColor: line,
      signalTextColor: text,
      guideLineColor: line,
      noteBkgColor: read('--diagram-fill-alt'),
      noteBorderColor: border,
      noteTextColor: text,
      ...branches,
      plotColorArray: scale.slice(0, 10),
      git: series,
      gitBranchLabel: series.map(() => text),
    },
  };
}

export const KEPT = /^(?:svg|g|defs|marker|symbol|use|path|rect|circle|ellipse|line|polyline|polygon|text|tspan|title|desc|clipPath|mask|pattern|linearGradient|radialGradient|stop)$/;

/** Mermaid escapes the text of a note already; this keeps a mistake in it from reaching the page. */
function safeSvg(svg: string): SVGSVGElement {
  const root = new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement;
  if (!(root instanceof SVGSVGElement)) throw new Error('This diagram cannot be shown');
  for (const element of [root, ...root.querySelectorAll('*')]) {
    // A link would leave the app, but what it is around stays
    if (element.localName === 'a') element.replaceWith(...element.childNodes);
    else if (!KEPT.test(element.localName)) element.remove();
    for (const { name, value } of [...element.attributes]) {
      const isOutside = /href$/i.test(name) ? !value.startsWith('#') : /url\(\s*['"]?(?!#)/i.test(value);
      if (/^on/i.test(name) || name === 'cursor' || isOutside) element.removeAttribute(name);
    }
  }
  return document.importNode(root, true);
}

export interface DiagramDrawing extends Size {
  svg: SVGSVGElement;
}

let drawings = 0;

/** Null while the part of Mermaid for this kind of diagram is not here. Throws for a source that is wrong. */
function drawNow(source: string, availableWidth: number): DiagramDrawing | null {
  if (!mermaid) return null;
  const root = document.documentElement;
  const style = getComputedStyle(root);
  try {
    // A name of its own: the same note can be open twice
    const id = `diagram-${++drawings}`;
    const { svg, width, height } = mermaid.renderSync(source, {
      id,
      config: { ...DRAWING, ...colours(source, (token) => style.getPropertyValue(token).trim(), root.dataset.theme !== 'light') },
      ...(availableWidth > 0 ? { availableWidth } : {}),
    });
    return { svg: safeSvg(svg), width, height };
  } catch (err) {
    if ((err as Partial<MermaidError>).code === 'NOT_LOADED') return null;
    throw err;
  }
}

/** Loads what a source needs. One that is wrong fails here too, and says why when it is drawn. */
const prepare = (source: string): Promise<unknown> => loadMermaid().then((loaded) => loaded.prepare(source, { config: DRAWING }).catch(() => null));

/** A drawing of its own, for a place that is not the note. */
export async function drawDiagram(source: string, availableWidth: number): Promise<DiagramDrawing> {
  const drawing = drawNow(source, availableWidth) ?? (await prepare(source), drawNow(source, availableWidth));
  if (!drawing) throw new Error('Mermaid did not load');
  return drawing;
}

const redraws = new Set<() => void>();
let watch: MutationObserver | null = null;

/** Calls back when the colours of the app change; returns how to stop. */
export function onColourChange(redraw: () => void): () => void {
  if (!watch) {
    watch = new MutationObserver(() => redraws.forEach((one) => one()));
    watch.observe(document.documentElement, { attributeFilter: ['data-theme', 'data-diagram-colour'] });
  }
  redraws.add(redraw);
  return () => void redraws.delete(redraw);
}

/** One line for the reader. */
export function whyNot(err: unknown): string {
  const { code, line, shortMessage } = err as Partial<MermaidError>;
  if (code === 'UNSUPPORTED_DIAGRAM') return 'Start with the kind of diagram, such as flowchart or mindmap';
  const message = shortMessage ?? (err instanceof Error ? err.message : String(err)).split('\n')[0];
  const plain = message.replace(/`/g, '"');
  return (code === 'SYNTAX' || code === 'SEMANTIC') && line ? `Line ${line}: ${plain}` : plain;
}

const heights = new Map<string, number>();

/** The height a diagram had when it was last drawn, for the scroll bar. */
export const lastHeight = (source: string): number | undefined => heights.get(source);

/** A diagram in an element. It follows the width of the element and the colours of the app. */
export class LiveDiagram {
  /** What is on screen, of the last source that could be drawn. */
  drawing: DiagramDrawing | null = null;
  private readonly element: HTMLElement;
  private readonly onDrawn: (problem: string | null) => void;
  private readonly resized: ResizeObserver;
  private readonly stopColours: () => void;
  private source = '';
  private width = 0;
  private isGone = false;

  constructor(element: HTMLElement, onDrawn: (problem: string | null) => void) {
    this.element = element;
    this.onDrawn = onDrawn;
    this.resized = new ResizeObserver(() => this.follow());
    this.resized.observe(element);
    this.stopColours = onColourChange(() => this.draw());
  }

  show(source: string): void {
    this.source = source;
    if (this.draw()) return;
    prepare(source)
      .then(() => {
        // Typing went on: the later source loads what it needs itself
        if (this.isGone || this.source !== source) return;
        if (!this.draw()) this.onDrawn('This kind of diagram could not be loaded');
      })
      .catch((err) => log.error('Could not load Mermaid:', err));
  }

  destroy(): void {
    this.isGone = true;
    this.resized.disconnect();
    this.stopColours();
  }

  private follow(): void {
    const width = this.element.clientWidth;
    if (width > 0 && width !== this.width) this.draw();
  }

  private draw(): boolean {
    let problem: string | null = null;
    this.width = this.element.clientWidth;
    try {
      const drawing = drawNow(this.source, this.width);
      if (!drawing) return false;
      this.put(drawing);
    } catch (err) {
      problem = whyNot(err);
    }
    this.onDrawn(problem);
    const editor = this.element.closest<HTMLElement>('.cm-editor');
    if (editor) EditorView.findFromDOM(editor)?.requestMeasure();
    return true;
  }

  private put(drawing: DiagramDrawing): void {
    const { svg, width, height } = drawing;
    // At most half the window high: the rest of the note stays in sight
    svg.style.maxWidth = `min(${width}px, calc(50vh * ${width / height}))`;
    if (heights.size > 500) heights.clear();
    heights.set(this.source, Math.min(height, window.innerHeight / 2));
    // What PanZoom goes back to
    svg.dataset.style = svg.style.cssText;
    this.drawing = drawing;
    this.element.replaceChildren(svg);
  }
}

import { WidgetType, type EditorView } from '@codemirror/view';
import { cellParts, findTables, type CellMark, type FoundRange } from '@/lib/markdownTable';
import { fillMath } from './drawMath';

const MARK_CLASS: Record<CellMark, string> = {
  strong: 'cm-strong',
  em: 'cm-em',
  strike: 'cm-strikethrough',
  code: 'cm-inline-code-preview',
  link: 'cm-link',
};
const ROW_HEIGHT = 33;

/** On a cell that holds an editor, which shows the text itself. */
export const EDITING_CLASS = 'is-editing';

interface Drawn {
  text: string;
  found: FoundRange[];
}

const drawn = new WeakMap<HTMLElement, Drawn>();

const isSameFound = (a: FoundRange[], b: FoundRange[]): boolean =>
  a.length === b.length && a.every(({ from, to, isActive }, i) => from === b[i].from && to === b[i].to && isActive === b[i].isActive);

/** Draws the text the note has for a cell. */
export function drawCell(cell: HTMLElement): void {
  const { text, found } = drawn.get(cell) ?? { text: '', found: [] };
  cell.replaceChildren(
    ...cellParts(text, found).map((part) => {
      if (part.text === '\n') return document.createElement('br');
      const span = document.createElement('span');
      span.className = part.marks.map((mark) => MARK_CLASS[mark]).join(' ');
      span.textContent = part.text;
      if (part.found) span.classList.add('cm-find-match', ...(part.found === 'active' ? ['cm-find-active'] : []));
      if (part.wikiLink !== undefined) {
        span.classList.add('cm-wikilink-text');
        span.dataset.wikiLink = part.wikiLink;
      }
      if (part.math) {
        span.classList.add('cm-math');
        fillMath(span, part.math.tex, part.math.isDisplay);
      }
      return span;
    })
  );
}

/** A button beside a table. `kind` says what it is about; the note listens for the click. */
export function tableButton(className: string, kind: 'row' | 'column', label: string, text: string): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = className;
  button.dataset.kind = kind;
  button.dataset.tooltip = label;
  button.setAttribute('aria-label', label);
  // Tab moves between cells
  button.tabIndex = -1;
  button.textContent = text;
  return button;
}

export class TableWidget extends WidgetType {
  private readonly source: string;
  /** What a search found, counted from the start of the table. */
  readonly found: FoundRange[];

  constructor(source: string, found: FoundRange[]) {
    super();
    this.source = source;
    this.found = found;
  }

  eq(other: TableWidget): boolean {
    return this.source === other.source && isSameFound(this.found, other.found);
  }

  get estimatedHeight(): number {
    return (this.source.split('\n').length - 1) * ROW_HEIGHT;
  }

  toDOM(): HTMLElement {
    const box = document.createElement('div');
    box.className = 'cm-table';
    box.appendChild(document.createElement('div')).appendChild(document.createElement('table'));
    box.append(tableButton('cm-table-add', 'row', 'Add row', '+'), tableButton('cm-table-add', 'column', 'Add column', '+'));
    this.fill(box);
    return box;
  }

  // Only the cells that differ, so the one being typed in keeps its editor
  updateDOM(box: HTMLElement): boolean {
    this.fill(box);
    return true;
  }

  private fill(box: HTMLElement): void {
    const [found] = findTables(this.source);
    const table = box.querySelector('table');
    if (!table) return;
    found.rows.forEach((row, i) => {
      const line = table.rows[i] ?? table.insertRow();
      row.forEach(({ from, to }, column) => {
        const cell = line.cells[column] ?? line.appendChild(document.createElement(i === 0 ? 'th' : 'td'));
        cell.style.textAlign = found.align[column] ?? '';
        const text = this.source.slice(from, to);
        const inCell = this.found
          .filter((range) => range.from < to && range.to > from)
          .map((range) => ({ from: range.from - from, to: range.to - from, isActive: range.isActive }));
        const old = drawn.get(cell);
        if (old?.text === text && isSameFound(old.found, inCell)) return;
        drawn.set(cell, { text, found: inCell });
        if (!cell.classList.contains(EDITING_CLASS)) drawCell(cell);
      });
      while (line.cells.length > row.length) line.deleteCell(-1);
    });
    while (table.rows.length > found.rows.length) table.deleteRow(-1);
  }

  // Ctrl+click on a link is handled by the note
  ignoreEvent(event: Event): boolean {
    return !(event instanceof MouseEvent && (event.ctrlKey || event.metaKey));
  }
}

/** The drawn table that starts at a place in the note. */
export const drawnTable = (view: EditorView, from: number): HTMLTableElement | null => {
  const box = [...view.contentDOM.querySelectorAll<HTMLElement>('.cm-table')].find((el) => view.posAtDOM(el) === from);
  return box?.querySelector('table') ?? null;
};

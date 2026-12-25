import { EditorView, WidgetType } from '@codemirror/view';
import { cellParts, findTables, type CellMark } from '@/lib/markdownTable';

const MARK_CLASS: Record<CellMark, string> = {
  strong: 'cm-strong',
  em: 'cm-em',
  strike: 'cm-strikethrough',
  code: 'cm-inline-code-preview',
  link: 'cm-link',
};
const ROW_HEIGHT = 33;

function fillCell(cell: HTMLElement, text: string): void {
  for (const part of cellParts(text)) {
    if (part.text === '\n') {
      cell.appendChild(document.createElement('br'));
      continue;
    }
    const span = cell.appendChild(document.createElement('span'));
    span.className = part.marks.map((mark) => MARK_CLASS[mark]).join(' ');
    span.textContent = part.text;
    if (part.wikiLink !== undefined) {
      span.classList.add('cm-wikilink-text');
      span.dataset.wikiLink = part.wikiLink;
    }
  }
}

export class TableWidget extends WidgetType {
  private readonly source: string;

  constructor(source: string) {
    super();
    this.source = source;
  }

  eq(other: TableWidget): boolean {
    return this.source === other.source;
  }

  get estimatedHeight(): number {
    return (this.source.split('\n').length - 1) * ROW_HEIGHT;
  }

  toDOM(view: EditorView): HTMLElement {
    const box = document.createElement('div');
    box.className = 'cm-table';
    const [found] = findTables(this.source);
    const table = box.appendChild(document.createElement('div')).appendChild(document.createElement('table'));
    found.rows.forEach((row, i) => {
      const line = table.insertRow();
      row.forEach(({ from, to }, column) => {
        const cell = line.appendChild(document.createElement(i === 0 ? 'th' : 'td'));
        const align = found.align[column];
        if (align) cell.style.textAlign = align;
        fillCell(cell, this.source.slice(from, to));
        cell.dataset.end = String(to);
      });
    });

    box.addEventListener('mousedown', (e) => {
      const cell = e.target instanceof Element ? e.target.closest<HTMLElement>('th, td') : null;
      if (!cell || e.button !== 0 || e.ctrlKey || e.metaKey || !view.state.facet(EditorView.editable)) return;
      e.preventDefault();
      view.focus();
      view.dispatch({ selection: { anchor: view.posAtDOM(box) + Number(cell.dataset.end) } });
    });
    return box;
  }

  // Ctrl+click on a link is handled by the editor
  ignoreEvent(event: Event): boolean {
    return !(event instanceof MouseEvent && (event.ctrlKey || event.metaKey));
  }
}

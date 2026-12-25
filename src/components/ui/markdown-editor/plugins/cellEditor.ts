import { defaultKeymap, redo, undo } from '@codemirror/commands';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { Annotation, Prec, Transaction, type Extension, type TransactionSpec } from '@codemirror/state';
import { EditorView, ViewPlugin, keymap, type KeyBinding, type ViewUpdate } from '@codemirror/view';
import { addedRow, cellChange, decodeCell, encodeCell, type NoteTable } from '@/lib/markdownTable';
import { formatKeymap } from '../config/formatKeymap';
import { highlightingExtension, markdownTheme } from '../theme/editorTheme';
import { EDITING_CLASS, drawCell, drawnTable } from '../widgets/TableWidget';
import { livePreviewPlugin } from './livePreviewPlugin';
import { selectionBubble } from './selectionBubble';
import { setCell, tableField, type ActiveCell, type CellPlace } from './tables';
import { wikiLinkClickHandler } from './wikiLinkClickHandler';

// Between the note and the cell, so neither answers its own echo
const fromCell = Annotation.define<boolean>();
const fromNote = Annotation.define<boolean>();

// A cell is one paragraph: "# a" or "- a" in it is text
const INLINE_ONLY = {
  remove: ['ATXHeading', 'SetextHeading', 'FencedCode', 'IndentedCode', 'Blockquote', 'BulletList', 'OrderedList', 'HorizontalRule', 'HTMLBlock', 'LinkReference', 'Table'],
};

const cellTheme = EditorView.theme({
  '&': { height: 'auto', fontSize: 'inherit' },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': { overflow: 'visible', lineHeight: 'inherit', fontFamily: 'inherit' },
  '.cm-content': { padding: '0', minHeight: '0', fontFamily: 'inherit' },
  '.cm-line': { padding: '0', lineHeight: 'inherit' },
});

const activeCell = (note: EditorView): ActiveCell | null =>
  note.state.facet(EditorView.editable) ? (note.state.field(tableField, false)?.cell ?? null) : null;

function goTo(note: EditorView, table: NoteTable, { row, column }: CellPlace, atEnd = true): void {
  const { from, to } = table.rows[row][column];
  note.dispatch({ selection: { anchor: atEnd ? to : from }, effects: setCell.of({ row, column }) });
}

function addRow(note: EditorView, table: NoteTable, column: number): void {
  const { from, insert } = addedRow(table);
  // "\n| " and three letters a column
  const anchor = from + 3 + column * 3;
  note.dispatch({ changes: { from, insert }, selection: { anchor }, effects: setCell.of({ row: table.rows.length, column }), userEvent: 'input' });
}

/** Out of the table, to the line above or below. Without one, `mayInsert` makes it. */
function leave(note: EditorView, { from, to }: NoteTable, dir: 1 | -1, mayInsert: boolean): boolean {
  const { length } = note.state.doc;
  const exists = dir === 1 ? to < length : from > 0;
  if (!exists && !mayInsert) return false;
  const anchor = dir === 1 ? to + 1 : exists ? from - 1 : 0;
  const changes = exists ? undefined : { from: dir === 1 ? length : 0, insert: '\n' };
  note.dispatch({ changes, selection: { anchor }, scrollIntoView: true });
  note.focus();
  return true;
}

const isOnEdge = (view: EditorView, edge: number): boolean => {
  const at = view.coordsAtPos(view.state.selection.main.head);
  const end = view.coordsAtPos(edge);
  return !at || !end || Math.abs(at.top - end.top) < 4;
};

function cellKeys(note: EditorView): KeyBinding[] {
  const step = (dir: 1 | -1, addsRow: boolean): boolean => {
    const cell = activeCell(note);
    if (!cell) return false;
    const width = cell.table.rows[0].length;
    const next = cell.row * width + cell.column + dir;
    if (next >= 0 && next < width * cell.table.rows.length) {
      goTo(note, cell.table, { row: Math.floor(next / width), column: next % width }, dir === -1 || addsRow);
    } else if (dir === 1 && addsRow) addRow(note, cell.table, 0);
    else if (!addsRow) leave(note, cell.table, dir, true);
    return true;
  };
  const vertical = (dir: 1 | -1, addsRow: boolean): boolean => {
    const cell = activeCell(note);
    if (!cell) return false;
    const row = cell.row + dir;
    if (cell.table.rows[row]) goTo(note, cell.table, { row, column: cell.column });
    else if (addsRow) addRow(note, cell.table, cell.column);
    else leave(note, cell.table, dir, true);
    return true;
  };
  const arrow = (dir: 1 | -1) => (view: EditorView): boolean =>
    isOnEdge(view, dir === 1 ? view.state.doc.length : 0) && vertical(dir, false);
  const side = (dir: 1 | -1) => ({ state }: EditorView): boolean => {
    const { head, empty } = state.selection.main;
    return empty && head === (dir === 1 ? state.doc.length : 0) && step(dir, false);
  };
  return [
    { key: 'Tab', run: () => step(1, true), shift: () => (activeCell(note)?.row || activeCell(note)?.column ? step(-1, true) : true) },
    {
      key: 'Enter',
      run: () => vertical(1, true),
      shift: (view) => {
        view.dispatch(view.state.replaceSelection('\n'), { scrollIntoView: true });
        return true;
      },
    },
    { key: 'ArrowDown', run: arrow(1) },
    { key: 'ArrowUp', run: arrow(-1) },
    { key: 'ArrowRight', run: side(1) },
    { key: 'ArrowLeft', run: side(-1) },
    {
      key: 'Escape',
      run: () => {
        const cell = activeCell(note);
        if (!cell) return false;
        return leave(note, cell.table, 1, false) || leave(note, cell.table, -1, false) || leave(note, cell.table, 1, true);
      },
    },
    { key: 'Mod-z', run: () => undo(note) || true },
    { key: 'Mod-y', run: () => redo(note) || true },
    { key: 'Mod-Shift-z', run: () => redo(note) || true },
  ];
}

/** Keeps a small editor in the cell the cursor is in. The note's text stays the only copy. */
class CellHost {
  private editor: EditorView | null = null;
  private box: HTMLTableCellElement | null = null;
  private readonly note: EditorView;

  constructor(note: EditorView) {
    this.note = note;
    note.contentDOM.addEventListener('mousedown', this.press);
  }

  get current(): EditorView | null {
    return this.editor;
  }

  /** After every update of the note: opens, moves, refreshes or closes the editor. */
  follow(update: ViewUpdate): void {
    const isOwn = update.transactions.some((tr) => tr.annotation(fromCell));
    const isAsked = update.transactions.some((tr) => tr.effects.some((effect) => effect.is(setCell)));
    const cell = activeCell(this.note);
    const box = cell && drawnTable(this.note, cell.table.from)?.rows[cell.row]?.cells[cell.column];
    if (!box || !(this.editor || isAsked || this.note.hasFocus)) this.close();
    else if (box !== this.box) this.open(box, cell);
    else if (!isOwn) this.refresh(cell, update.selectionSet);
    if (this.editor && this.note.hasFocus) this.editor.focus();
  }

  destroy(): void {
    this.note.contentDOM.removeEventListener('mousedown', this.press);
    this.close();
  }

  private readonly press = (e: MouseEvent): void => {
    const box = e.target instanceof Element ? e.target.closest<HTMLTableCellElement>('.cm-table th, .cm-table td') : null;
    if (!box || box === this.box || e.button !== 0 || e.ctrlKey || e.metaKey) return;
    if (!this.note.state.facet(EditorView.editable)) return;
    const table = this.note.state.field(tableField).tables.find(({ from }) => drawnTable(this.note, from)?.contains(box));
    if (!table) return;
    e.preventDefault();
    goTo(this.note, table, { row: (box.parentElement as HTMLTableRowElement).rowIndex, column: box.cellIndex });
    // Passed on, so the cursor lands under the mouse and a drag selects
    if (this.editor) this.editor.contentDOM.dispatchEvent(new MouseEvent('mousedown', e));
    else this.note.focus();
  };

  private text({ table, row, column }: ActiveCell): string {
    const { from, to } = table.rows[row][column];
    return this.note.state.sliceDoc(from, to);
  }

  /** Where the note's cursor is, counted in the typed text. */
  private cursor(cell: ActiveCell): number {
    const offset = this.note.state.selection.main.head - cell.table.rows[cell.row][cell.column].from;
    return decodeCell(this.text(cell).slice(0, Math.max(0, offset))).length;
  }

  private open(box: HTMLTableCellElement, cell: ActiveCell): void {
    this.close();
    box.classList.add(EDITING_CLASS);
    box.replaceChildren();
    this.box = box;
    this.editor = new EditorView({
      doc: decodeCell(this.text(cell)),
      selection: { anchor: this.cursor(cell) },
      parent: box,
      extensions: [
        cellTheme,
        markdown({ base: markdownLanguage, extensions: INLINE_ONLY }),
        markdownTheme,
        highlightingExtension,
        keymap.of([...cellKeys(this.note), ...formatKeymap, ...defaultKeymap]),
        livePreviewPlugin,
        wikiLinkClickHandler,
        selectionBubble,
        EditorView.lineWrapping,
        EditorView.contentAttributes.of({ 'aria-label': 'Table cell' }),
        EditorView.updateListener.of((update) => this.write(update)),
        EditorView.domEventHandlers({ blur: () => void window.setTimeout(this.closeIfLeft) }),
      ],
    });
    this.editor.focus();
    box.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  // Another window in front keeps the cell; a click elsewhere in the app does not
  private readonly closeIfLeft = (): void => {
    if (this.box && !this.box.contains(document.activeElement) && !this.note.hasFocus) this.close();
  };

  private close(): void {
    const { editor, box } = this;
    if (!editor || !box) return;
    this.editor = null;
    this.box = null;
    if (editor.hasFocus) this.note.focus();
    editor.destroy();
    box.classList.remove(EDITING_CLASS);
    drawCell(box);
  }

  private refresh(cell: ActiveCell, isMoved: boolean): void {
    const { editor } = this;
    if (!editor) return;
    const typed = editor.state.doc.toString();
    const next = decodeCell(this.text(cell));
    const isSame = encodeCell(typed) === this.text(cell);
    if (isSame && !isMoved) return;
    editor.dispatch({
      changes: isSame ? undefined : { from: 0, to: typed.length, insert: next },
      selection: { anchor: Math.min(this.cursor(cell), isSame ? typed.length : next.length) },
      annotations: fromNote.of(true),
    });
  }

  private write(update: ViewUpdate): void {
    if (!(update.docChanged || update.selectionSet) || update.transactions.some((tr) => tr.annotation(fromNote))) return;
    const cell = activeCell(this.note);
    if (!cell) return;
    const typed = update.state.doc.toString();
    const change = update.docChanged ? cellChange(this.note.state.doc.toString(), cell.table, cell.row, cell.column, typed) : null;
    const { from, to } = cell.table.rows[cell.row][cell.column];
    const start = change?.start ?? from;
    const length = change ? encodeCell(typed).length : to - from;
    const lead = typed.length - typed.trimStart().length;
    const offset = encodeCell(typed.slice(lead, Math.max(lead, update.state.selection.main.head))).length;
    const spec: TransactionSpec = {
      selection: { anchor: start + Math.min(offset, length) },
      effects: setCell.of({ row: cell.row, column: cell.column }),
      annotations: fromCell.of(true),
      userEvent: update.transactions.map((tr) => tr.annotation(Transaction.userEvent)).find(Boolean),
    };
    if (change) spec.changes = { from: change.from, to: change.to, insert: change.insert };
    this.note.dispatch(spec);
  }
}

const cellHost = ViewPlugin.define((note) => new CellHost(note));

/** The editor to act on: the open cell, else the note. */
export const editorInUse = (note: EditorView): EditorView => note.plugin(cellHost)?.current ?? note;

/** Keys that take the cursor from the text around a table into it. */
const enter = (dir: 1 | -1, isAcross: boolean) => (note: EditorView): boolean => {
  const { head, empty } = note.state.selection.main;
  const tables = note.state.field(tableField);
  const line = note.state.doc.lineAt(head);
  const table = tables.tables.find(({ from, to }, i) => i !== tables.open && (dir === 1 ? from === line.to + 1 : to === line.from - 1));
  if (!empty || !table || !note.state.facet(EditorView.editable)) return false;
  const edge = dir === 1 ? line.to : line.from;
  if (isAcross ? head !== edge : !isOnEdge(note, edge)) return false;
  const row = dir === 1 ? 0 : table.rows.length - 1;
  goTo(note, table, { row, column: isAcross && dir === -1 ? table.rows[0].length - 1 : 0 }, dir === -1);
  return true;
};

export const tableCells: Extension = [
  tableField,
  cellHost,
  EditorView.updateListener.of((update) => update.view.plugin(cellHost)?.follow(update)),
  Prec.high(
    keymap.of([
      { key: 'ArrowDown', run: enter(1, false) },
      { key: 'ArrowUp', run: enter(-1, false) },
      { key: 'ArrowRight', run: enter(1, true) },
      { key: 'ArrowLeft', run: enter(-1, true) },
      // Joining a line to a table would break its last or first row
      { key: 'Delete', run: enter(1, true) },
      { key: 'Backspace', run: enter(-1, true) },
    ])
  ),
];

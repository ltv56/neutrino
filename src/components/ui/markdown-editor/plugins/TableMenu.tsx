import React from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Check,
  FileText,
  Table2,
  Trash2,
  type LucideIcon,
} from 'lucide-react';
import AnchoredMenu from '@/components/layout/sidebar/AnchoredMenu';
import { FOCUS_RING_CLASS } from '@/constants/sidebar';
import type { ColumnAlign, TableAction } from '@/lib/markdownTable';

export type TableChoice = TableAction | 'editText' | 'deleteTable';

export interface TableMenuProps {
  anchor: HTMLElement;
  kind: 'row' | 'column';
  /** The header has no row above it and cannot be deleted. */
  isHeader: boolean;
  isOnlyColumn: boolean;
  align: ColumnAlign;
  onChoose: (choice: TableChoice) => void;
  onClose: () => void;
}

interface Row {
  choice: TableChoice;
  label: string;
  icon: LucideIcon;
  isChecked?: boolean;
}

function rowsOf({ kind, isHeader, isOnlyColumn, align }: TableMenuProps): Row[][] {
  const table: Row[] = [
    { choice: 'editText', label: 'Edit as text', icon: FileText },
    { choice: 'deleteTable', label: 'Delete table', icon: Table2 },
  ];
  if (kind === 'row') {
    const rows: Row[] = [{ choice: 'rowBelow', label: 'Insert row below', icon: ArrowDown }];
    if (!isHeader) {
      rows.unshift({ choice: 'rowAbove', label: 'Insert row above', icon: ArrowUp });
      rows.push({ choice: 'deleteRow', label: 'Delete row', icon: Trash2 });
    }
    return [rows, table];
  }
  const columns: Row[] = [
    { choice: 'columnLeft', label: 'Insert column left', icon: ArrowLeft },
    { choice: 'columnRight', label: 'Insert column right', icon: ArrowRight },
  ];
  if (!isOnlyColumn) columns.push({ choice: 'deleteColumn', label: 'Delete column', icon: Trash2 });
  return [
    columns,
    [
      { choice: 'alignLeft', label: 'Align left', icon: AlignLeft, isChecked: align === null || align === 'left' },
      { choice: 'alignCenter', label: 'Align center', icon: AlignCenter, isChecked: align === 'center' },
      { choice: 'alignRight', label: 'Align right', icon: AlignRight, isChecked: align === 'right' },
    ],
    table,
  ];
}

const TableMenu: React.FC<TableMenuProps> = (props) => (
  <AnchoredMenu anchor={props.anchor} align="start" onClose={props.onClose}>
    {rowsOf(props).map((rows, i) => (
      <React.Fragment key={rows[0].choice}>
        {i > 0 && <div role="separator" className="mx-2 my-1 h-px" style={{ backgroundColor: 'var(--border)' }} />}
        {rows.map(({ choice, label, icon: Icon, isChecked }) => (
          <button
            key={choice}
            type="button"
            role={isChecked === undefined ? 'menuitem' : 'menuitemradio'}
            aria-checked={isChecked}
            onClick={() => props.onChoose(choice)}
            className={`w-full px-3 py-1.5 text-left text-xs flex items-center gap-2 ${FOCUS_RING_CLASS}`}
            style={{ color: choice.startsWith('delete') ? 'var(--danger)' : 'var(--fg-primary)' }}
          >
            <Icon size={14} strokeWidth={1.75} />
            <span className="flex-1 whitespace-nowrap">{label}</span>
            {isChecked && <Check size={12} />}
          </button>
        ))}
      </React.Fragment>
    ))}
  </AnchoredMenu>
);

export default TableMenu;

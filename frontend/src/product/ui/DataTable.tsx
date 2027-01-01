import { useMemo, useState, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, ChevronsUpDown } from 'lucide-react';
import { createColumnHelper, createSortedRowModel, rowSortingFeature, sortFns, tableFeatures, useTable,
  type SortingState } from '@tanstack/react-table';

export type Col<T> = {
  id: string; header: string; cell: (row: T) => ReactNode;
  /** Provide to make the column sortable. Compared as text, or as number when numeric. */
  sort?: (row: T) => string | number;
  align?: 'right'; className?: string;
};

// Stable module-level feature set (TanStack v9: features and columns must not change identity per render).
const features = tableFeatures({ rowSortingFeature, sortedRowModel: createSortedRowModel(), sortFns });

type Props<T> = {
  caption: string; rows: T[]; columns: Col<T>[]; getRowId: (row: T) => string;
  selectedId?: string | null; onRowClick?: (row: T) => void;
  initialSort?: SortingState;
  /** Evidence rail: a 3px status stripe on the row start. Status is always also written as text in a cell. */
  rail?: (row: T) => 'ok' | 'attention' | 'unknown' | 'held';
};

/** Dense, sortable table. Desktop: grid. <640px: each row becomes labelled lines. Links inside cells stay the keyboard path. */
export function DataTable<T extends object>({ caption, rows, columns, getRowId, selectedId, onRowClick, initialSort = [], rail }: Props<T>) {
  const [sorting, setSorting] = useState<SortingState>(initialSort);
  const defs = useMemo(() => {
    const helper = createColumnHelper<typeof features, T>();
    return helper.columns(columns.map(c => helper.accessor(
      row => (c.sort ? c.sort(row) : ''),
      { id: c.id, header: c.header, enableSorting: !!c.sort, sortFn: 'basic' },
    )));
  }, [columns]);
  const table = useTable({ features, columns: defs, data: rows, getRowId, state: { sorting }, onSortingChange: setSorting });
  const byId = new Map(columns.map(c => [c.id, c]));
  const sortable = columns.filter(c => c.sort);
  const current = sorting[0] ? `:${sorting[0].desc ? 'desc' : 'asc'}` : '';
  return <div className="overflow-x-auto">
    {sortable.length > 0 && <div className="mb-2 sm:hidden">
      <label htmlFor={`sort-${caption.replace(/\W+/g, "-")}`} className="mr-2 text-[13px] text-fx-ink2">Urutkan</label>
      <select id={`sort-${caption.replace(/\W+/g, "-")}`} className="!w-auto" value={current} onChange={e => { const [id, dir] = e.target.value.split(':'); setSorting(id ? [{ id, desc: dir === 'desc' }] : []); }}>
        <option value="">Urutan bawaan</option>
        {sortable.flatMap(c => [<option key={c.id + 'a'} value={`:asc`}>{c.header}, naik</option>, <option key={c.id + 'd'} value={`:desc`}>{c.header}, turun</option>])}
      </select>
    </div>}
    <table className="fx-table">
      <caption className="sr-only">{caption}</caption>
      <thead>{table.getHeaderGroups().map(group => <tr key={group.id}>
        {group.headers.map(header => {
          const col = byId.get(header.column.id)!;
          const dir = header.column.getIsSorted();
          return <th key={header.id} scope="col" aria-sort={dir === 'asc' ? 'ascending' : dir === 'desc' ? 'descending' : col.sort ? 'none' : undefined}
            className={col.align === 'right' ? 'text-right' : undefined}>
            {col.sort
              ? <button type="button" className="fx-sort" onClick={header.column.getToggleSortingHandler()}>
                  {col.header}
                  {dir === 'asc' ? <ArrowUp aria-hidden size={12} /> : dir === 'desc' ? <ArrowDown aria-hidden size={12} /> : <ChevronsUpDown aria-hidden size={12} className="opacity-50" />}
                </button>
              : col.header}
          </th>;
        })}
      </tr>)}</thead>
      <tbody>{table.getRowModel().rows.map(row => <tr key={row.id} data-selected={selectedId === row.id} data-rail={rail?.(row.original)}
        onClick={onRowClick ? e => { if (!(e.target as HTMLElement).closest('a,button,input,select')) onRowClick(row.original); } : undefined}
        style={onRowClick ? { cursor: 'pointer' } : undefined}>
        {columns.map(col => <td key={col.id} data-label={col.header} className={[col.align === 'right' ? 'text-right num' : '', col.className ?? ''].join(' ').trim() || undefined}>
          {col.cell(row.original)}
        </td>)}
      </tr>)}</tbody>
    </table>
  </div>;
}

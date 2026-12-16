import {
  type ColumnHelper,
  flexRender,
  type RowData,
  useTable,
} from "@tanstack/react-table";

import { reportFeatures } from "./columns";

/**
 * A compact report table that fits a phone: its first column names the row,
 * the others are right-aligned figures, and it scrolls sideways if it must.
 */
export function ReportTable<TRow extends RowData>({
  label,
  columns,
  rows,
  empty,
}: {
  label: string;
  columns: ReturnType<ColumnHelper<typeof reportFeatures, TRow>["columns"]>;
  rows: TRow[];
  empty: string;
}) {
  const table = useTable({ features: reportFeatures, columns, data: rows });
  if (rows.length === 0)
    return (
      <p className="px-3 py-4 text-center text-[13px] text-quiet">{empty}</p>
    );
  return (
    <div className="overflow-x-auto rounded-xl bg-surface shadow-[0_0_0_1px_var(--color-line)]">
      <table aria-label={label} className="w-full text-[13px]">
        <thead>
          {table.getHeaderGroups().map((group) => (
            <tr key={group.id} className="text-left text-xs text-quiet">
              {group.headers.map((header) => (
                <th
                  key={header.id}
                  scope="col"
                  className="px-3 py-2 font-semibold first:text-left [&:not(:first-child)]:text-right"
                >
                  {header.isPlaceholder ? null : (
                    <table.FlexRender header={header} />
                  )}
                </th>
              ))}
            </tr>
          ))}
        </thead>
        <tbody>
          {table.getRowModel().rows.map((row) => (
            <tr key={row.id} className="border-t border-line">
              {row.getAllCells().map((cell) => (
                <td
                  key={cell.id}
                  className="px-3 py-2 align-top first:text-left [&:not(:first-child)]:text-right [&:not(:first-child)]:whitespace-nowrap [&:not(:first-child)]:tabular-nums"
                >
                  {flexRender(cell.column.columnDef.cell, cell.getContext())}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

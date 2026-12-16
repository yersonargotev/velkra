import {
  createColumnHelper,
  type RowData,
  tableFeatures,
} from "@tanstack/react-table";

/** Report tables only lay rows out: the report already sorted them. */
export const features = tableFeatures({});

export function columnHelper<TRow extends RowData>() {
  return createColumnHelper<typeof features, TRow>();
}

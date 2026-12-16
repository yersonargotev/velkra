/** One headline figure of a report, in a grid of them. */
export function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-surface px-3 py-2.5 shadow-[0_0_0_1px_var(--color-line)]">
      <dt className="text-xs text-quiet">{label}</dt>
      <dd className="text-[15px] font-bold tabular-nums">{value}</dd>
    </div>
  );
}

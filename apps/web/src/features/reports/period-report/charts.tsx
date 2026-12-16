import { barX, barY, defineChart } from "@tanstack/charts";
import { Chart } from "@tanstack/charts/react";
import { scaleBand } from "@tanstack/charts/scales/band";
import { scaleLinear } from "@tanstack/charts/scales/linear";
import { tooltip } from "@tanstack/charts/tooltip";
import { useMemo } from "react";

import { formatPesos } from "@velkra/ui/lib/format";

/** One bar: what it names and its amount in pesos. */
export type Bar = { label: string; value: number };

const compact = new Intl.NumberFormat("es-CO", {
  notation: "compact",
  maximumFractionDigits: 1,
});

/** Amounts on an axis, as in "1,5 M". */
function axisPesos(value: number) {
  return compact.format(value);
}

/** The brand color for every bar, set where the chart inherits its palette. */
const palette = {
  "--ts-chart-1": "var(--color-brand)",
  color: "var(--color-quiet)",
} as React.CSSProperties;

/** The longest name a horizontal bar shows before cutting it. */
const LABEL_MAX = 16;

function shortLabel(label: string) {
  return label.length > LABEL_MAX ? `${label.slice(0, LABEL_MAX - 1)}…` : label;
}

/**
 * Amounts per day or month, as vertical bars in order: what the period's
 * figures do over time. A negative Estimated Margin goes below the line.
 */
export function PeriodBars({
  bars,
  ariaLabel,
}: {
  bars: readonly Bar[];
  ariaLabel: string;
}) {
  const definition = useMemo(
    () =>
      defineChart({
        marks: [barY(bars, { x: "label", y: "value", radius: { end: 3 } })],
        scales: {
          x: { scale: () => scaleBand().padding(0.2) },
          y: {
            scale: scaleLinear,
            nice: true,
            grid: true,
            axis: { ticks: { format: axisPesos } },
          },
        },
        tooltip: {
          use: tooltip,
          format: (point) =>
            `${point.datum.label}: ${formatPesos(point.datum.value)}`,
        },
      }),
    [bars],
  );
  return (
    <div style={palette}>
      <Chart definition={definition} height={190} ariaLabel={ariaLabel} />
    </div>
  );
}

/**
 * Amounts per Product, Category, or kind, as horizontal bars, largest first,
 * at most `limit` of them.
 */
export function RankedBars({
  bars,
  ariaLabel,
  limit = 8,
}: {
  bars: readonly Bar[];
  ariaLabel: string;
  limit?: number;
}) {
  const shown = useMemo(
    () =>
      bars.slice(0, limit).map(({ label, value }) => ({
        label,
        value,
        short: shortLabel(label),
      })),
    [bars, limit],
  );
  const definition = useMemo(
    () =>
      defineChart({
        marks: [
          barX(shown, {
            x: "value",
            y: "short",
            key: "label",
            radius: { end: 3 },
          }),
        ],
        scales: {
          x: {
            scale: scaleLinear,
            nice: true,
            grid: true,
            axis: { ticks: { format: axisPesos } },
          },
          y: { scale: () => scaleBand().padding(0.25) },
        },
        tooltip: {
          use: tooltip,
          format: (point) =>
            `${point.datum.label}: ${formatPesos(point.datum.value)}`,
        },
      }),
    [shown],
  );
  if (shown.length === 0) return null;
  return (
    <div style={palette}>
      <Chart
        definition={definition}
        height={36 + shown.length * 30}
        ariaLabel={ariaLabel}
      />
    </div>
  );
}

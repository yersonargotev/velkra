import { barX, barY, defineChart } from "@tanstack/charts";
import { Chart } from "@tanstack/charts/react";
import { scaleBand } from "@tanstack/charts/scales/band";
import { scaleLinear } from "@tanstack/charts/scales/linear";
import { tooltip } from "@tanstack/charts/tooltip";
import { useMemo } from "react";

import { formatPesos } from "@velkra/ui/lib/format";

/** One bar: what it names and its amount in pesos; null draws none. */
export type Bar = { label: string; value: number | null };

const decimal = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 1 });

/** An amount on an axis, as in "1,5 M" or "500 mil". */
function axisPesos(value: number) {
  const size = Math.abs(value);
  if (size >= 1_000_000) return `${decimal.format(value / 1_000_000)} M`;
  if (size >= 1_000) return `${decimal.format(value / 1_000)} mil`;
  return decimal.format(value);
}

/** The axis of amounts. */
const pesosAxis = {
  scale: scaleLinear,
  nice: true,
  grid: true,
  axis: { ticks: { format: axisPesos } },
};

/** A bar's tooltip, as in "15 dic: $ 85.000". */
const pesosTooltip = {
  use: tooltip,
  format: (point: { datum: Bar }) =>
    `${point.datum.label}: ${formatPesos(point.datum.value ?? 0)}`,
};

/** The brand color for every bar, set where the chart inherits its palette. */
const palette = {
  "--ts-chart-1": "var(--color-brand)",
  color: "var(--color-quiet)",
} as React.CSSProperties;

/** The most bars a ranking shows. */
const RANKED_MAX = 8;

/** The longest name a horizontal bar shows before cutting it. */
const LABEL_MAX = 16;

function shortLabel(label: string) {
  return label.length > LABEL_MAX ? `${label.slice(0, LABEL_MAX - 1)}…` : label;
}

/**
 * Amounts per day or month, as vertical bars in order: what the period's
 * figures do over time. A negative Estimated Margin goes below the line, and
 * an unknown one draws no bar.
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
          y: pesosAxis,
        },
        tooltip: pesosTooltip,
      }),
    [bars],
  );
  return (
    <div style={palette}>
      <Chart definition={definition} height={190} ariaLabel={ariaLabel} />
    </div>
  );
}

/** Amounts per Product, Category, or kind, as horizontal bars, the largest first. */
export function RankedBars({
  bars,
  ariaLabel,
}: {
  bars: readonly Bar[];
  ariaLabel: string;
}) {
  const shown = useMemo(
    () =>
      bars.slice(0, RANKED_MAX).map(({ label, value }) => ({
        label,
        value,
        short: shortLabel(label),
      })),
    [bars],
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
          x: pesosAxis,
          y: { scale: () => scaleBand().padding(0.25) },
        },
        tooltip: pesosTooltip,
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

import { useLiveQuery } from "@tanstack/react-db";
import { Link } from "@tanstack/react-router";
import { useState } from "react";

import { daysSinceLastClose } from "@velkra/core/daily-close";
import { Icon } from "@velkra/ui/components/icon";

import { openDailyCloseCollection } from "../../../adapters/daily-close-collection";

function days(n: number) {
  return n === 1 ? "1 día" : `${n} días`;
}

/**
 * Warns when the last Daily Close is a day old or more, or when records have
 * waited that long for a first one. It never blocks a Sale.
 */
export function CloseReminder({ link = false }: { link?: boolean }) {
  const { data: opened } = useLiveQuery((q) =>
    q.from({ open: openDailyCloseCollection }),
  );
  // Today, as of when the screen opened.
  const [now] = useState(() => new Date());
  const open = opened[0];
  const age = open ? daysSinceLastClose(open, now) : null;
  if (age === null || age < 1) return null;
  const text = open?.lastClose
    ? `Último cierre hace ${days(age)}`
    : `Sin cierre: hay registros de hace ${days(age)}`;
  const className =
    "flex items-center gap-2 rounded-xl bg-warn-soft px-3.5 py-2.5 text-[13px] font-semibold text-warn";
  return link ? (
    <Link to="/cierre" role="note" className={className}>
      <Icon name="lock" size={18} />
      <span className="flex-1">{text}</span>
      <span className="underline">Cerrar</span>
    </Link>
  ) : (
    <p role="note" className={className}>
      <Icon name="lock" size={18} />
      {text}
    </p>
  );
}

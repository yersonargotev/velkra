import type { ReactNode } from "react";

/** A price the Customer pays, on the yellow tag that hangs from a showroom piece. */
export function PriceTag({ children }: { children: ReactNode }) {
  return (
    <span className="relative inline-flex h-7 flex-none items-center rounded-r-md bg-tag pr-2 pl-5 text-[16px] font-price whitespace-nowrap text-ink [clip-path:polygon(10px_0,100%_0,100%_100%,10px_100%,0_50%)]">
      <span
        aria-hidden="true"
        className="absolute left-2 size-1.5 rounded-full bg-surface"
      />
      {children}
    </span>
  );
}

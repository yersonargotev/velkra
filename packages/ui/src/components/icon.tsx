const PATHS = {
  back: "M15 18l-6-6 6-6",
  plus: "M12 5v14M5 12h14",
  wallet: "M3 7h18v12H3zM3 7l3-3h12l3 3M16 13h2",
} as const;

/** A decorative stroke icon from the Variant A prototype. */
export function Icon({
  name,
  size = 20,
}: {
  name: keyof typeof PATHS;
  size?: number;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}

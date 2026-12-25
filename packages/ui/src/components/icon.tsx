const PATHS = {
  back: "M15 18l-6-6 6-6",
  bank: "M3 21h18M5 21V10M10 21V10M14 21V10M19 21V10M2 10l10-6 10 6z",
  backspace: "M21 5H8l-6 7 6 7h13zM17 9l-6 6M11 9l6 6",
  clip: "M9 4h6v3H9zM7 5H5v16h14V5h-2M9 12l2 2 4-4",
  flag: "M5 21V4M5 4h13l-3 4.5 3 4.5H5",
  history: "M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z",
  lock: "M6 11h12v10H6zM8 11V7a4 4 0 0 1 8 0v4",
  customer:
    "M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z",
  devices:
    "M4 4h9a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM17 7h3a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1h-3M8 17h1",
  phone:
    "M8 2h8a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zM11 18h2",
  users:
    "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75",
  wallet: "M3 7h18v12H3zM3 7l3-3h12l3 3M16 13h2",
  camera: "M4 7h4l2-3h4l2 3h4v13H4zM12 17a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z",
  chart: "M4 20V11M10 20V5M16 20v-6M2 20h20",
  check: "M5 13l4 4L19 7",
  inflow: "M12 3v12M7 10l5 5 5-5M4 21h16",
  transfer: "M4 8h15l-4-4M20 16H5l4 4",
  box: "M21 8l-9-5-9 5v8l9 5 9-5zM3 8l9 5 9-5M12 13v8",
  copy: "M9 9h11v11H9zM5 15H4V4h11v1",
  search: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM21 21l-5-5",
  plus: "M12 5v14M5 12h14",
  minus: "M5 12h14",
  chev: "M9 6l6 6-6 6",
  x: "M18 6L6 18M6 6l12 12",
  trash: "M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3",
  cart: "M3 4h2l3 12h11l2-8H7M9 20h.01M18 20h.01",
  shield: "M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6zM9 12l2 2 4-4",
  printer: "M6 9V3h12v6M6 18H4v-7h16v7h-2M8 14h8v7H8z",
  register: "M4 13h16v7H4zM6 13l2-6h8l2 6M9 7V3h6v4M10 17h4",
  receipt: "M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6M9 16h3",
  share: "M4 12v8h16v-8M12 3v12M7 8l5-5 5 5",
  tag: "M3 12V4h8l10 10-8 8zM7.5 8.5h.01",
  truck:
    "M3 6h11v10H3zM14 10h4l3 3v3h-7M7 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM17 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4z",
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

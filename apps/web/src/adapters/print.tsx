import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

/** CSS pixels per millimetre. */
const PX_PER_MM = 96 / 25.4;

/**
 * Shows `children`, and prints them alone when the page is printed, as
 * `window.print()` does through the browser's print dialog,
 * which on Android goes through the system print service: on paper as wide as
 * they are laid out, 58 mm for a receipt, and exactly as long as they are.
 * Only one Printable is on screen at a time.
 */
export function Printable({ children }: { children: ReactNode }) {
  const shown = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ width: number; height: number } | null>(
    null,
  );
  useLayoutEffect(() => {
    const element = shown.current;
    if (!element) return undefined;
    const measure = () =>
      setSize({
        width: Math.round(element.offsetWidth / PX_PER_MM),
        height: Math.ceil(element.offsetHeight / PX_PER_MM),
      });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return (
    <>
      <div ref={shown} className="w-fit">
        {children}
      </div>
      {createPortal(
        <div className="print-sheet">
          {size ? (
            <style>{`@page { size: ${size.width}mm ${size.height}mm; margin: 0; }`}</style>
          ) : null}
          {children}
        </div>,
        document.body,
      )}
    </>
  );
}

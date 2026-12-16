/**
 * One field per unit of a Serialized Product, for its serial: counting it,
 * receiving it, or selling it.
 */
export function SerialFields({
  name,
  serials,
  placeholder,
  onSerials,
}: {
  /** The Product's name, which labels each field as "Serial 1 de <name>". */
  name: string;
  /** What is typed for each unit, blank while missing. */
  serials: string[];
  placeholder: string;
  onSerials: (serials: string[]) => void;
}) {
  return serials.map((serial, unit) => (
    <input
      // Units have no identity but their place until a serial is typed.
      // oxlint-disable-next-line react/no-array-index-key
      key={unit}
      aria-label={`Serial ${unit + 1} de ${name}`}
      autoComplete="off"
      autoCapitalize="characters"
      spellCheck={false}
      placeholder={placeholder}
      className="h-10 w-full rounded-[10px] bg-sunk px-3 font-mono text-[14px] outline-0"
      value={serial}
      onChange={(event) =>
        onSerials(
          serials.map((current, i) =>
            i === unit ? event.target.value : current,
          ),
        )
      }
    />
  ));
}

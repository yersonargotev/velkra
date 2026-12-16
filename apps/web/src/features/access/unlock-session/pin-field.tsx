import { PIN_LENGTH } from "@velkra/core/access";

/** A personal PIN being set: its digits, hidden as they are typed. */
export function PinField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (pin: string) => void;
}) {
  return (
    <label className="mt-[18px] block">
      <span className="mb-1.5 block text-[13px] font-semibold">{label}</span>
      <input
        type="password"
        inputMode="numeric"
        autoComplete="off"
        maxLength={PIN_LENGTH}
        className="min-h-[46px] w-full rounded-[10px] bg-surface px-3 font-mono text-[20px] tracking-[0.3em] shadow-[0_0_0_1px_var(--color-line)] outline-0"
        value={value}
        onChange={(event) => onChange(event.target.value.replace(/\D/g, ""))}
      />
    </label>
  );
}

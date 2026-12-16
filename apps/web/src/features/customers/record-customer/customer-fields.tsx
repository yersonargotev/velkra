import type { CustomerDetailsInput } from "@velkra/core/customers";

const labelClass = "mt-[18px] mb-1.5 block text-[13px] font-semibold";
const inputClass =
  "min-h-[46px] w-full rounded-[10px] bg-surface px-3 text-[15px] shadow-[0_0_0_1px_var(--color-line)] outline-0";

const FIELDS: {
  name: keyof CustomerDetailsInput;
  label: string;
  inputMode?: "tel" | "text";
  placeholder?: string;
}[] = [
  { name: "name", label: "Nombre" },
  {
    name: "phone",
    label: "Teléfono",
    inputMode: "tel",
    placeholder: "Ej.: 300 123 4567",
  },
  { name: "address", label: "Dirección (opcional)" },
  { name: "identityDocument", label: "Documento de identidad (opcional)" },
];

/** A Customer's details: name and phone required, address and identity document optional. */
export function CustomerFields({
  values,
  onChange,
}: {
  values: CustomerDetailsInput;
  onChange: (name: keyof CustomerDetailsInput, value: string) => void;
}) {
  return FIELDS.map((field) => (
    <label key={field.name} className="block">
      <span className={labelClass}>{field.label}</span>
      <input
        autoComplete="off"
        inputMode={field.inputMode}
        placeholder={field.placeholder}
        className={inputClass}
        value={values[field.name]}
        onChange={(event) => onChange(field.name, event.target.value)}
      />
    </label>
  ));
}

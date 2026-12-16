import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import {
  type ActivityEntry,
  type ActivityPerson,
  filterActivity,
} from "@velkra/core/oversight";
import { Icon } from "@velkra/ui/components/icon";
import { formatBogotaDateTime } from "@velkra/ui/lib/format";

import { useActivityHistory } from "../../../adapters/activity-history";
import { devicePrefixes, listDevices } from "../../../adapters/enrollment";

/** What each kind of Business Event is called; an unknown kind shows as stored. */
const KINDS: Record<string, string> = {
  UserCreated: "Usuario creado",
  UserPinChanged: "PIN cambiado",
  UserRemoved: "Usuario quitado",
  ExpenseRecorded: "Gasto registrado",
  ExpenseCategoryCreated: "Categoría de gasto creada",
  ExpenseCategoryRenamed: "Categoría de gasto renombrada",
  ExpenseCategoryDeactivated: "Categoría de gasto desactivada",
  TransferAccountCreated: "Cuenta creada",
  TransferAccountRenamed: "Cuenta renombrada",
  TransferAccountDeactivated: "Cuenta desactivada",
  CustomerRecorded: "Cliente registrado",
  CustomerEdited: "Cliente editado",
  CustomerAnonymized: "Cliente anonimizado",
  CashMovementRecorded: "Movimiento de caja registrado",
  CashMovementVoided: "Movimiento de caja anulado",
  PhotoTaken: "Foto adjunta",
};

function kindLabel(kind: string) {
  return KINDS[kind] ?? kind;
}

function personName(person: ActivityPerson) {
  return person.name ?? "Usuario desconocido";
}

const labelClass = "mb-1.5 block text-[13px] font-semibold";
const inputClass =
  "min-h-[46px] w-full rounded-[10px] bg-surface px-3 text-[15px] shadow-[0_0_0_1px_var(--color-line)] outline-0";

/**
 * The Administrator's Activity History: who recorded, corrected, or
 * authorized each record, on which Device, and when, newest first, filtered
 * by person, kind, and date. Everything comes from this Device's events, so
 * it works offline.
 */
export function ActivityHistory({ onBack }: { onBack: () => void }) {
  const history = useActivityHistory();
  const entries = history.data?.ok ? history.data.entries : [];
  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  // Online, the Store's list names every Device; offline, the last one fetched.
  const devices = useQuery({
    queryKey: ["devices"],
    queryFn: listDevices,
    networkMode: "always",
    retry: false,
  });
  const prefixes = devicePrefixes(
    devices.data?.ok ? devices.data.devices : null,
  );
  const [userId, setUserId] = useState("");
  const [type, setType] = useState("");
  const [date, setDate] = useState("");

  const people = new Map<string, string>();
  for (const entry of entries)
    for (const person of [entry.by, entry.authorization?.by])
      if (person) people.set(person.id, personName(person));
  const types = [...new Set(entries.map((entry) => entry.type))].toSorted(
    (a, b) => kindLabel(a).localeCompare(kindLabel(b), "es"),
  );
  const shown = filterActivity(entries, { userId, type, date });
  const filtered = Boolean(userId || type || date);

  return (
    <div className="flex min-h-svh flex-col">
      <header className="grid grid-cols-[44px_1fr_44px] items-center px-2 pt-0.5 pb-2">
        <button
          type="button"
          aria-label="Volver"
          className="inline-flex size-11 items-center justify-center rounded-xl text-ink"
          onClick={onBack}
        >
          <Icon name="back" />
        </button>
        <div className="text-center">
          <h1 className="text-base font-bold">Actividad</h1>
          <p className="text-xs text-quiet">Quién hizo qué, dónde y cuándo</p>
        </div>
      </header>

      <div className="flex flex-1 flex-col gap-4 px-4 pt-1 pb-8">
        <fieldset
          aria-label="Filtros"
          className="grid grid-cols-2 gap-x-2.5 gap-y-3"
        >
          <label className="col-span-2 block">
            <span className={labelClass}>Persona</span>
            <select
              className={inputClass}
              value={userId}
              onChange={(event) => setUserId(event.target.value)}
            >
              <option value="">Todas</option>
              {[...people]
                .toSorted(([, a], [, b]) => a.localeCompare(b, "es"))
                .map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
            </select>
          </label>
          <label className="block">
            <span className={labelClass}>Tipo</span>
            <select
              className={inputClass}
              value={type}
              onChange={(event) => setType(event.target.value)}
            >
              <option value="">Todos</option>
              {types.map((value) => (
                <option key={value} value={value}>
                  {kindLabel(value)}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className={labelClass}>Fecha</span>
            <input
              type="date"
              className={inputClass}
              value={date}
              onChange={(event) => setDate(event.target.value)}
            />
          </label>
          {filtered ? (
            <button
              type="button"
              className="col-span-2 min-h-11 rounded-xl bg-sunk text-[14px] font-semibold"
              onClick={() => {
                setUserId("");
                setType("");
                setDate("");
              }}
            >
              Quitar filtros
            </button>
          ) : null}
        </fieldset>

        <section aria-labelledby="activity-title">
          <h2
            id="activity-title"
            className="mb-2 text-[13px] font-semibold text-quiet"
          >
            Registros ({shown.length})
          </h2>
          {history.isSuccess && shown.length === 0 ? (
            <p className="px-3 py-5 text-center text-[13px] leading-[1.45] text-quiet">
              {filtered
                ? "Ningún registro coincide con los filtros."
                : "Aún no hay actividad."}
            </p>
          ) : (
            <ul className="flex flex-col gap-1.5">
              {shown.map((entry) => (
                <li
                  key={entry.id}
                  className="rounded-xl bg-surface px-3 py-[11px] text-xs leading-[1.5] text-quiet shadow-[0_0_0_1px_var(--color-line)]"
                >
                  <strong className="block text-sm text-ink">
                    {kindLabel(entry.type)}
                  </strong>
                  <span className="block">
                    {personName(entry.by)} ·{" "}
                    {deviceName(prefixes, entry.deviceId)}
                  </span>
                  <span className="block">
                    Registrado: {formatBogotaDateTime(entry.deviceTime)}
                  </span>
                  <span className="block">{arrival(entry)}</span>
                  {entry.correction ? (
                    <span className="block text-ink">
                      Corrige: {corrected(byId.get(entry.correction.corrects))}{" "}
                      · Motivo: {entry.correction.reason ?? "sin motivo"}
                    </span>
                  ) : null}
                  {entry.authorization ? (
                    <span className="block text-ink">
                      Autorizó: {personName(entry.authorization.by)} · Motivo:{" "}
                      {entry.authorization.reason}
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

function deviceName(prefixes: Record<string, string>, deviceId: string) {
  const prefix = prefixes[deviceId];
  return prefix ? `Teléfono ${prefix}` : "Teléfono sin identificar";
}

/** The record a correction corrects, as its own row names it. */
function corrected(entry: ActivityEntry | undefined) {
  return entry
    ? `${kindLabel(entry.type)}, ${formatBogotaDateTime(entry.deviceTime)}`
    : "un registro que este teléfono no tiene";
}

/** When the Store acknowledged the event, once this Device has the stamp. */
function arrival(entry: ActivityEntry) {
  return entry.arrivedAt
    ? `Sincronizado: ${formatBogotaDateTime(entry.arrivedAt)}`
    : "Sincronización sin confirmar";
}

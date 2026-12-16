import { useState } from "react";

import type { User } from "@velkra/core/access";
import { Icon } from "@velkra/ui/components/icon";
import { cn } from "@velkra/ui/lib/utils";

import { unlock } from "../../../adapters/session";

const PIN_LENGTH = 4;
const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "", "0", "del"];

/** A User types their PIN; it is checked on the fourth digit, offline. */
export function PinPad({ user, onBack }: { user: User; onBack: () => void }) {
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);

  async function press(digit: string) {
    if (checking || pin.length >= PIN_LENGTH) return;
    const next = pin + digit;
    setPin(next);
    setError(null);
    if (next.length < PIN_LENGTH) return;
    setChecking(true);
    const result = await unlock(user.id, next);
    // An unlocked session replaces this screen.
    if (result.ok) return;
    setChecking(false);
    setPin("");
    setError("PIN incorrecto. Intenta de nuevo.");
  }

  return (
    <main className="mx-auto flex min-h-svh max-w-md flex-col px-4 pt-0.5 pb-8">
      <header className="grid grid-cols-[44px_1fr_44px] items-center pb-2">
        <button
          type="button"
          aria-label="Elegir otro usuario"
          className="inline-flex size-11 items-center justify-center rounded-xl text-ink"
          onClick={onBack}
        >
          <Icon name="back" />
        </button>
      </header>
      <h1 className="text-center text-2xl font-semibold">Hola, {user.name}</h1>
      <p className="mt-2 text-center text-sm text-quiet">
        {checking ? "Verificando…" : "Escribe tu PIN"}
      </p>
      <p className="sr-only">
        PIN: {pin.length} de {PIN_LENGTH} dígitos
      </p>
      <div aria-hidden="true" className="mt-4 flex justify-center gap-4">
        {Array.from({ length: PIN_LENGTH }, (_, i) => (
          <i
            key={i}
            className={cn(
              "size-3.5 rounded-full shadow-[inset_0_0_0_2px_var(--color-faint)]",
              i < pin.length && "bg-brand shadow-none",
            )}
          />
        ))}
      </div>
      {error ? (
        <p
          role="alert"
          className="mt-4 rounded-xl bg-bad-soft px-3.5 py-2.5 text-center text-[13px] font-medium text-bad"
        >
          {error}
        </p>
      ) : null}
      <div className="mt-6 grid grid-cols-3 gap-2">
        {KEYS.map((key) =>
          key === "" ? (
            <span key="blank" />
          ) : key === "del" ? (
            <button
              key={key}
              type="button"
              aria-label="Borrar"
              disabled={checking}
              className="inline-flex min-h-[52px] items-center justify-center rounded-xl bg-sunk"
              onClick={() => {
                setPin(pin.slice(0, -1));
                setError(null);
              }}
            >
              <Icon name="backspace" size={22} />
            </button>
          ) : (
            <button
              key={key}
              type="button"
              disabled={checking}
              className="min-h-[52px] rounded-xl bg-sunk text-xl font-semibold"
              onClick={() => void press(key)}
            >
              {key}
            </button>
          ),
        )}
      </div>
    </main>
  );
}

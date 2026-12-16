import { Icon } from "@velkra/ui/components/icon";
import { cn } from "@velkra/ui/lib/utils";

import { compressPhoto } from "../../../adapters/photo";

const photoButton =
  "flex w-full items-center gap-2.5 rounded-xl p-3 text-left text-sm";

/**
 * Takes or picks a Product's one photo and compresses it on the Device.
 * `label` names the action, as "Agregar foto (opcional)".
 */
export function PhotoPicker({
  label,
  onPhoto,
  onError,
}: {
  label: string;
  onPhoto: (photo: string) => void;
  onError: (message: string) => void;
}) {
  return (
    <label
      className={cn(
        photoButton,
        "cursor-pointer text-quiet shadow-[inset_0_0_0_1.5px_var(--color-line)] has-focus-visible:outline-2",
      )}
    >
      <Icon name="camera" />
      <span>{label}</span>
      <input
        type="file"
        accept="image/*"
        capture="environment"
        className="sr-only"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (!file) return;
          compressPhoto(file).then(onPhoto, () =>
            onError("No se pudo leer la foto. Intenta de nuevo."),
          );
        }}
      />
    </label>
  );
}

/** The photo taken for a new Product; tapping it removes it. */
export function TakenPhoto({
  photo,
  onRemove,
}: {
  photo: string;
  onRemove: () => void;
}) {
  return (
    <button
      type="button"
      className={cn(photoButton, "bg-ok-soft text-ok")}
      onClick={onRemove}
    >
      <Icon name="check" />
      <span className="flex-1">
        Foto del producto adjunta · tocar para quitar
      </span>
      <img src={photo} alt="" className="size-10 rounded-md object-cover" />
    </button>
  );
}

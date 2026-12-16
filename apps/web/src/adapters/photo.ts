import { isPhoto, readPhoto } from "@velkra/core/photos";

import { deviceEvents } from "./device-ports";

/** The longest side of a stored photo, in pixels: enough to read a receipt. */
const MAX_SIDE = 1280;

/**
 * A photo from the camera or gallery, scaled down and compressed to a JPEG
 * data URL a record can keep. Throws when the file is not a readable image.
 */
export async function compressPhoto(file: Blob) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  for (const quality of [0.7, 0.5, 0.3]) {
    const photo = canvas.toDataURL("image/jpeg", quality);
    if (isPhoto(photo)) return photo;
  }
  throw new Error("The photo is too large even compressed.");
}

/** A stored photo by id, or null when this Device does not have it yet. */
export function photoById(id: string) {
  return readPhoto({ events: deviceEvents }, id);
}

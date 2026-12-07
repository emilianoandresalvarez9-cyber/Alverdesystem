import { getSupabase } from "../../shared/supabase/client";
import { fitInside, photoPath, photoProblem } from "./showcaseRules";

/** La foto elegida, achicada y pasada a WebP en el navegador antes de subirla. */
export async function toWebp(file: Blob): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const { width, height } = fitInside(bitmap.width, bitmap.height);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  // Safari puede no saber hacer WebP y devuelve PNG: entonces va en JPEG, que pesa poco igual.
  const webp = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", 0.86));
  const blob = webp?.type === "image/webp" ? webp : await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.86));
  if (!blob) throw new Error("No se pudo preparar la foto. Probá con otra.");
  return blob;
}

/** Sube la foto de un producto a un bucket y devuelve su ruta (<producto>/<número>.webp). */
export async function uploadPhoto(bucket: string, productId: string, file: File): Promise<string> {
  const problem = photoProblem(file);
  if (problem) throw new Error(problem);
  const blob = await toWebp(file);
  const path = photoPath(productId, Date.now(), blob.type === "image/jpeg" ? "jpg" : "webp");
  const { error } = await getSupabase().storage.from(bucket).upload(path, blob, { contentType: blob.type });
  if (error) throw new Error(`No se pudo subir la foto: ${error.message}`);
  return path;
}

/** Borra fotos que ya no se usan. Si falla no se frena lo que se estaba haciendo: queda una foto de más. */
export async function removePhotos(bucket: string, paths: string[]): Promise<boolean> {
  if (paths.length === 0) return true;
  const { error } = await getSupabase().storage.from(bucket).remove(paths);
  return !error;
}

export function photoUrl(bucket: string, path: string): string {
  return getSupabase().storage.from(bucket).getPublicUrl(path).data.publicUrl;
}

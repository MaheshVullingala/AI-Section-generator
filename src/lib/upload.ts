"use client";
import { supabase } from "./supabase";

/** Images people add to templates live here (public, so exported code can link to them). */
export const IMAGE_BUCKET = "forma-images";
const TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];
const MAX_BYTES = 5 * 1024 * 1024;

/** Downscales big photos (keeping PNG transparency), returning a blob ready to upload. */
async function shrink(file: File, max = 2000): Promise<Blob> {
  if (file.type === "image/gif") return file;
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  if (scale === 1 && file.size <= MAX_BYTES) {
    bitmap.close();
    return file;
  }
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const type = file.type === "image/jpeg" ? "image/jpeg" : "image/png";
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Could not read that image."))), type, 0.85));
}

const blobToDataUrl = (b: Blob) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new Error("Could not read that image."));
    r.readAsDataURL(b);
  });

/**
 * Uploads an image and returns its URL. With Supabase it goes to the forma-images
 * bucket under the person's own folder; without it (local development) it stays inline.
 */
export async function uploadImage(file: File): Promise<string> {
  if (!TYPES.includes(file.type)) throw new Error("Use a JPG, PNG, WebP or GIF image.");
  const blob = await shrink(file);
  if (blob.size > MAX_BYTES) throw new Error("That image is over 5 MB even after resizing. Try a smaller one.");
  if (!supabase) return blobToDataUrl(blob);
  const { data: user } = await supabase.auth.getUser();
  if (!user.user) throw new Error("Please sign in again to upload images.");
  const ext = blob.type === "image/jpeg" ? "jpg" : blob.type.split("/")[1];
  const path = `${user.user.id}/${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const { error } = await supabase.storage.from(IMAGE_BUCKET).upload(path, blob, { contentType: blob.type, cacheControl: "31536000" });
  if (error) throw new Error(/bucket not found/i.test(error.message) ? "Image storage isn't set up yet. An admin needs to run supabase/templates.sql." : error.message);
  return supabase.storage.from(IMAGE_BUCKET).getPublicUrl(path).data.publicUrl;
}

import type { Response } from "express";
import multer from "multer";
import rateLimit from "express-rate-limit";
import type { Readable } from "node:stream";
import type { AuthedRequest } from "../middleware/requireAuth.ts";
import { storage } from "./storage.ts";
import { makeThumbnail, thumbnailKeyFor } from "./thumbnail.ts";
import { photoStorageKeys } from "./storageDeletes.ts";
import { isAllowedImageType } from "./imageType.ts";

// Shared by every route that accepts image uploads (shift report photos,
// feedback screenshots).

// Long enough to outlast a page view; the frontend re-signs on an <img> error.
export const SIGNED_URL_TTL_SECONDS = 15 * 60;

export const imageUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    cb(null, file.mimetype.startsWith("image/"));
  },
});

// Per-user, not per-IP: uploads are authenticated, and volunteers on a shared
// shelter connection would otherwise share one bucket.
export const uploadLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 200,
  keyGenerator: (req) => (req as AuthedRequest).session.user.id,
});

// Stored files are served from the API origin, so a script-capable type (SVG,
// HTML) opened directly would run with the viewer's session. Uploads are
// sniffed on the way in; this also neutralizes anything stored before that.
export function sendImageFile(
  res: Response,
  file: { stream: Readable; contentType: string },
  disposition: string,
) {
  res.setHeader(
    "Content-Type",
    isAllowedImageType(file.contentType) ? file.contentType : "application/octet-stream",
  );
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
  res.setHeader("Content-Disposition", disposition);
  file.stream.pipe(res);
}

/** `<prefix>/<uuid>-<sanitized original name>`. */
export function buildImageKey(prefix: string, originalName: string): string {
  const safeName = originalName.replace(/[^a-zA-Z0-9._-]/g, "_");
  return `${prefix}/${crypto.randomUUID()}-${safeName}`;
}

/** `?size=thumb` → the small copy (falling back to the original); anything else → the original. */
export function viewKey(
  image: { storageKey: string; thumbnailKey: string | null },
  size: unknown,
): string {
  return size === "thumb" ? (image.thumbnailKey ?? image.storageKey) : image.storageKey;
}

/**
 * Writes the original and a thumbnail to storage. Returns the thumbnail key,
 * or null if the thumbnail couldn't be made (views fall back to the original).
 */
export async function storeImage(
  key: string,
  buffer: Buffer,
  contentType: string,
  logTag: string,
): Promise<string | null> {
  await storage.put(key, buffer, contentType);
  try {
    const thumbnail = await makeThumbnail(buffer);
    await storage.put(thumbnailKeyFor(key), thumbnail, "image/jpeg");
    return thumbnailKeyFor(key);
  } catch (error) {
    console.error(`[${logTag}] thumbnail for ${key} failed:`, error);
    return null;
  }
}

/**
 * Removes objects that no row will ever point at (the row insert failed),
 * rather than leaving them for the reconcile script.
 */
export async function discardStoredImage(key: string, thumbnailKey: string | null): Promise<void> {
  await Promise.allSettled(
    photoStorageKeys([{ storageKey: key, thumbnailKey }]).map((k) => storage.delete(k)),
  );
}

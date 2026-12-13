import { Router, type Response } from "express";
import { updatePhotoTagsSchema } from "shared/schemas/photos.ts";
import { CatEntryType } from "shared/constants/catEntryType.ts";
import { LocationRole } from "shared/constants/locationRole.ts";
import { currentUser } from "../middleware/requireAuth.ts";
import { validate } from "../lib/validate.ts";
import { prisma } from "../lib/prisma.ts";
import { isUniqueViolation } from "../lib/prismaErrors.ts";
import { storage } from "../lib/storage.ts";
import { photoStorageKeys, queueStorageDeletes } from "../lib/storageDeletes.ts";
import { ZipArchive } from "archiver";
import { buildPhotoFilename, uniqueFilename } from "../lib/photoFilename.ts";
import { parsePaging } from "../lib/reportQueries.ts";
import { photoBrowseWhere, visiblePhoto } from "../lib/photoBrowse.ts";
import { detectImageType } from "../lib/imageType.ts";
import {
  SIGNED_URL_TTL_SECONDS,
  buildImageKey,
  discardStoredImage,
  imageUpload,
  sendImageFile,
  storeImage,
  uploadLimiter,
  viewKey,
} from "../lib/imageUpload.ts";
import {
  activeLocation,
  requireLocation,
  requireLocationAdmin,
} from "../middleware/requireLocation.ts";

const router = Router();

// Every route acts in the request's location (X-Location-Id); see requireLocation.
router.use(requireLocation);

const photoInclude = {
  tags: { include: { cat: { select: { id: true, name: true } } } },
  uploadedBy: { select: { id: true, name: true } },
} as const;

function parseCatIds(raw: unknown): number[] {
  if (typeof raw !== "string" || raw.trim() === "") return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((id) => Number(id)).filter((id) => Number.isInteger(id) && id > 0);
  } catch {
    return [];
  }
}

const CLIENT_UPLOAD_ID = /^[A-Za-z0-9-]{8,64}$/;

// undefined = not sent (older clients), null = sent but malformed.
function parseClientUploadId(raw: unknown): string | null | undefined {
  if (raw === undefined || raw === "") return undefined;
  return typeof raw === "string" && CLIENT_UPLOAD_ID.test(raw) ? raw : null;
}

// Multipart fields arrive as plain strings, so this route validates by hand
// (shape-checking req.body/req.file) rather than through the shared `validate`
// helper, which is built around zod-parsing a JSON body.
router.post("/", uploadLimiter, imageUpload.single("photo"), async (req, res: Response) => {
  if (!req.file) {
    res.status(400).json({ error: "No photo file uploaded" });
    return;
  }

  const contentType = detectImageType(req.file.buffer);
  if (!contentType) {
    res.status(415).json({ error: "Photo must be a JPEG, PNG, GIF, WebP, or HEIC image" });
    return;
  }

  const user = currentUser(req);
  const location = activeLocation(req);
  const isAdmin = location.role === LocationRole.Admin;

  // No shiftReportId = a standalone photo from the Photos page, which anyone
  // signed in may upload. With one, only the report's author or an Admin.
  let shiftReportId: number | null = null;
  if (req.body.shiftReportId !== undefined && req.body.shiftReportId !== "") {
    shiftReportId = Number(req.body.shiftReportId);
    if (!Number.isInteger(shiftReportId) || shiftReportId <= 0) {
      res.status(400).json({ error: "Invalid shiftReportId" });
      return;
    }
    const shiftReport = await prisma.shiftReport.findUnique({
      where: { id: shiftReportId, locationId: location.id },
    });
    if (!shiftReport) {
      res.status(404).json({ error: "Shift report not found" });
      return;
    }
    if (shiftReport.authorId !== user.id && !isAdmin) {
      res.status(403).json({ error: "Only the report's author or an Admin can add photos to it" });
      return;
    }
  }

  const clientUploadId = parseClientUploadId(req.body.clientUploadId);
  if (clientUploadId === null) {
    res.status(400).json({ error: "Invalid clientUploadId" });
    return;
  }

  // The same queued photo sent twice (a retry after a lost response, or two
  // saves racing) returns the photo already stored instead of a duplicate.
  if (clientUploadId !== undefined) {
    const existing = await prisma.photo.findUnique({
      where: { clientUploadId },
      include: photoInclude,
    });
    if (existing) {
      if (existing.shiftReportId !== shiftReportId || existing.locationId !== location.id) {
        res.status(409).json({ error: "clientUploadId already used for another report" });
        return;
      }
      res.status(200).json({ photo: existing });
      return;
    }
  }

  let catEntryId: number | undefined;
  if (req.body.catEntryId !== undefined && req.body.catEntryId !== "") {
    if (shiftReportId === null) {
      res.status(400).json({ error: "catEntryId requires a shiftReportId" });
      return;
    }
    catEntryId = Number(req.body.catEntryId);
    if (!Number.isInteger(catEntryId) || catEntryId <= 0) {
      res.status(400).json({ error: "Invalid catEntryId" });
      return;
    }
  }

  const catEntry =
    catEntryId !== undefined
      ? await prisma.catEntry.findUnique({ where: { id: catEntryId } })
      : null;
  if (catEntryId !== undefined && (!catEntry || catEntry.shiftReportId !== shiftReportId)) {
    res.status(404).json({ error: "Cat entry not found on this report" });
    return;
  }

  // Auto-tag the entry's own cat for an Individual entry; a KennelMates entry has no
  // single "this entry's cat" to derive from, so the client must pass catIds.
  const tagCatIds = new Set(parseCatIds(req.body.catIds));
  if (catEntry?.entryType === CatEntryType.Individual && catEntry.catId !== null) {
    tagCatIds.add(catEntry.catId);
  }

  if (tagCatIds.size > 0) {
    const cats = await prisma.cat.findMany({
      where: { id: { in: [...tagCatIds] }, locationId: location.id },
    });
    if (cats.length !== tagCatIds.size) {
      res.status(404).json({ error: "One or more tagged cats not found" });
      return;
    }
  }

  const key = buildImageKey(
    shiftReportId === null ? "standalone-photos" : `shift-reports/${shiftReportId}`,
    req.file.originalname,
  );
  const thumbnailKey = await storeImage(key, req.file.buffer, contentType, "photos");

  let photo;
  try {
    photo = await prisma.photo.create({
      data: {
        locationId: location.id,
        shiftReportId,
        uploadedById: user.id,
        catEntryId: catEntryId ?? null,
        storageKey: key,
        thumbnailKey,
        clientUploadId: clientUploadId ?? null,
        tags: { create: [...tagCatIds].map((catId) => ({ catId })) },
      },
      include: photoInclude,
    });
  } catch (error) {
    await discardStoredImage(key, thumbnailKey);
    // Lost the race to an identical concurrent upload: return the winner.
    if (clientUploadId !== undefined && isUniqueViolation(error)) {
      const winner = await prisma.photo.findUnique({
        where: { clientUploadId },
        include: photoInclude,
      });
      if (winner && winner.shiftReportId === shiftReportId && winner.locationId === location.id) {
        res.status(200).json({ photo: winner });
        return;
      }
    }
    throw error;
  }

  res.status(201).json({ photo });
});

const browseInclude = {
  ...photoInclude,
  shiftReport: { select: { id: true, date: true, shiftType: true } },
} as const;

function photoFilename(photo: {
  shiftReport: { date: Date; shiftType: string | null } | null;
  uploadedAt: Date;
  tags: { cat: { name: string } }[];
  storageKey: string;
}): string {
  return buildPhotoFilename({
    date: photo.shiftReport?.date ?? photo.uploadedAt,
    shiftType: photo.shiftReport?.shiftType ?? null,
    standalone: photo.shiftReport === null,
    catNames: photo.tags.map((t) => t.cat.name),
    storageKey: photo.storageKey,
  });
}

router.get("/", async (req, res: Response) => {
  const where = photoBrowseWhere(req.query, activeLocation(req).id);
  if (!where) {
    res.status(400).json({ error: "Invalid filter value" });
    return;
  }

  // total lets the grid show "Page X of Y" without fetching every photo.
  const [photos, total] = await prisma.$transaction([
    prisma.photo.findMany({
      where,
      include: browseInclude,
      orderBy: [{ uploadedAt: "desc" }, { id: "desc" }],
      ...parsePaging(req.query),
    }),
    prisma.photo.count({ where }),
  ]);

  res.json({ photos, total });
});

// Everyone who has a browsable photo (see visiblePhoto), for the browse view's
// uploader filter. Includes deactivated users so their photos stay findable.
router.get("/uploaders", async (req, res: Response) => {
  const uploaders = await prisma.user.findMany({
    where: {
      uploadedPhotos: { some: { AND: [visiblePhoto, { locationId: activeLocation(req).id }] } },
    },
    select: { id: true, name: true },
    orderBy: [{ name: "asc" }, { id: "asc" }],
  });
  res.json({ uploaders });
});

// Admin-only bulk download of the original files matching the same filter as
// the browse view. Declared before "/:id/..." routes for clarity.
router.get("/download-zip", requireLocationAdmin, async (req, res: Response) => {
  const where = photoBrowseWhere(req.query, activeLocation(req).id);
  if (!where) {
    res.status(400).json({ error: "Invalid filter value" });
    return;
  }

  const photos = await prisma.photo.findMany({
    where,
    include: browseInclude,
    orderBy: [{ uploadedAt: "desc" }, { id: "desc" }],
  });
  if (photos.length === 0) {
    res.status(404).json({ error: "No photos match this filter" });
    return;
  }

  const archive = new ZipArchive({ zlib: { level: 1 } });
  archive.on("error", () => res.destroy());
  res.setHeader("Content-Type", "application/zip");
  res.setHeader("Content-Disposition", 'attachment; filename="photos.zip"');
  archive.pipe(res);

  const used = new Set<string>();
  for (const photo of photos) {
    const file = await storage.get(photo.storageKey);
    if (!file) continue;
    const name = uniqueFilename(photoFilename(photo), used);
    archive.append(file.stream, { name });
  }
  await archive.finalize();
});

router.get("/:id/download", requireLocationAdmin, async (req, res: Response) => {
  const id = Number(req.params.id);

  const photo = await prisma.photo.findUnique({
    where: { id, locationId: activeLocation(req).id },
    include: browseInclude,
  });
  if (!photo) {
    res.status(404).json({ error: "Photo not found" });
    return;
  }

  const file = await storage.get(photo.storageKey);
  if (!file) {
    res.status(404).json({ error: "Photo file not found in storage" });
    return;
  }

  const name = photoFilename(photo);
  sendImageFile(res, file, `attachment; filename="${name}"`);
});

// A short-lived direct-from-bucket URL, so image bytes skip the API entirely.
// `{ url: null }` means storage can't sign (local disk in dev): use /file.
/**
 * A photo this location may look at: its own, or one taken at another of the
 * organization's locations of a cat that has since moved here (shown in that
 * cat's history). Changing or downloading one stays with its own location.
 */
async function findViewablePhoto(id: number, locationId: number) {
  const photo = await prisma.photo.findUnique({ where: { id } });
  if (!photo || photo.locationId === locationId) return photo;
  const tags = await prisma.photoCatTag.findMany({ where: { photoId: photo.id } });
  const catsHere = await prisma.cat.count({
    where: { id: { in: tags.map((t) => t.catId) }, locationId },
  });
  return catsHere > 0 ? photo : null;
}

router.get("/:id/url", async (req, res: Response) => {
  const id = Number(req.params.id);

  const photo = await findViewablePhoto(id, activeLocation(req).id);
  if (!photo) {
    res.status(404).json({ error: "Photo not found" });
    return;
  }

  const url = await storage.signedUrl(viewKey(photo, req.query.size), SIGNED_URL_TTL_SECONDS);
  res.json({ url });
});

router.get("/:id/file", async (req, res: Response) => {
  const id = Number(req.params.id);

  const photo = await findViewablePhoto(id, activeLocation(req).id);
  if (!photo) {
    res.status(404).json({ error: "Photo not found" });
    return;
  }

  const file = await storage.get(viewKey(photo, req.query.size));
  if (!file) {
    res.status(404).json({ error: "Photo file not found in storage" });
    return;
  }

  sendImageFile(res, file, "inline");
});

router.put("/:id/tags", async (req, res: Response) => {
  const id = Number(req.params.id);
  const user = currentUser(req);

  const photo = await prisma.photo.findUnique({
    where: { id, locationId: activeLocation(req).id },
  });
  if (!photo) {
    res.status(404).json({ error: "Photo not found" });
    return;
  }
  if (photo.uploadedById !== user.id && activeLocation(req).role !== LocationRole.Admin) {
    res.status(403).json({ error: "Only the uploader or an Admin can edit this photo's tags" });
    return;
  }

  const data = validate(updatePhotoTagsSchema, req.body, res);
  if (!data) return;

  if (data.catIds.length > 0) {
    const cats = await prisma.cat.findMany({
      where: { id: { in: data.catIds }, locationId: photo.locationId },
    });
    if (cats.length !== data.catIds.length) {
      res.status(404).json({ error: "One or more cats not found" });
      return;
    }
  }

  const updated = await prisma.$transaction(async (tx) => {
    await tx.photoCatTag.deleteMany({ where: { photoId: id } });
    if (data.catIds.length > 0) {
      await tx.photoCatTag.createMany({
        data: data.catIds.map((catId) => ({ photoId: id, catId })),
      });
    }
    return tx.photo.findUniqueOrThrow({ where: { id }, include: photoInclude });
  });

  res.json({ photo: updated });
});

// Same rule as editing tags: the uploader or any Admin. The files are queued
// in the same transaction and removed by the storage-delete outbox.
router.delete("/:id", async (req, res: Response) => {
  const id = Number(req.params.id);
  const user = currentUser(req);

  const photo = await prisma.photo.findUnique({
    where: { id, locationId: activeLocation(req).id },
  });
  if (!photo) {
    res.status(404).json({ error: "Photo not found" });
    return;
  }
  if (photo.uploadedById !== user.id && activeLocation(req).role !== LocationRole.Admin) {
    res.status(403).json({ error: "Only the uploader or an Admin can delete this photo" });
    return;
  }

  await prisma.$transaction(async (tx) => {
    await tx.photo.delete({ where: { id } });
    await queueStorageDeletes(tx, photoStorageKeys([photo]));
  });

  res.json({ message: "Photo deleted" });
});

export default router;

import { Router, type Request, type Response } from "express";
import {
  adminFeedbackUpdateSchema,
  createFeedbackSchema,
  feedbackCommentSchema,
  updateFeedbackSchema,
} from "shared/schemas/feedback.ts";
import {
  FeedbackPriority,
  FeedbackStatus,
  FeedbackType,
  MAX_FEEDBACK_ATTACHMENTS,
  OPEN_FEEDBACK_STATUSES,
} from "shared/constants/feedback.ts";
import { LocationRole } from "shared/constants/locationRole.ts";
import { currentUser } from "../middleware/requireAuth.ts";
import { validate } from "../lib/validate.ts";
import { prisma } from "../lib/prisma.ts";
import { storage } from "../lib/storage.ts";
import { parsePaging } from "../lib/reportQueries.ts";
import { photoStorageKeys, queueStorageDeletes } from "../lib/storageDeletes.ts";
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
import type { Prisma } from "../generated/prisma/client.ts";
import {
  activeLocation,
  requireLocation,
  requireLocationAdmin,
  requireSuperAdmin,
} from "../middleware/requireLocation.ts";

// Bug reports and enhancement requests about the app. A Volunteer sees and
// comments on only their own items; a location's Admins see that location's
// items; the super admin (the dev team) sees everything, triages status and
// priority, and keeps internal notes that are never sent to anyone else. Items
// you can't see are reported as 404, not 403, so ids don't leak.

const router = Router();

// Every route acts in the request's location (X-Location-Id); see requireLocation.
router.use(requireLocation);

/** Who is asking, and from which location. */
interface Viewer {
  id: string;
  isSuperAdmin: boolean;
  locationId: number;
  isLocationAdmin: boolean;
}

function viewerOf(req: Request): Viewer {
  const user = currentUser(req);
  const location = activeLocation(req);
  return {
    id: user.id,
    isSuperAdmin: !!user.isSuperAdmin,
    locationId: location.id,
    isLocationAdmin: location.role === LocationRole.Admin,
  };
}

/** The dev team: sees every location's feedback and triages it. */
const isTriager = (viewer: Viewer) => viewer.isSuperAdmin;

function canView(
  feedback: { submittedById: string; locationId: number | null },
  viewer: Viewer,
): boolean {
  if (isTriager(viewer)) return true;
  if (feedback.locationId !== viewer.locationId) return false;
  return viewer.isLocationAdmin || feedback.submittedById === viewer.id;
}

/** The submitter may change or delete their item only until triage starts. */
function canEdit(feedback: { submittedById: string; status: string }, viewer: Viewer): boolean {
  return (
    isTriager(viewer) ||
    (feedback.submittedById === viewer.id && feedback.status === FeedbackStatus.New)
  );
}

function withoutInternalNotes<T extends { internalNotes: string | null }>(
  feedback: T,
  viewer: Viewer,
): T | Omit<T, "internalNotes"> {
  if (isTriager(viewer)) return feedback;
  const { internalNotes: _hidden, ...rest } = feedback;
  return rest;
}

function parseId(raw: unknown): number | null {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
}

/** An ISO timestamp query param; undefined if absent, null if invalid. */
function parseTimestamp(raw: unknown): Date | undefined | null {
  if (raw === undefined || raw === "") return undefined;
  if (typeof raw !== "string") return null;
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? null : d;
}

function oneOf<T extends string>(values: Record<string, T>, raw: unknown): T | undefined | null {
  if (raw === undefined || raw === "") return undefined;
  return Object.values(values).includes(raw as T) ? (raw as T) : null;
}

/**
 * The list filter: `type`, `status` (a status or `open`), `priority`,
 * `submittedById` (Admins only — Volunteers always get just their own),
 * `locationId` (the super admin only; everyone else sees their location's), `q`
 * (title/description text), and `from`/`to` (ISO timestamps on createdAt, so
 * the browser decides where its local day starts). Null if any is invalid.
 */
export function feedbackListWhere(
  query: Record<string, unknown>,
  viewer: Viewer,
): Prisma.FeedbackWhereInput | null {
  const type = oneOf(FeedbackType, query.type);
  const priority = oneOf(FeedbackPriority, query.priority);
  const status = query.status === "open" ? "open" : oneOf(FeedbackStatus, query.status);
  const from = parseTimestamp(query.from);
  const to = parseTimestamp(query.to);
  if (type === null || priority === null || status === null || from === null || to === null) {
    return null;
  }
  const { submittedById, q } = query;
  if (submittedById !== undefined && typeof submittedById !== "string") return null;
  if (q !== undefined && typeof q !== "string") return null;

  const locationId =
    query.locationId === undefined || query.locationId === ""
      ? undefined
      : Number(query.locationId);
  if (locationId !== undefined && !(Number.isInteger(locationId) && locationId > 0)) return null;

  const and: Prisma.FeedbackWhereInput[] = [];
  if (isTriager(viewer)) {
    if (locationId) and.push({ locationId });
  } else {
    and.push({ locationId: viewer.locationId });
  }
  if (!isTriager(viewer) && !viewer.isLocationAdmin) and.push({ submittedById: viewer.id });
  else if (submittedById) and.push({ submittedById });
  if (type) and.push({ type });
  if (priority) and.push({ priority });
  if (status === "open") and.push({ status: { in: OPEN_FEEDBACK_STATUSES } });
  else if (status) and.push({ status });
  if (from || to) and.push({ createdAt: { ...(from && { gte: from }), ...(to && { lt: to }) } });
  const text = q?.trim();
  if (text) {
    and.push({
      OR: [
        { title: { contains: text, mode: "insensitive" } },
        { description: { contains: text, mode: "insensitive" } },
      ],
    });
  }
  return { AND: and };
}

const userSummary = { select: { id: true, name: true, isSuperAdmin: true } } as const;

const detailInclude = {
  submittedBy: userSummary,
  location: { select: { id: true, name: true } },
  comments: { include: { author: userSummary }, orderBy: { createdAt: "asc" } },
  attachments: { orderBy: { id: "asc" } },
} as const;

async function loadDetail(id: number, viewer: Viewer) {
  const feedback = await prisma.feedback.findUniqueOrThrow({
    where: { id },
    include: detailInclude,
  });
  return withoutInternalNotes(feedback, viewer);
}

/** Loads an item the caller may see, or sends 404 and returns null. */
async function findVisible(rawId: unknown, viewer: Viewer, res: Response) {
  const id = parseId(rawId);
  const feedback = id === null ? null : await prisma.feedback.findUnique({ where: { id } });
  if (!feedback || !canView(feedback, viewer)) {
    res.status(404).json({ error: "Feedback not found" });
    return null;
  }
  return feedback;
}

router.get("/", async (req, res: Response) => {
  const viewer = viewerOf(req);
  const where = feedbackListWhere(req.query, viewer);
  if (!where) {
    res.status(400).json({ error: "Invalid filter value" });
    return;
  }

  const [rows, total] = await prisma.$transaction([
    prisma.feedback.findMany({
      where,
      include: {
        submittedBy: userSummary,
        location: { select: { id: true, name: true } },
        _count: { select: { comments: true, attachments: true } },
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      ...parsePaging(req.query),
    }),
    prisma.feedback.count({ where }),
  ]);

  res.json({ feedback: rows.map((row) => withoutInternalNotes(row, viewer)), total });
});

// Everyone who has submitted feedback the caller can see, for the Admin submitter filter.
router.get("/submitters", requireLocationAdmin, async (req, res: Response) => {
  const viewer = viewerOf(req);
  const submitters = await prisma.user.findMany({
    where: { feedback: { some: isTriager(viewer) ? {} : { locationId: viewer.locationId } } },
    select: { id: true, name: true },
    orderBy: [{ name: "asc" }, { id: "asc" }],
  });
  res.json({ submitters });
});

router.get("/:id", async (req, res: Response) => {
  const viewer = viewerOf(req);
  const feedback = await findVisible(req.params.id, viewer, res);
  if (!feedback) return;
  res.json({ feedback: await loadDetail(feedback.id, viewer) });
});

router.post("/", async (req, res: Response) => {
  const viewer = viewerOf(req);
  const data = validate(createFeedbackSchema, req.body, res);
  if (!data) return;

  const feedback = await prisma.feedback.create({
    data: {
      type: data.type,
      title: data.title,
      description: data.description,
      pageUrl: data.pageUrl ?? null,
      userAgent: data.userAgent ?? null,
      submittedById: viewer.id,
      locationId: viewer.locationId,
    },
  });
  res.status(201).json({ feedback: await loadDetail(feedback.id, viewer) });
});

router.put("/:id", async (req, res: Response) => {
  const viewer = viewerOf(req);
  const feedback = await findVisible(req.params.id, viewer, res);
  if (!feedback) return;
  if (!canEdit(feedback, viewer)) {
    res
      .status(409)
      .json({ error: "Feedback can't be edited once the team has started reviewing it" });
    return;
  }

  const data = validate(updateFeedbackSchema, req.body, res);
  if (!data) return;

  await prisma.feedback.update({
    where: { id: feedback.id },
    data: {
      type: data.type,
      title: data.title,
      description: data.description,
      pageUrl: data.pageUrl ?? null,
    },
  });
  res.json({ feedback: await loadDetail(feedback.id, viewer) });
});

router.patch("/:id/admin", requireSuperAdmin, async (req, res: Response) => {
  const viewer = viewerOf(req);
  const feedback = await findVisible(req.params.id, viewer, res);
  if (!feedback) return;

  const data = validate(adminFeedbackUpdateSchema, req.body, res);
  if (!data) return;

  const statusChanged = data.status !== undefined && data.status !== feedback.status;
  await prisma.feedback.update({
    where: { id: feedback.id },
    data: {
      ...(data.status !== undefined && { status: data.status }),
      ...(statusChanged && { statusChangedAt: new Date() }),
      ...(data.priority !== undefined && { priority: data.priority }),
      ...(data.internalNotes !== undefined && { internalNotes: data.internalNotes || null }),
    },
  });
  res.json({ feedback: await loadDetail(feedback.id, viewer) });
});

router.delete("/:id", async (req, res: Response) => {
  const viewer = viewerOf(req);
  const feedback = await findVisible(req.params.id, viewer, res);
  if (!feedback) return;
  if (!canEdit(feedback, viewer)) {
    res
      .status(409)
      .json({ error: "Feedback can't be deleted once the team has started reviewing it" });
    return;
  }

  // Comments and attachment rows cascade; their files go through the outbox.
  await prisma.$transaction(async (tx) => {
    const attachments = await tx.feedbackAttachment.findMany({
      where: { feedbackId: feedback.id },
    });
    await tx.feedback.delete({ where: { id: feedback.id } });
    await queueStorageDeletes(tx, photoStorageKeys(attachments));
  });
  res.json({ message: "Feedback deleted" });
});

// The submitter and Admins can reply at any status, so a closed item can
// still be discussed.
router.post("/:id/comments", async (req, res: Response) => {
  const viewer = viewerOf(req);
  const feedback = await findVisible(req.params.id, viewer, res);
  if (!feedback) return;

  const data = validate(feedbackCommentSchema, req.body, res);
  if (!data) return;

  const comment = await prisma.feedbackComment.create({
    data: { feedbackId: feedback.id, authorId: viewer.id, body: data.body },
    include: { author: userSummary },
  });
  res.status(201).json({ comment });
});

router.delete("/:id/comments/:commentId", async (req, res: Response) => {
  const viewer = viewerOf(req);
  const feedback = await findVisible(req.params.id, viewer, res);
  if (!feedback) return;

  const commentId = parseId(req.params.commentId);
  const comment =
    commentId === null
      ? null
      : await prisma.feedbackComment.findUnique({ where: { id: commentId } });
  if (!comment || comment.feedbackId !== feedback.id) {
    res.status(404).json({ error: "Reply not found" });
    return;
  }
  if (comment.authorId !== viewer.id && !isTriager(viewer)) {
    res.status(403).json({ error: "Only the author or the dev team can delete this reply" });
    return;
  }

  await prisma.feedbackComment.delete({ where: { id: comment.id } });
  res.json({ message: "Reply deleted" });
});

// Screenshots: same sniffing, thumbnails and safe serving as shift report
// photos. Multipart, so validated by hand like POST /api/photos.
router.post(
  "/:id/attachments",
  uploadLimiter,
  imageUpload.single("screenshot"),
  async (req, res: Response) => {
    const viewer = viewerOf(req);
    const feedback = await findVisible(req.params.id, viewer, res);
    if (!feedback) return;
    if (!canEdit(feedback, viewer)) {
      res.status(409).json({
        error: "Screenshots can't be added once the team has started reviewing it",
      });
      return;
    }
    if (!req.file) {
      res.status(400).json({ error: "No screenshot uploaded" });
      return;
    }
    const contentType = detectImageType(req.file.buffer);
    if (!contentType) {
      res.status(415).json({ error: "Screenshot must be a JPEG, PNG, GIF, WebP, or HEIC image" });
      return;
    }

    const existing = await prisma.feedbackAttachment.count({ where: { feedbackId: feedback.id } });
    if (existing >= MAX_FEEDBACK_ATTACHMENTS) {
      res.status(409).json({ error: `At most ${MAX_FEEDBACK_ATTACHMENTS} screenshots per item` });
      return;
    }

    const key = buildImageKey(`feedback/${feedback.id}`, req.file.originalname);
    const thumbnailKey = await storeImage(key, req.file.buffer, contentType, "feedback");
    try {
      const attachment = await prisma.feedbackAttachment.create({
        data: {
          feedbackId: feedback.id,
          uploadedById: viewer.id,
          storageKey: key,
          thumbnailKey,
        },
      });
      res.status(201).json({ attachment });
    } catch (error) {
      await discardStoredImage(key, thumbnailKey);
      throw error;
    }
  },
);

/** Loads an attachment whose feedback the caller may see, or sends 404. */
async function findVisibleAttachment(rawId: unknown, viewer: Viewer, res: Response) {
  const id = parseId(rawId);
  const attachment =
    id === null
      ? null
      : await prisma.feedbackAttachment.findUnique({ where: { id }, include: { feedback: true } });
  if (!attachment || !canView(attachment.feedback, viewer)) {
    res.status(404).json({ error: "Screenshot not found" });
    return null;
  }
  return attachment;
}

// `{ url: null }` means storage can't sign (local disk in dev): use /file.
router.get("/attachments/:attachmentId/url", async (req, res: Response) => {
  const viewer = viewerOf(req);
  const attachment = await findVisibleAttachment(req.params.attachmentId, viewer, res);
  if (!attachment) return;
  const url = await storage.signedUrl(viewKey(attachment, req.query.size), SIGNED_URL_TTL_SECONDS);
  res.json({ url });
});

router.get("/attachments/:attachmentId/file", async (req, res: Response) => {
  const viewer = viewerOf(req);
  const attachment = await findVisibleAttachment(req.params.attachmentId, viewer, res);
  if (!attachment) return;
  const file = await storage.get(viewKey(attachment, req.query.size));
  if (!file) {
    res.status(404).json({ error: "Screenshot file not found in storage" });
    return;
  }
  sendImageFile(res, file, "inline");
});

router.delete("/attachments/:attachmentId", async (req, res: Response) => {
  const viewer = viewerOf(req);
  const attachment = await findVisibleAttachment(req.params.attachmentId, viewer, res);
  if (!attachment) return;
  if (!canEdit(attachment.feedback, viewer)) {
    res.status(409).json({
      error: "Screenshots can't be removed once the team has started reviewing it",
    });
    return;
  }

  await prisma.$transaction(async (tx) => {
    await tx.feedbackAttachment.delete({ where: { id: attachment.id } });
    await queueStorageDeletes(tx, photoStorageKeys([attachment]));
  });
  res.json({ message: "Screenshot deleted" });
});

export default router;

import { Router, type Response } from "express";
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
import { Role } from "shared/constants/role.ts";
import { requireAuth, type AuthedRequest } from "../middleware/requireAuth.ts";
import { requireAdmin } from "../middleware/requireAdmin.ts";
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

// Bug reports and enhancement requests. A Volunteer sees and comments on only
// their own items; Admins (the dev team) see everything, triage status and
// priority, and keep internal notes that are never sent to non-admins. Items
// you can't see are reported as 404, not 403, so ids don't leak.

const router = Router();

type Session = AuthedRequest["session"];

const isAdmin = (session: Session) => session.user.role === Role.Admin;

function canView(feedback: { submittedById: string }, session: Session): boolean {
  return isAdmin(session) || feedback.submittedById === session.user.id;
}

/** The submitter may change or delete their item only until triage starts. */
function canEdit(feedback: { submittedById: string; status: string }, session: Session): boolean {
  return (
    isAdmin(session) ||
    (feedback.submittedById === session.user.id && feedback.status === FeedbackStatus.New)
  );
}

function withoutInternalNotes<T extends { internalNotes: string | null }>(
  feedback: T,
  session: Session,
): T | Omit<T, "internalNotes"> {
  if (isAdmin(session)) return feedback;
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
 * `submittedById` (Admins only — Volunteers always get just their own), `q`
 * (title/description text), and `from`/`to` (ISO timestamps on createdAt, so
 * the browser decides where its local day starts). Null if any is invalid.
 */
export function feedbackListWhere(
  query: Record<string, unknown>,
  session: Session,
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

  const and: Prisma.FeedbackWhereInput[] = [];
  if (!isAdmin(session)) and.push({ submittedById: session.user.id });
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

const userSummary = { select: { id: true, name: true, role: true } } as const;

const detailInclude = {
  submittedBy: userSummary,
  comments: { include: { author: userSummary }, orderBy: { createdAt: "asc" } },
  attachments: { orderBy: { id: "asc" } },
} as const;

async function loadDetail(id: number, session: Session) {
  const feedback = await prisma.feedback.findUniqueOrThrow({
    where: { id },
    include: detailInclude,
  });
  return withoutInternalNotes(feedback, session);
}

/** Loads an item the caller may see, or sends 404 and returns null. */
async function findVisible(rawId: unknown, session: Session, res: Response) {
  const id = parseId(rawId);
  const feedback = id === null ? null : await prisma.feedback.findUnique({ where: { id } });
  if (!feedback || !canView(feedback, session)) {
    res.status(404).json({ error: "Feedback not found" });
    return null;
  }
  return feedback;
}

router.get("/", requireAuth, async (req, res: Response) => {
  const session = (req as AuthedRequest).session;
  const where = feedbackListWhere(req.query, session);
  if (!where) {
    res.status(400).json({ error: "Invalid filter value" });
    return;
  }

  const [rows, total] = await prisma.$transaction([
    prisma.feedback.findMany({
      where,
      include: {
        submittedBy: userSummary,
        _count: { select: { comments: true, attachments: true } },
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      ...parsePaging(req.query),
    }),
    prisma.feedback.count({ where }),
  ]);

  res.json({ feedback: rows.map((row) => withoutInternalNotes(row, session)), total });
});

// Everyone who has submitted feedback, for the Admin submitter filter.
router.get("/submitters", requireAuth, requireAdmin, async (_req, res: Response) => {
  const submitters = await prisma.user.findMany({
    where: { feedback: { some: {} } },
    select: { id: true, name: true },
    orderBy: [{ name: "asc" }, { id: "asc" }],
  });
  res.json({ submitters });
});

router.get("/:id", requireAuth, async (req, res: Response) => {
  const session = (req as AuthedRequest).session;
  const feedback = await findVisible(req.params.id, session, res);
  if (!feedback) return;
  res.json({ feedback: await loadDetail(feedback.id, session) });
});

router.post("/", requireAuth, async (req, res: Response) => {
  const session = (req as AuthedRequest).session;
  const data = validate(createFeedbackSchema, req.body, res);
  if (!data) return;

  const feedback = await prisma.feedback.create({
    data: {
      type: data.type,
      title: data.title,
      description: data.description,
      pageUrl: data.pageUrl ?? null,
      userAgent: data.userAgent ?? null,
      submittedById: session.user.id,
    },
  });
  res.status(201).json({ feedback: await loadDetail(feedback.id, session) });
});

router.put("/:id", requireAuth, async (req, res: Response) => {
  const session = (req as AuthedRequest).session;
  const feedback = await findVisible(req.params.id, session, res);
  if (!feedback) return;
  if (!canEdit(feedback, session)) {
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
  res.json({ feedback: await loadDetail(feedback.id, session) });
});

router.patch("/:id/admin", requireAuth, requireAdmin, async (req, res: Response) => {
  const session = (req as AuthedRequest).session;
  const feedback = await findVisible(req.params.id, session, res);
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
  res.json({ feedback: await loadDetail(feedback.id, session) });
});

router.delete("/:id", requireAuth, async (req, res: Response) => {
  const session = (req as AuthedRequest).session;
  const feedback = await findVisible(req.params.id, session, res);
  if (!feedback) return;
  if (!canEdit(feedback, session)) {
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
router.post("/:id/comments", requireAuth, async (req, res: Response) => {
  const session = (req as AuthedRequest).session;
  const feedback = await findVisible(req.params.id, session, res);
  if (!feedback) return;

  const data = validate(feedbackCommentSchema, req.body, res);
  if (!data) return;

  const comment = await prisma.feedbackComment.create({
    data: { feedbackId: feedback.id, authorId: session.user.id, body: data.body },
    include: { author: userSummary },
  });
  res.status(201).json({ comment });
});

router.delete("/:id/comments/:commentId", requireAuth, async (req, res: Response) => {
  const session = (req as AuthedRequest).session;
  const feedback = await findVisible(req.params.id, session, res);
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
  if (comment.authorId !== session.user.id && !isAdmin(session)) {
    res.status(403).json({ error: "Only the author or an Admin can delete this reply" });
    return;
  }

  await prisma.feedbackComment.delete({ where: { id: comment.id } });
  res.json({ message: "Reply deleted" });
});

// Screenshots: same sniffing, thumbnails and safe serving as shift report
// photos. Multipart, so validated by hand like POST /api/photos.
router.post(
  "/:id/attachments",
  requireAuth,
  uploadLimiter,
  imageUpload.single("screenshot"),
  async (req, res: Response) => {
    const session = (req as AuthedRequest).session;
    const feedback = await findVisible(req.params.id, session, res);
    if (!feedback) return;
    if (!canEdit(feedback, session)) {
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
          uploadedById: session.user.id,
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
async function findVisibleAttachment(rawId: unknown, session: Session, res: Response) {
  const id = parseId(rawId);
  const attachment =
    id === null
      ? null
      : await prisma.feedbackAttachment.findUnique({ where: { id }, include: { feedback: true } });
  if (!attachment || !canView(attachment.feedback, session)) {
    res.status(404).json({ error: "Screenshot not found" });
    return null;
  }
  return attachment;
}

// `{ url: null }` means storage can't sign (local disk in dev): use /file.
router.get("/attachments/:attachmentId/url", requireAuth, async (req, res: Response) => {
  const session = (req as AuthedRequest).session;
  const attachment = await findVisibleAttachment(req.params.attachmentId, session, res);
  if (!attachment) return;
  const url = await storage.signedUrl(viewKey(attachment, req.query.size), SIGNED_URL_TTL_SECONDS);
  res.json({ url });
});

router.get("/attachments/:attachmentId/file", requireAuth, async (req, res: Response) => {
  const session = (req as AuthedRequest).session;
  const attachment = await findVisibleAttachment(req.params.attachmentId, session, res);
  if (!attachment) return;
  const file = await storage.get(viewKey(attachment, req.query.size));
  if (!file) {
    res.status(404).json({ error: "Screenshot file not found in storage" });
    return;
  }
  sendImageFile(res, file, "inline");
});

router.delete("/attachments/:attachmentId", requireAuth, async (req, res: Response) => {
  const session = (req as AuthedRequest).session;
  const attachment = await findVisibleAttachment(req.params.attachmentId, session, res);
  if (!attachment) return;
  if (!canEdit(attachment.feedback, session)) {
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

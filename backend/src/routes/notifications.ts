import { Router, type Response } from "express";
import { NotificationType } from "shared/constants/notificationType.ts";
import { ChecklistActionType } from "shared/constants/checklistActionType.ts";
import {
  createManualNotificationSchema,
  updateManualNotificationSchema,
  notificationCommentSchema,
  dismissNotificationSchema,
  createMedicalConcernSchema,
  resolveNotificationSchema,
} from "shared/schemas/notifications.ts";
import { LocationRole } from "shared/constants/locationRole.ts";
import { TaskState } from "shared/constants/taskState.ts";
import { currentUser } from "../middleware/requireAuth.ts";
import { validate } from "../lib/validate.ts";
import { prisma } from "../lib/prisma.ts";
import { createChecklistTasks } from "../lib/kennelPrepChecklists.ts";
import { getProbioticDoseLog } from "../lib/medicalAlerts.ts";
import { parseIdParam } from "../lib/reportQueries.ts";
import { ReopenConflictError, reopenNotification } from "../lib/reopenNotification.ts";
import {
  activeLocation,
  requireLocation,
  requireLocationAdmin,
} from "../middleware/requireLocation.ts";

const router = Router();

// Every route acts in the request's location (X-Location-Id); see requireLocation.
router.use(requireLocation);

// Email-outbox bookkeeping (attempt count, raw email-provider error) is internal and
// never sent to clients.
const outboxOmit = { emailAttempts: true, emailLastError: true, emailSkipped: true } as const;

const notificationInclude = {
  cat: {
    select: {
      id: true,
      name: true,
      status: true,
      pickupAt: true,
      pickedUpAt: true,
      pickedUpById: true,
      dewormerStatus: true,
      dewormerDueDate: true,
      needsProbiotic: true,
      collarColor: true,
      active: true,
      kennel: { select: { id: true, number: true } },
      // A cat with kennel mates has no kennel of its own; the group holds it.
      kennelMates: {
        select: {
          id: true,
          bonded: true,
          kennel: { select: { id: true, number: true } },
          cats: { select: { id: true, name: true } },
        },
      },
    },
  },
  kennel: { select: { id: true, number: true } },
  checklist: {
    select: {
      id: true,
      actions: {
        orderBy: { order: "asc" as const },
        include: {
          kennel: { select: { id: true, number: true } },
          cat: { select: { id: true, name: true } },
          kennelMates: { select: { id: true, cats: { select: { id: true, name: true } } } },
          completedBy: { select: { id: true, name: true } },
        },
      },
    },
  },
  signTasks: {
    select: {
      id: true,
      action: true,
      state: true,
      completedAt: true,
      completedBy: { select: { id: true, name: true } },
      cat: { select: { id: true, name: true } },
      kennel: { select: { id: true, number: true } },
    },
  },
  kennelMoveRequests: {
    select: {
      id: true,
      state: true,
      completedAt: true,
      completedBy: { select: { id: true, name: true } },
      cat: { select: { id: true, name: true } },
      kennelMates: { select: { id: true, cats: { select: { id: true, name: true } } } },
      fromKennel: { select: { id: true, number: true } },
      toKennel: { select: { id: true, number: true } },
    },
  },
  resolvedBy: { select: { id: true, name: true } },
  createdBy: { select: { id: true, name: true } },
  commentedBy: { select: { id: true, name: true } },
} as const;

router.get("/", async (req, res: Response) => {
  const activeOnly = req.query.activeOnly === "true";
  // Open cards come back whatever their date, so an old task still waiting to
  // be done never falls outside the Notifications page's date range.
  const includeOpen = req.query.includeOpen === "true";
  const from = typeof req.query.from === "string" ? new Date(req.query.from) : undefined;
  const to = typeof req.query.to === "string" ? new Date(req.query.to) : undefined;
  const inRange =
    from || to ? { createdAt: { ...(from && { gte: from }), ...(to && { lte: to }) } } : undefined;

  // A cat's page lists its own cards plus the kennel resets its leaving caused.
  const catId = parseIdParam(req.query.catId);
  if (catId === null) {
    res.status(400).json({ error: "Invalid catId" });
    return;
  }

  const notifications = await prisma.notification.findMany({
    where: {
      locationId: activeLocation(req).id,
      ...(activeOnly ? { resolved: false } : {}),
      AND: [
        inRange ? (includeOpen ? { OR: [inRange, { resolved: false }] } : inRange) : {},
        catId ? { OR: [{ catId }, { causedByCatId: catId }] } : {},
      ],
    },
    include: notificationInclude,
    omit: outboxOmit,
    orderBy: { createdAt: "desc" },
  });

  // ProbioticNeeded rows carry a visible dose log — every probiotic-given entry
  // logged since this episode's notification was created (or, if resolved,
  // until it was) — plus the precise last-dose timestamp the Overdue badge
  // needs, scoped the same way: per project-scope, "if no dose has ever been
  // logged since the flag was set, it's overdue from the moment the flag was
  // set," not from some earlier episode.
  const withDoseLogs = await Promise.all(
    notifications.map(async (notification) => {
      if (notification.type !== NotificationType.ProbioticNeeded || notification.catId === null) {
        return { ...notification, doses: [], lastProbioticGivenAt: null as Date | null };
      }
      const doses = await getProbioticDoseLog(prisma, {
        catId: notification.catId,
        since: notification.createdAt,
        until: notification.resolvedAt ?? undefined,
      });
      const lastProbioticGivenAt = doses[0]?.loggedAt ?? null;
      return { ...notification, doses, lastProbioticGivenAt };
    }),
  );

  res.json({ notifications: withDoseLogs });
});

router.post("/", requireLocationAdmin, async (req, res: Response) => {
  const data = validate(createManualNotificationSchema, req.body, res);
  if (!data) return;

  const kennelIds = [
    ...new Set(
      data.tasks
        .map((t) => (t.actionType === ChecklistActionType.FreeText ? undefined : t.kennelId))
        .filter((id): id is number => id !== undefined),
    ),
  ];
  const catIds = [
    ...new Set(
      data.tasks
        .map((t) => (t.actionType === ChecklistActionType.MoveCat ? t.catId : undefined))
        .filter((id): id is number => id !== undefined),
    ),
  ];
  const kennelMatesIds = [
    ...new Set(
      data.tasks
        .map((t) => (t.actionType === ChecklistActionType.MoveCat ? t.kennelMatesId : undefined))
        .filter((id): id is number => id !== undefined),
    ),
  ];

  const locationId = activeLocation(req).id;
  const [kennels, cats, kennelMatesList] = await Promise.all([
    kennelIds.length > 0
      ? prisma.kennel.findMany({ where: { id: { in: kennelIds }, locationId, deletedAt: null } })
      : [],
    catIds.length > 0
      ? prisma.cat.findMany({ where: { id: { in: catIds }, locationId, active: true } })
      : [],
    kennelMatesIds.length > 0
      ? prisma.kennelMates.findMany({ where: { id: { in: kennelMatesIds }, locationId } })
      : [],
  ]);
  if (kennels.length !== kennelIds.length) {
    res.status(404).json({ error: "One or more kennels not found" });
    return;
  }
  if (cats.length !== catIds.length) {
    res.status(404).json({ error: "One or more cats not found" });
    return;
  }
  if (kennelMatesList.length !== kennelMatesIds.length) {
    res.status(404).json({ error: "One or more sets of kennel mates not found" });
    return;
  }

  const createdById = currentUser(req).id;

  const notification = await prisma.$transaction(async (tx) => {
    let checklistId: number | undefined;
    if (data.tasks.length > 0) {
      const checklist = await createChecklistTasks(tx, {
        actions: data.tasks,
        createdById,
        locationId,
      });
      checklistId = checklist.id;
    }
    return tx.notification.create({
      data: {
        locationId,
        type: NotificationType.Manual,
        title: data.title,
        message: data.message ?? null,
        createdById,
        checklistId,
      },
      include: notificationInclude,
      omit: outboxOmit,
    });
  });

  res.status(201).json({ notification });
});

// Anyone signed in can flag something wrong with a cat. Emailed like an
// announcement, and open (under Medical) until an Admin marks it handled.
router.post("/medical-concerns", async (req, res: Response) => {
  const data = validate(createMedicalConcernSchema, req.body, res);
  if (!data) return;

  const cat = await prisma.cat.findFirst({
    where: { id: data.catId, locationId: activeLocation(req).id, active: true },
  });
  if (!cat) {
    res.status(404).json({ error: "Cat not found" });
    return;
  }

  // One open concern per cat: whether it's raised from Home/Notifications or
  // from an Urgent medical note in a shift report, a cat that's already been
  // reported (and not yet handled) isn't reported again, so staff get one
  // alert per problem. The lock stops two people reporting at the same moment
  // from both getting past the check.
  const result = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`medical-concern:${cat.id}`}))`;
    const open = await tx.notification.findFirst({
      where: { type: NotificationType.MedicalConcern, catId: cat.id, resolved: false },
      orderBy: { createdAt: "asc" },
      include: notificationInclude,
      omit: outboxOmit,
    });
    if (open) return { notification: open, alreadyReported: true };

    const created = await tx.notification.create({
      data: {
        locationId: cat.locationId,
        type: NotificationType.MedicalConcern,
        catId: cat.id,
        message: data.message,
        createdById: currentUser(req).id,
      },
      include: notificationInclude,
      omit: outboxOmit,
    });
    return { notification: created, alreadyReported: false };
  });

  res.status(result.alreadyReported ? 200 : 201).json(result);
});

router.put("/:id", requireLocationAdmin, async (req, res: Response) => {
  const id = Number(req.params.id);

  const existing = await prisma.notification.findUnique({
    where: { id, locationId: activeLocation(req).id },
  });
  if (!existing) {
    res.status(404).json({ error: "Notification not found" });
    return;
  }
  if (existing.type !== NotificationType.Manual) {
    res.status(409).json({ error: "Only manual notifications can be edited" });
    return;
  }

  const data = validate(updateManualNotificationSchema, req.body, res);
  if (!data) return;

  if (existing.checklistId === null && !data.message) {
    res.status(400).json({ error: "Message is required when there are no tasks" });
    return;
  }

  const notification = await prisma.notification.update({
    where: { id },
    data: { title: data.title, message: data.message ?? null },
    include: notificationInclude,
    omit: outboxOmit,
  });

  res.json({ notification });
});

router.delete("/:id", requireLocationAdmin, async (req, res: Response) => {
  const id = Number(req.params.id);

  const existing = await prisma.notification.findUnique({
    where: { id, locationId: activeLocation(req).id },
  });
  if (!existing) {
    res.status(404).json({ error: "Notification not found" });
    return;
  }
  if (existing.type !== NotificationType.Manual) {
    res.status(409).json({ error: "Only manual notifications can be deleted" });
    return;
  }

  await prisma.notification.delete({ where: { id } });

  res.json({ message: "Notification deleted" });
});

router.patch("/:id/resolve", requireLocationAdmin, async (req, res: Response) => {
  const id = Number(req.params.id);

  const existing = await prisma.notification.findUnique({
    where: { id, locationId: activeLocation(req).id },
  });
  if (!existing) {
    res.status(404).json({ error: "Notification not found" });
    return;
  }
  const isMedicalConcern = existing.type === NotificationType.MedicalConcern;
  if (existing.type !== NotificationType.Manual && !isMedicalConcern) {
    res.status(409).json({ error: "Only manual notifications can be manually resolved" });
    return;
  }
  if (existing.resolved) {
    res.status(409).json({ error: "Notification is already resolved" });
    return;
  }

  const data = validate(resolveNotificationSchema, req.body ?? {}, res);
  if (!data) return;

  const resolvedById = currentUser(req).id;
  const now = new Date();

  const notification = await prisma.notification.update({
    where: { id },
    data: {
      resolved: true,
      resolvedAt: now,
      resolvedById,
      // What was done for a medical concern goes on the card as its comment.
      ...(isMedicalConcern &&
        data.note && { comment: data.note, commentedAt: now, commentedById: resolvedById }),
    },
    include: notificationInclude,
    omit: outboxOmit,
  });

  res.json({ notification });
});

// "Cancel task": an Admin closes an open notification without doing it, with
// an optional note. Volunteers only tick steps off; anything about a cat that
// leaves closes by itself (closeOpenCatNotifications). Its open sign tasks and
// kennel move request are cancelled with it; the cat/kennel itself is left
// unchanged (dewormer/probiotic flags, status, kennel state).
router.patch("/:id/dismiss", requireLocationAdmin, async (req, res: Response) => {
  const id = Number(req.params.id);

  const existing = await prisma.notification.findUnique({
    where: { id, locationId: activeLocation(req).id },
  });
  if (!existing) {
    res.status(404).json({ error: "Notification not found" });
    return;
  }

  const data = validate(dismissNotificationSchema, req.body ?? {}, res);
  if (!data) return;

  if (existing.resolved) {
    res.status(409).json({ error: "Notification is already resolved" });
    return;
  }

  const actorId = currentUser(req).id;

  const notification = await prisma.$transaction(async (tx) => {
    await tx.signTask.updateMany({
      where: { notificationId: id, state: TaskState.Open },
      data: { state: TaskState.Cancelled },
    });
    await tx.kennelMoveRequest.updateMany({
      where: { notificationId: id, state: TaskState.Open },
      data: { state: TaskState.Cancelled },
    });
    return tx.notification.update({
      where: { id },
      data: {
        resolved: true,
        resolvedAt: new Date(),
        resolvedById: actorId,
        dismissed: true,
        dismissReason: data.reason ?? null,
        dismissNote: data.note ?? null,
      },
      include: notificationInclude,
      omit: outboxOmit,
    });
  });

  res.json({ notification });
});

// Admin-only undo of "Cancel task": puts back the sign task / kennel move it
// cancelled where they still apply (see reopenNotification).
router.patch("/:id/reopen", requireLocationAdmin, async (req, res: Response) => {
  const id = Number(req.params.id);

  const existing = await prisma.notification.findUnique({
    where: { id, locationId: activeLocation(req).id },
  });
  if (!existing) {
    res.status(404).json({ error: "Notification not found" });
    return;
  }
  if (!existing.dismissed) {
    res.status(409).json({ error: "Only closed tasks can be reopened" });
    return;
  }

  try {
    await prisma.$transaction((tx) => reopenNotification(tx, { notificationId: id }));
  } catch (err) {
    if (err instanceof ReopenConflictError) {
      res.status(409).json({ error: err.message });
      return;
    }
    throw err;
  }
  const notification = await prisma.notification.findUniqueOrThrow({
    where: { id },
    include: notificationInclude,
    omit: outboxOmit,
  });

  res.json({ notification });
});

// Types whose only possible task is a sign task: with none attached, the card
// is purely informational.
const SIGN_ONLY_TYPES: NotificationType[] = [
  NotificationType.PendingAdoption,
  NotificationType.BackAvailable,
  NotificationType.ReturnedToPartner,
  NotificationType.PickedUp,
  NotificationType.TransferredOut,
];

// A card with nothing anyone can do (an arrival, a departure with no sign to
// take down, a message-only announcement). Mirrors isInformational on the
// Notifications page.
function isInformational(notification: {
  type: NotificationType;
  checklistId: number | null;
  signTasks: unknown[];
}): boolean {
  if (
    notification.type === NotificationType.NewArrival ||
    notification.type === NotificationType.Readmitted ||
    notification.type === NotificationType.TransferredIn
  ) {
    return true;
  }
  if (notification.type === NotificationType.Manual) return notification.checklistId === null;
  return SIGN_ONLY_TYPES.includes(notification.type) && notification.signTasks.length === 0;
}

// Any Volunteer or Admin can leave a note on a notification that has something
// to do — not on informational ones.
router.patch("/:id/comment", async (req, res: Response) => {
  const id = Number(req.params.id);

  const existing = await prisma.notification.findUnique({
    where: { id, locationId: activeLocation(req).id },
    include: { signTasks: { select: { id: true } } },
  });
  if (!existing) {
    res.status(404).json({ error: "Notification not found" });
    return;
  }
  if (isInformational(existing)) {
    res.status(400).json({ error: "Informational notifications can't be commented on" });
    return;
  }
  // Once an Admin has closed a medical concern, its comment holds what was
  // done, so only an Admin can change it.
  if (
    existing.type === NotificationType.MedicalConcern &&
    (existing.resolved || existing.dismissed) &&
    activeLocation(req).role !== LocationRole.Admin
  ) {
    res
      .status(403)
      .json({ error: "Only an Admin can change a handled medical or behavior concern" });
    return;
  }

  const data = validate(notificationCommentSchema, req.body, res);
  if (!data) return;

  const cleared = data.comment.length === 0;
  const commentedById = currentUser(req).id;

  const notification = await prisma.notification.update({
    where: { id },
    data: cleared
      ? { comment: null, commentedAt: null, commentedById: null }
      : { comment: data.comment, commentedAt: new Date(), commentedById },
    include: notificationInclude,
    omit: outboxOmit,
  });

  res.json({ notification });
});

export default router;

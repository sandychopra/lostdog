import { Router, type Request, type Response } from "express";
import {
  createCatSchema,
  readmitCatSchema,
  setDewormerDueSchema,
  setProbioticSchema,
  transferCatSchema,
  updateCatSchema,
  updateGroupedCatSchema,
} from "shared/schemas/cats.ts";
import { changeCatStatusSchema, returnToPartnerSchema } from "shared/schemas/catStatus.ts";
import { DewormerStatus } from "shared/constants/dewormerStatus.ts";
import { CatStatus } from "shared/constants/catStatus.ts";
import { NotificationType } from "shared/constants/notificationType.ts";
import { LocationRole } from "shared/constants/locationRole.ts";
import { partnerRescueLabel } from "shared/constants/partnerRescue.ts";
import { ActivityAction, ActivityEntityType } from "shared/constants/activityLog.ts";
import { currentUser } from "../middleware/requireAuth.ts";
import { validate } from "../lib/validate.ts";
import { prisma } from "../lib/prisma.ts";
import { parsePaging, reportsInvolvingCat, submittedOnly } from "../lib/reportQueries.ts";
import type { Cat, Prisma } from "../generated/prisma/client.ts";
import {
  changeCatStatus,
  confirmPickup,
  createCatWithArrivalNotification,
  InvalidCatStatusTransitionError,
  InvalidPickupError,
  InvalidReadmitError,
  InvalidTransferError,
  PickupUndoConflictError,
  readmitCat,
  returnCatToPartner,
  transferCat,
  undoPickup,
} from "../lib/catStatus.ts";
import { resolveLocationAccess } from "../lib/locationAccess.ts";
import { lastNotificationId, postedSince } from "../lib/postedNotifications.ts";
import { markKennelNeedsReset, markKennelOccupied } from "../lib/kennelResets.ts";
import { KennelOccupiedError, placeCatInKennel } from "../lib/kennelMates.ts";
import { describeChanges, logActivity } from "../lib/activityLog.ts";
import {
  syncDewormerNotification,
  syncProbioticNotification,
  logProbioticDose,
} from "../lib/medicalAlerts.ts";
import {
  activeLocation,
  requireLocation,
  requireLocationAdmin,
} from "../middleware/requireLocation.ts";

const router = Router();

// Every route acts in the request's location (X-Location-Id); see requireLocation.
router.use(requireLocation);

// The returned-to-partner reason is Admin-only (volunteers just see that the kennel
// needs a reset), so strip it from any cat a non-Admin can fetch.
function forViewer<T extends { inactiveReason: string | null }>(
  cat: T,
  req: Request,
): Omit<T, "inactiveReason"> | T {
  if (activeLocation(req).role === LocationRole.Admin) return cat;
  const { inactiveReason: _hidden, ...rest } = cat;
  return rest;
}

const catInclude = {
  kennel: { select: { id: true, number: true } },
  kennelMates: {
    select: {
      id: true,
      bonded: true,
      kennel: { select: { id: true, number: true } },
      cats: { select: { id: true, name: true } },
    },
  },
  litter: { select: { id: true, cats: { select: { id: true, name: true } } } },
} as const;

const LOGGED_CAT_FIELDS = [
  "name",
  "ageYears",
  "ageMonths",
  "sex",
  "colorPattern",
  "collarColor",
  "microchipNumber",
  "kennelId",
  "dewormerStatus",
  "needsProbiotic",
] as const;

async function logCatEdit(
  tx: Prisma.TransactionClient,
  before: Cat,
  after: Cat,
  actorId: string,
): Promise<void> {
  const description = describeChanges(before, after, LOGGED_CAT_FIELDS);
  if (!description) return;
  await logActivity(tx, {
    entityType: ActivityEntityType.Cat,
    entityId: after.id,
    action: ActivityAction.Update,
    actorId,
    description,
  });
}

/**
 * Where an Admin here could move a cat: the organization's other locations
 * where they're also an Admin (org admins and the super admin: all of them),
 * each with its kennels and who's in them.
 */
router.get("/transfer-targets", requireLocationAdmin, async (req, res: Response) => {
  const here = activeLocation(req);
  const user = currentUser(req);
  const others = await prisma.location.findMany({
    where: { organizationId: here.organizationId, archivedAt: null, id: { not: here.id } },
    orderBy: { name: "asc" },
  });
  const allowed = [];
  for (const location of others) {
    const access = await resolveLocationAccess(user, location.id);
    if (access?.role === LocationRole.Admin) allowed.push(location);
  }
  const kennels = await prisma.kennel.findMany({
    where: { locationId: { in: allowed.map((l) => l.id) }, deletedAt: null },
    orderBy: { number: "asc" },
  });
  const kennelIds = kennels.map((k) => k.id);
  const [soloCats, mates] = await Promise.all([
    prisma.cat.findMany({ where: { kennelId: { in: kennelIds }, active: true } }),
    prisma.kennelMates.findMany({ where: { kennelId: { in: kennelIds } } }),
  ]);
  const mateCats = await prisma.cat.findMany({
    where: { kennelMatesId: { in: mates.map((m) => m.id) }, active: true },
  });
  const occupantsOf = (kennelId: number) => [
    ...soloCats.filter((c) => c.kennelId === kennelId).map((c) => c.name),
    ...mates
      .filter((m) => m.kennelId === kennelId)
      .flatMap((m) => mateCats.filter((c) => c.kennelMatesId === m.id).map((c) => c.name)),
  ];
  res.json({
    locations: allowed.map((location) => ({
      id: location.id,
      name: location.name,
      kennels: kennels
        .filter((k) => k.locationId === location.id)
        .map((k) => ({ id: k.id, number: k.number, state: k.state, occupants: occupantsOf(k.id) })),
    })),
  });
});

router.get("/", async (req, res: Response) => {
  const includeInactive = req.query.includeInactive === "true";
  const cats = await prisma.cat.findMany({
    where: { locationId: activeLocation(req).id, ...(!includeInactive && { active: true }) },
    include: catInclude,
    orderBy: { name: "asc" },
  });

  res.json({ cats: cats.map((cat) => forViewer(cat, req)) });
});

router.get("/:id", async (req, res: Response) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(404).json({ error: "Cat not found" });
    return;
  }

  const cat = await prisma.cat.findFirst({
    where: { id, locationId: activeLocation(req).id },
    include: catInclude,
  });
  if (!cat) {
    res.status(404).json({ error: "Cat not found" });
    return;
  }

  res.json({ cat: forViewer(cat, req) });
});

// Per-cat view of Submitted shift reports, newest first, from every location
// the cat has been at: this cat's own entry
// (or its per-cat details within a group entry), meet & greets and play groups
// it was tagged in, and photos tagged with it. Inactive cats work too.
router.get("/:id/history", async (req, res: Response) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(404).json({ error: "Cat not found" });
    return;
  }

  const cat = await prisma.cat.findFirst({
    where: { id, locationId: activeLocation(req).id },
    select: { id: true },
  });
  if (!cat) {
    res.status(404).json({ error: "Cat not found" });
    return;
  }

  const reports = await prisma.shiftReport.findMany({
    where: { AND: [submittedOnly, reportsInvolvingCat(id)] },
    // Newest first; within a day, Evening before Mid-day before Morning (the
    // ShiftType enum sorts in its declared order).
    orderBy: [{ date: "desc" }, { shiftType: "desc" }, { id: "desc" }],
    ...parsePaging(req.query),
    select: {
      id: true,
      date: true,
      shiftType: true,
      // A cat moved between locations keeps its history; reports from before
      // the move say where they were written.
      location: { select: { id: true, name: true } },
      author: { select: { id: true, name: true } },
      catEntries: {
        where: { OR: [{ catId: id }, { kennelMatesDetails: { some: { catId: id } } }] },
        include: {
          kennelMates: { select: { id: true, cats: { select: { id: true, name: true } } } },
          kennelMatesDetails: { where: { catId: id } },
        },
      },
      meetAndGreets: {
        where: { cats: { some: { catId: id } } },
        include: { cats: { include: { cat: { select: { id: true, name: true } } } } },
      },
      playGroups: {
        where: { cats: { some: { catId: id } } },
        include: { cats: { include: { cat: { select: { id: true, name: true } } } } },
      },
      medicalNotes: { where: { catId: id }, select: { id: true, note: true } },
      photos: { where: { tags: { some: { catId: id } } }, select: { id: true } },
    },
  });

  res.json({ history: reports });
});

/** The location's partner rescue ("RCC"), for messages. */
async function partnerNameAt(locationId: number): Promise<string> {
  const location = await prisma.location.findUnique({ where: { id: locationId } });
  const organization = location
    ? await prisma.organization.findUnique({ where: { id: location.organizationId } })
    : null;
  return partnerRescueLabel(organization?.partnerRescueName);
}

const kennelOccupied = {
  error: "That kennel is already occupied",
  code: "KENNEL_OCCUPIED",
} as const;

router.post("/", async (req, res: Response) => {
  const data = validate(createCatSchema, req.body, res);
  if (!data) return;
  // A new cat is Available, and only an Adopted cat has a pickup time.
  const { kennelId, shareKennel, bonded, pickupAt: _pickupAt, ...fields } = data;

  const kennel = await prisma.kennel.findUnique({
    where: { id: kennelId, locationId: activeLocation(req).id, deletedAt: null },
  });
  if (!kennel) {
    res.status(404).json({ error: "Kennel not found" });
    return;
  }

  const actorId = currentUser(req).id;

  try {
    const cat = await prisma.$transaction(async (tx) => {
      const created = await createCatWithArrivalNotification(
        tx,
        { ...fields, locationId: kennel.locationId },
        { actorId },
      );
      await logActivity(tx, {
        entityType: ActivityEntityType.Cat,
        entityId: created.id,
        action: ActivityAction.Create,
        actorId,
        description: `Cat "${created.name}" created`,
      });
      await placeCatInKennel(tx, { catId: created.id, kennelId, actorId, shareKennel, bonded });
      await markKennelOccupied(tx, kennelId, actorId);
      return tx.cat.findUniqueOrThrow({ where: { id: created.id }, include: catInclude });
    });
    res.status(201).json({ cat });
  } catch (err) {
    if (err instanceof KennelOccupiedError) {
      res.status(409).json(kennelOccupied);
      return;
    }
    throw err;
  }
});

// A dewormer due date is date-only (stored as UTC midnight): "Fri, Dec 20".
function formatDueDate(date: Date): string {
  return date.toLocaleDateString("en-US", {
    timeZone: "UTC",
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

// Only an Adopted cat has a pickup time; for any other cat the edit form
// doesn't show it, and a stray value is dropped.
function withoutPickupUnlessAdopted<T extends { pickupAt?: Date }>(data: T, status: string): T {
  if (status === CatStatus.Adopted) return data;
  const { pickupAt: _pickupAt, ...rest } = data;
  return rest as T;
}

router.put("/:id", async (req, res: Response) => {
  const id = Number(req.params.id);

  const existing = await prisma.cat.findFirst({
    where: { id, locationId: activeLocation(req).id },
  });
  if (!existing) {
    res.status(404).json({ error: "Cat not found" });
    return;
  }

  const actorId = currentUser(req).id;

  if (existing.kennelMatesId !== null) {
    const parsed = validate(updateGroupedCatSchema, req.body, res);
    if (!parsed) return;
    const data = withoutPickupUnlessAdopted(parsed, existing.status);

    const cat = await prisma.$transaction(async (tx) => {
      const updated = await tx.cat.update({ where: { id }, data, include: catInclude });
      await logCatEdit(tx, existing, updated, actorId);
      return updated;
    });
    res.json({ cat });
    return;
  }

  const parsed = validate(updateCatSchema, req.body, res);
  if (!parsed) return;
  const { kennelId, shareKennel, bonded, ...fields } = withoutPickupUnlessAdopted(
    parsed,
    existing.status,
  );

  const kennelChanged = kennelId !== existing.kennelId;

  if (kennelChanged) {
    const kennel = await prisma.kennel.findUnique({
      where: { id: kennelId, locationId: activeLocation(req).id, deletedAt: null },
    });
    if (!kennel) {
      res.status(404).json({ error: "Kennel not found" });
      return;
    }
  }

  try {
    const cat = await prisma.$transaction(async (tx) => {
      await tx.cat.update({ where: { id }, data: fields });
      if (kennelChanged) {
        await placeCatInKennel(tx, { catId: id, kennelId, actorId, shareKennel, bonded });
      }
      const updated = await tx.cat.findUniqueOrThrow({ where: { id }, include: catInclude });
      // Joining kennel mates leaves kennelId null (the group holds the kennel);
      // placeCatInKennel logs that join itself.
      await logCatEdit(
        tx,
        existing,
        updated.kennelMatesId === null ? updated : { ...updated, kennelId },
        actorId,
      );
      await markKennelOccupied(tx, kennelId, actorId);
      if (kennelChanged && existing.kennelId !== null) {
        await markKennelNeedsReset(tx, existing.kennelId, actorId, id);
      }
      return updated;
    });
    res.json({ cat });
  } catch (err) {
    if (err instanceof KennelOccupiedError) {
      res.status(409).json(kennelOccupied);
      return;
    }
    throw err;
  }
});

// Any signed-in user can add, edit, change status and return cats; only an
// Admin can delete one (meant for a cat added by mistake).
router.delete("/:id", requireLocationAdmin, async (req, res: Response) => {
  const id = Number(req.params.id);
  const actorId = currentUser(req).id;

  const existing = await prisma.cat.findFirst({
    where: { id, locationId: activeLocation(req).id },
  });
  if (!existing) {
    res.status(404).json({ error: "Cat not found" });
    return;
  }
  if (existing.kennelMatesId !== null) {
    res.status(409).json({ error: "This cat has kennel mates and can't be deleted here" });
    return;
  }

  // Delete is for cats entered by mistake. A cat with history leaves via
  // Returned to RCC (which deactivates it) instead: these records reference the
  // cat with RESTRICT foreign keys, or (cat_entry) a SET NULL that the entry's
  // type/target check constraint rejects, so the delete would fail anyway.
  const [
    entries,
    kennelMatesDetails,
    medicalNotes,
    photoTags,
    meetAndGreets,
    playGroups,
    doses,
    checklistSteps,
  ] = await Promise.all([
    prisma.catEntry.count({ where: { catId: id } }),
    prisma.kennelMatesEntryCatDetail.count({ where: { catId: id } }),
    prisma.medicalNote.count({ where: { catId: id } }),
    prisma.photoCatTag.count({ where: { catId: id } }),
    prisma.meetAndGreetCat.count({ where: { catId: id } }),
    prisma.playGroupCat.count({ where: { catId: id } }),
    prisma.probioticDose.count({ where: { catId: id } }),
    // A checklist move step would be left with nothing to move.
    prisma.checklistAction.count({ where: { catId: id } }),
  ]);
  const history = [
    (entries > 0 || kennelMatesDetails > 0 || medicalNotes > 0) && "shift reports",
    photoTags > 0 && "photos",
    meetAndGreets > 0 && "meet & greets",
    playGroups > 0 && "play groups",
    doses > 0 && "probiotic doses",
    checklistSteps > 0 && "announcement checklists",
  ].filter(Boolean);
  if (history.length > 0) {
    res.status(409).json({
      error: `${existing.name} appears in ${history.join(", ")}, so deleting would erase that history. Use Return to ${await partnerNameAt(existing.locationId)} to take ${existing.name} off the roster instead.`,
    });
    return;
  }

  await prisma.$transaction(async (tx) => {
    // Everything that is only *about* this cat goes with it: sign tasks (a
    // RESTRICT FK), move requests and its notifications (SET NULL FKs, which
    // would leave a move with nothing to move and blank notification cards).
    // Sign tasks and move requests go first, since they point at notifications.
    await tx.signTask.deleteMany({ where: { catId: id } });
    await tx.kennelMoveRequest.deleteMany({ where: { catId: id } });
    await tx.notification.deleteMany({ where: { catId: id } });
    await tx.cat.delete({ where: { id } });
    await logActivity(tx, {
      entityType: ActivityEntityType.Cat,
      entityId: id,
      action: ActivityAction.Delete,
      actorId,
      description: `Cat "${existing.name}" deleted`,
      locationId: existing.locationId,
    });
    if (existing.kennelId !== null) {
      await markKennelNeedsReset(tx, existing.kennelId, actorId);
    }
  });

  res.json({ message: "Cat deleted" });
});

router.patch("/:id/dewormer", async (req, res: Response) => {
  const id = Number(req.params.id);
  const actorId = currentUser(req).id;

  const existing = await prisma.cat.findFirst({
    where: { id, locationId: activeLocation(req).id },
  });
  if (!existing) {
    res.status(404).json({ error: "Cat not found" });
    return;
  }

  const cat = await prisma.$transaction(async (tx) => {
    const updated = await tx.cat.update({
      where: { id },
      data: { dewormerStatus: DewormerStatus.Given },
      include: catInclude,
    });
    await logActivity(tx, {
      entityType: ActivityEntityType.Cat,
      entityId: id,
      action: ActivityAction.Update,
      actorId,
      description: "Dewormer marked as given",
    });
    await syncDewormerNotification(tx, { catId: id, actorId });
    return updated;
  });

  res.json({ cat: forViewer(cat, req) });
});

// An Admin's "Dewormer due…" from the cat's ⋮ menu. The reminder card stays
// hidden (under Admins' Upcoming) until the date; changing the date of an open
// reminder just moves it, since the card reads the date from the cat.
router.patch("/:id/dewormer-due", requireLocationAdmin, async (req, res: Response) => {
  const id = Number(req.params.id);
  const data = validate(setDewormerDueSchema, req.body, res);
  if (!data) return;

  const existing = Number.isInteger(id)
    ? await prisma.cat.findFirst({ where: { id, locationId: activeLocation(req).id } })
    : null;
  if (!existing) {
    res.status(404).json({ error: "Cat not found" });
    return;
  }
  if (!existing.active) {
    res.status(409).json({ error: `${existing.name} isn't at PetSmart` });
    return;
  }
  const actorId = currentUser(req).id;

  const cat = await prisma.$transaction(async (tx) => {
    const updated = await tx.cat.update({
      where: { id },
      data: { dewormerStatus: DewormerStatus.Due, dewormerDueDate: data.dueDate },
      include: catInclude,
    });
    await logActivity(tx, {
      entityType: ActivityEntityType.Cat,
      entityId: id,
      action: ActivityAction.Update,
      actorId,
      description: `Dewormer due ${formatDueDate(data.dueDate)}`,
    });
    await syncDewormerNotification(tx, { catId: id, actorId, previous: existing });
    return updated;
  });

  res.json({ cat: forViewer(cat, req) });
});

// An Admin's "Start probiotic" / "Stop probiotic" (from the cat's ⋮ menu or
// the probiotic card). Starting posts the card; stopping closes it.
router.patch("/:id/probiotic", requireLocationAdmin, async (req, res: Response) => {
  const id = Number(req.params.id);
  const data = validate(setProbioticSchema, req.body, res);
  if (!data) return;

  const existing = Number.isInteger(id)
    ? await prisma.cat.findFirst({ where: { id, locationId: activeLocation(req).id } })
    : null;
  if (!existing) {
    res.status(404).json({ error: "Cat not found" });
    return;
  }
  if (data.needsProbiotic && !existing.active) {
    res.status(409).json({ error: `${existing.name} isn't at PetSmart` });
    return;
  }
  const actorId = currentUser(req).id;
  const before = await lastNotificationId(id);

  const cat = await prisma.$transaction(async (tx) => {
    const updated = await tx.cat.update({
      where: { id },
      data: { needsProbiotic: data.needsProbiotic },
      include: catInclude,
    });
    if (existing.needsProbiotic !== data.needsProbiotic) {
      await logActivity(tx, {
        entityType: ActivityEntityType.Cat,
        entityId: id,
        action: ActivityAction.Update,
        actorId,
        description: data.needsProbiotic ? "Probiotic started" : "Probiotic stopped",
      });
    }
    await syncProbioticNotification(tx, { catId: id, actorId, previous: existing });
    return updated;
  });

  res.json({
    cat: forViewer(cat, req),
    posted: await postedSince(id, before, [NotificationType.ProbioticNeeded]),
  });
});

router.post("/:id/probiotic-dose", async (req, res: Response) => {
  const id = Number(req.params.id);
  const actorId = currentUser(req).id;

  const existing = await prisma.cat.findFirst({
    where: { id, locationId: activeLocation(req).id },
  });
  if (!existing) {
    res.status(404).json({ error: "Cat not found" });
    return;
  }

  await prisma.$transaction((tx) => logProbioticDose(tx, { catId: id, actorId }));

  res.status(201).json({ message: "Dose logged" });
});

router.patch("/:id/status", async (req, res: Response) => {
  const id = Number(req.params.id);

  const data = validate(changeCatStatusSchema, req.body, res);
  if (!data) return;

  const existing = await prisma.cat.findFirst({
    where: { id, locationId: activeLocation(req).id },
  });
  if (!existing) {
    res.status(404).json({ error: "Cat not found" });
    return;
  }
  const actorId = currentUser(req).id;
  const before = await lastNotificationId(id);

  try {
    const cat = await prisma.$transaction(async (tx) => {
      if (data.status === CatStatus.PickedUp) {
        // From Change Status a pickup needs no scheduled date (see confirmPickup).
        await confirmPickup(tx, { catId: id, actorId, requireScheduledPickup: false });
      } else {
        await changeCatStatus(tx, {
          catId: id,
          targetStatus: data.status,
          pickupAt: data.pickupAt,
          actorId,
        });
      }
      return tx.cat.findUniqueOrThrow({ where: { id }, include: catInclude });
    });
    res.json({ cat: forViewer(cat, req), posted: await postedSince(id, before) });
  } catch (err) {
    if (err instanceof InvalidCatStatusTransitionError || err instanceof InvalidPickupError) {
      res.status(409).json({ error: err.message });
      return;
    }
    throw err;
  }
});

router.patch("/:id/returned-to-partner", async (req, res: Response) => {
  const id = Number(req.params.id);

  const data = validate(returnToPartnerSchema, req.body, res);
  if (!data) return;

  const existing = await prisma.cat.findFirst({
    where: { id, locationId: activeLocation(req).id },
  });
  if (!existing) {
    res.status(404).json({ error: "Cat not found" });
    return;
  }
  if (!existing.active) {
    res.status(409).json({ error: "Cat is already inactive" });
    return;
  }
  const actorId = currentUser(req).id;
  const before = await lastNotificationId(id);

  const cat = await prisma.$transaction(async (tx) => {
    await returnCatToPartner(tx, { catId: id, reason: data.reason, actorId });
    return tx.cat.findUniqueOrThrow({ where: { id }, include: catInclude });
  });

  res.json({ cat, posted: await postedSince(id, before) });
});

// Admin-only: brings a cat that left (returned to RCC or picked up) back onto
// the roster as the same record, in the chosen kennel.
router.patch("/:id/readmit", requireLocationAdmin, async (req, res: Response) => {
  const id = Number(req.params.id);
  const data = validate(readmitCatSchema, req.body, res);
  if (!data) return;

  const existing = Number.isInteger(id)
    ? await prisma.cat.findFirst({ where: { id, locationId: activeLocation(req).id } })
    : null;
  if (!existing) {
    res.status(404).json({ error: "Cat not found" });
    return;
  }
  if (existing.active) {
    res.status(409).json({ error: "Cat is already at PetSmart" });
    return;
  }
  const kennel = await prisma.kennel.findUnique({
    where: { id: data.kennelId, locationId: activeLocation(req).id, deletedAt: null },
  });
  if (!kennel) {
    res.status(404).json({ error: "Kennel not found" });
    return;
  }
  const actorId = currentUser(req).id;
  const before = await lastNotificationId(id);

  try {
    const cat = await prisma.$transaction(async (tx) => {
      await readmitCat(tx, { catId: id, ...data, actorId });
      return tx.cat.findUniqueOrThrow({ where: { id }, include: catInclude });
    });
    res.json({ cat, posted: await postedSince(id, before) });
  } catch (err) {
    if (err instanceof KennelOccupiedError) {
      res.status(409).json(kennelOccupied);
      return;
    }
    if (err instanceof InvalidReadmitError) {
      res.status(409).json({ error: err.message });
      return;
    }
    throw err;
  }
});

// Moves a cat to another location of this organization. The caller must be
// an Admin here and there (in practice an organization admin), and the kennel
// must be the destination's.
router.patch("/:id/transfer", requireLocationAdmin, async (req, res: Response) => {
  const id = Number(req.params.id);
  const data = validate(transferCatSchema, req.body, res);
  if (!data) return;
  const here = activeLocation(req);

  const existing = Number.isInteger(id)
    ? await prisma.cat.findFirst({ where: { id, locationId: here.id } })
    : null;
  if (!existing) {
    res.status(404).json({ error: "Cat not found" });
    return;
  }
  const destination = await resolveLocationAccess(currentUser(req), data.toLocationId);
  if (
    !destination ||
    destination.role !== LocationRole.Admin ||
    destination.organizationId !== here.organizationId ||
    destination.id === here.id
  ) {
    res.status(404).json({ error: "Location not found" });
    return;
  }
  const kennel = await prisma.kennel.findUnique({
    where: { id: data.kennelId, locationId: destination.id, deletedAt: null },
  });
  if (!kennel) {
    res.status(404).json({ error: "Kennel not found" });
    return;
  }

  const before = await lastNotificationId(id);

  try {
    await prisma.$transaction((tx) =>
      transferCat(tx, {
        catId: id,
        toLocationId: destination.id,
        kennelId: kennel.id,
        shareKennel: data.shareKennel,
        bonded: data.bonded,
        note: data.note,
        actorId: currentUser(req).id,
      }),
    );
    res.json({
      moved: { catId: id, toLocationId: destination.id, kennelNumber: kennel.number },
      posted: await postedSince(id, before),
    });
  } catch (err) {
    if (err instanceof KennelOccupiedError) {
      res.status(409).json(kennelOccupied);
      return;
    }
    if (err instanceof InvalidTransferError) {
      res.status(409).json({ error: err.message });
      return;
    }
    throw err;
  }
});

// Completed directly from the Notifications page — any authenticated user.
router.patch("/:id/confirm-pickup", async (req, res: Response) => {
  const id = Number(req.params.id);
  const actorId = currentUser(req).id;

  const existing = await prisma.cat.findFirst({
    where: { id, locationId: activeLocation(req).id },
  });
  if (!existing) {
    res.status(404).json({ error: "Cat not found" });
    return;
  }

  const before = await lastNotificationId(id);

  try {
    const cat = await prisma.$transaction(async (tx) => {
      await confirmPickup(tx, { catId: id, actorId });
      return tx.cat.findUniqueOrThrow({ where: { id }, include: catInclude });
    });
    res.json({ cat: forViewer(cat, req), posted: await postedSince(id, before) });
  } catch (err) {
    if (err instanceof InvalidPickupError) {
      res.status(409).json({ error: err.message });
      return;
    }
    throw err;
  }
});

// Reverses a mistaken Confirm Pickup — an Admin, or whoever confirmed it.
router.patch("/:id/undo-pickup", async (req, res: Response) => {
  const id = Number(req.params.id);
  const user = currentUser(req);

  const existing = await prisma.cat.findFirst({
    where: { id, locationId: activeLocation(req).id },
  });
  if (!existing) {
    res.status(404).json({ error: "Cat not found" });
    return;
  }
  if (activeLocation(req).role !== LocationRole.Admin && existing.pickedUpById !== user.id) {
    res.status(403).json({ error: "Only an Admin or whoever confirmed the pickup can undo it" });
    return;
  }

  try {
    const cat = await prisma.$transaction(async (tx) => {
      await undoPickup(tx, { catId: id, actorId: user.id });
      return tx.cat.findUniqueOrThrow({ where: { id }, include: catInclude });
    });
    res.json({ cat: forViewer(cat, req) });
  } catch (err) {
    if (err instanceof PickupUndoConflictError || err instanceof KennelOccupiedError) {
      res.status(409).json({ error: err.message });
      return;
    }
    throw err;
  }
});

export default router;

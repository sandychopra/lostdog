import { Router, type Response } from "express";
import {
  createShiftReportSchema,
  updateShiftReportSchema,
  draftShiftReportSchema,
  type CreateShiftReportInput,
  type KennelMatesEntryCatDetailInput,
} from "shared/schemas/shiftReports.ts";
import { CatEntryType } from "shared/constants/catEntryType.ts";
import { NotificationType } from "shared/constants/notificationType.ts";
import { LocationRole } from "shared/constants/locationRole.ts";
import { ShiftReportStatus } from "shared/constants/shiftReportStatus.ts";
import { ShiftType } from "shared/constants/shiftType.ts";
import { currentUser } from "../middleware/requireAuth.ts";
import { validate } from "../lib/validate.ts";
import { prisma } from "../lib/prisma.ts";
import { photoStorageKeys, queueStorageDeletes } from "../lib/storageDeletes.ts";
import { Prisma } from "../generated/prisma/client.ts";
import {
  parseDateParam,
  parseIdParam,
  parsePaging,
  reportsInvolvingCat,
  submittedOnly,
} from "../lib/reportQueries.ts";
import { activeLocation, requireLocation } from "../middleware/requireLocation.ts";

const router = Router();

// Every route acts in the request's location (X-Location-Id); see requireLocation.
router.use(requireLocation);

// Email-outbox bookkeeping (attempt count, raw email-provider error) is internal and
// never sent to clients.
const outboxOmit = { emailAttempts: true, emailLastError: true, emailSkipped: true } as const;

const shiftReportInclude = {
  author: { select: { id: true, name: true } },
  catEntries: {
    orderBy: { id: "asc" },
    include: {
      cat: { select: { id: true, name: true } },
      kennelMates: {
        select: { id: true, bonded: true, cats: { select: { id: true, name: true } } },
      },
      kennelMatesDetails: { include: { cat: { select: { id: true, name: true } } } },
      photos: { include: { tags: { include: { cat: { select: { id: true, name: true } } } } } },
    },
  },
  meetAndGreets: {
    orderBy: { id: "asc" },
    include: { cats: { include: { cat: { select: { id: true, name: true } } } } },
  },
  playGroups: {
    orderBy: { id: "asc" },
    include: { cats: { include: { cat: { select: { id: true, name: true } } } } },
  },
  medicalNotes: {
    orderBy: { cat: { name: "asc" } },
    include: { cat: { select: { id: true, name: true } } },
  },
  kennelsStatus: { include: { kennel: { select: { id: true, number: true } } } },
  // Report-level photos only — cat-entry-scoped photos are nested under
  // catEntries above instead, so a photo never appears in both places.
  photos: {
    where: { catEntryId: null },
    include: {
      tags: { include: { cat: { select: { id: true, name: true } } } },
      uploadedBy: { select: { id: true, name: true } },
    },
  },
} as const;

function resolveRequestedStatus(body: unknown): ShiftReportStatus {
  return (body as { status?: unknown })?.status === ShiftReportStatus.Draft
    ? ShiftReportStatus.Draft
    : ShiftReportStatus.Submitted;
}

// Optional fields are written as `?? null` everywhere: in a Prisma update,
// `undefined` means "leave unchanged", so a field the volunteer cleared
// would otherwise keep its old value.
function detailFields(detail: KennelMatesEntryCatDetailInput) {
  return {
    wetFoodAmount: detail.wetFoodAmount ?? null,
    foodNotes: detail.foodNotes ?? null,
  };
}

// Mid-day volunteers only give snacks, so a Mid-day report records no wet
// food. The form hides the field; this also drops a value entered before the
// shift type was switched to Mid-day.
export function withoutMidDayWetFood<T extends CreateShiftReportInput>(data: T): T {
  if (data.shiftType !== ShiftType.MidDay) return data;
  return {
    ...data,
    catEntries: data.catEntries.map((entry) =>
      entry.entryType === CatEntryType.Individual
        ? { ...entry, wetFoodAmount: undefined }
        : {
            ...entry,
            catDetails: entry.catDetails.map((detail) => ({
              ...detail,
              wetFoodAmount: undefined,
            })),
          },
    ),
  };
}

function buildCatEntryCreate(
  entry: CreateShiftReportInput["catEntries"][number],
): Prisma.CatEntryUncheckedCreateWithoutShiftReportInput {
  if (entry.entryType === CatEntryType.Individual) {
    return {
      entryType: entry.entryType,
      catId: entry.catId,
      fecalScores: entry.fecalScores,
      fecalEmpty: entry.fecalEmpty,
      pee: entry.pee,
      peePoopNotes: entry.peePoopNotes ?? null,
      dryFoodAmount: entry.dryFoodAmount ?? null,
      wetFoodAmount: entry.wetFoodAmount ?? null,
      foodNotes: entry.foodNotes ?? null,
    };
  }

  return {
    entryType: entry.entryType,
    kennelMatesId: entry.kennelMatesId,
    fecalScores: entry.fecalScores,
    fecalEmpty: entry.fecalEmpty,
    pee: entry.pee,
    peePoopNotes: entry.peePoopNotes ?? null,
    dryFoodAmount: entry.dryFoodAmount ?? null,
    foodNotes: entry.foodNotes ?? null,
    kennelMatesDetails: {
      create: entry.catDetails.map((detail) => ({
        catId: detail.catId,
        ...detailFields(detail),
      })),
    },
  };
}

function collectReferencedCatIds(data: CreateShiftReportInput): number[] {
  const ids = new Set<number>();
  for (const entry of data.catEntries) {
    if (entry.entryType === CatEntryType.Individual) {
      ids.add(entry.catId);
    } else {
      for (const detail of entry.catDetails) ids.add(detail.catId);
    }
  }
  for (const meetAndGreet of data.meetAndGreets) {
    for (const id of meetAndGreet.catIds) ids.add(id);
  }
  for (const playGroup of data.playGroups) {
    for (const id of playGroup.catIds) ids.add(id);
  }
  for (const medicalNote of data.medicalNotes) ids.add(medicalNote.catId);
  return [...ids];
}

/**
 * The medical note rows to save. A note keeps its link to the urgent medical
 * concern raised for it only if that really is a medical concern about the
 * same cat, so a client can't attach an unrelated notification.
 */
export async function medicalNoteRows(
  db: Pick<typeof prisma, "notification">,
  notes: CreateShiftReportInput["medicalNotes"],
) {
  const ids = notes.flatMap((m) => (m.concernNotificationId ? [m.concernNotificationId] : []));
  const concerns = ids.length
    ? await db.notification.findMany({
        where: { id: { in: ids }, type: NotificationType.MedicalConcern },
        select: { id: true, catId: true },
      })
    : [];
  const catOfConcern = new Map(concerns.map((c) => [c.id, c.catId]));
  return notes.map((m) => ({
    catId: m.catId,
    note: m.note,
    urgent: m.urgent,
    concernNotificationId:
      m.concernNotificationId && catOfConcern.get(m.concernNotificationId) === m.catId
        ? m.concernNotificationId
        : null,
  }));
}

/** Advisory-lock key for the one-open-draft rule, per author and location. */
function draftLockKey(authorId: string, locationId: number): string {
  return `draft:${authorId}:${locationId}`;
}

function collectReferencedKennelMatesIds(data: CreateShiftReportInput): number[] {
  return [
    ...new Set(
      data.catEntries
        .filter((entry) => entry.entryType === CatEntryType.KennelMates)
        .map((entry) => entry.kennelMatesId),
    ),
  ];
}

// Runs every existence/membership check before any write — returns false (and
// has already written the error response) if something doesn't check out.
async function validateReferences(
  data: CreateShiftReportInput,
  locationId: number,
  res: Response,
): Promise<boolean> {
  const catIds = collectReferencedCatIds(data);
  const kennelMatesIds = collectReferencedKennelMatesIds(data);
  const kennelIds = [...new Set(data.kennelsStatus.map((k) => k.kennelId))];

  const [cats, kennelMatesList, kennels] = await Promise.all([
    catIds.length > 0 ? prisma.cat.findMany({ where: { id: { in: catIds }, locationId } }) : [],
    kennelMatesIds.length > 0
      ? prisma.kennelMates.findMany({
          where: { id: { in: kennelMatesIds }, locationId },
          include: { cats: true },
        })
      : [],
    kennelIds.length > 0
      ? prisma.kennel.findMany({ where: { id: { in: kennelIds }, locationId } })
      : [],
  ]);

  if (cats.length !== catIds.length) {
    res.status(404).json({ error: "One or more cats not found" });
    return false;
  }
  if (kennelMatesList.length !== kennelMatesIds.length) {
    res.status(404).json({ error: "One or more sets of kennel mates not found" });
    return false;
  }
  if (kennels.length !== kennelIds.length) {
    res.status(404).json({ error: "One or more kennels not found" });
    return false;
  }

  const kennelMatesById = new Map(
    kennelMatesList.map((kennelMates) => [kennelMates.id, kennelMates]),
  );
  for (const entry of data.catEntries) {
    if (entry.entryType !== CatEntryType.KennelMates) continue;
    const kennelMates = kennelMatesById.get(entry.kennelMatesId)!;
    const memberIds = new Set(kennelMates.cats.map((cat) => cat.id));
    for (const detail of entry.catDetails) {
      if (!memberIds.has(detail.catId)) {
        res.status(409).json({ error: "One or more cats are not part of these kennel mates" });
        return false;
      }
    }
  }

  return true;
}

// Optional filters: catId, kennelId, from/to (YYYY-MM-DD, inclusive) and
// authorId. A cat/kennel/date filter restricts results to Submitted reports,
// unless an authorId is also given: picking a person shows their drafts too.
// An unfiltered call keeps returning Drafts, since the main reports list shows them.
router.get("/", async (req, res: Response) => {
  const catId = parseIdParam(req.query.catId);
  const kennelId = parseIdParam(req.query.kennelId);
  const from = parseDateParam(req.query.from);
  const to = parseDateParam(req.query.to);
  const rawAuthorId = req.query.authorId;
  const authorId = rawAuthorId === undefined || rawAuthorId === "" ? undefined : rawAuthorId;
  if (
    catId === null ||
    kennelId === null ||
    from === null ||
    to === null ||
    (authorId !== undefined && typeof authorId !== "string")
  ) {
    res.status(400).json({ error: "Invalid filter value" });
    return;
  }

  const filtered = [catId, kennelId, from, to].some((v) => v !== undefined);
  const and: Prisma.ShiftReportWhereInput[] = [{ locationId: activeLocation(req).id }];
  if (filtered && authorId === undefined) and.push(submittedOnly);
  if (authorId !== undefined) and.push({ authorId });
  if (catId !== undefined) and.push(reportsInvolvingCat(catId));
  if (kennelId !== undefined) and.push({ kennelsStatus: { some: { kennelId } } });
  if (from !== undefined || to !== undefined) {
    and.push({ date: { ...(from && { gte: from }), ...(to && { lte: to }) } });
  }

  const where: Prisma.ShiftReportWhereInput = { AND: and };
  // total lets the list show "Page X of Y" without fetching every report.
  const [shiftReports, total] = await prisma.$transaction([
    prisma.shiftReport.findMany({
      where,
      include: shiftReportInclude,
      omit: outboxOmit,
      orderBy: [{ date: "desc" }, { id: "desc" }],
      ...parsePaging(req.query),
    }),
    prisma.shiftReport.count({ where }),
  ]);

  res.json({ shiftReports, total });
});

// Everyone who has written a report here, for the list's "Submitted by"
// filter. Includes deactivated users so their old reports stay findable.
router.get("/authors", async (req, res: Response) => {
  const authors = await prisma.user.findMany({
    where: { shiftReports: { some: { locationId: activeLocation(req).id } } },
    select: { id: true, name: true },
    orderBy: [{ name: "asc" }, { id: "asc" }],
  });
  res.json({ authors });
});

// The signed-in user's own open draft at this location (the most recently
// edited one, in case older data holds more than one), or null. Each user may
// have only one per location.
router.get("/my-draft", async (req, res: Response) => {
  const authorId = currentUser(req).id;
  const shiftReport = await prisma.shiftReport.findFirst({
    where: { authorId, locationId: activeLocation(req).id, status: ShiftReportStatus.Draft },
    include: shiftReportInclude,
    omit: outboxOmit,
    orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
  });
  res.json({ shiftReport });
});

// The most recent submitted report from anyone, for Home's "Last shift" card.
// Newest shift date first; between reports for the same date, the one
// submitted last.
router.get("/latest", async (req, res: Response) => {
  const shiftReport = await prisma.shiftReport.findFirst({
    where: { AND: [submittedOnly, { locationId: activeLocation(req).id }] },
    include: shiftReportInclude,
    omit: outboxOmit,
    orderBy: [{ date: "desc" }, { submittedAt: "desc" }, { id: "desc" }],
  });
  res.json({ shiftReport });
});

router.get("/:id", async (req, res: Response) => {
  const id = Number(req.params.id);

  const shiftReport = await prisma.shiftReport.findUnique({
    where: { id, locationId: activeLocation(req).id },
    include: shiftReportInclude,
    omit: outboxOmit,
  });
  if (!shiftReport) {
    res.status(404).json({ error: "Shift report not found" });
    return;
  }

  res.json({ shiftReport });
});

router.post("/", async (req, res: Response) => {
  const requestedStatus = resolveRequestedStatus(req.body);
  const contentSchema =
    requestedStatus === ShiftReportStatus.Draft ? draftShiftReportSchema : createShiftReportSchema;
  const parsed = validate(contentSchema, req.body, res);
  if (!parsed) return;
  const data = withoutMidDayWetFood(parsed);

  if (!(await validateReferences(data, activeLocation(req).id, res))) return;

  const authorId = currentUser(req).id;
  const locationId = activeLocation(req).id;

  // One open draft per user per location: a new report can't be started there
  // while one exists. The advisory lock serializes creates per author and
  // location so two tabs opening a new report at once can't both get past the check.
  const result = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${draftLockKey(authorId, locationId)}))`;
    const existingDraft = await tx.shiftReport.findFirst({
      where: { authorId, locationId, status: ShiftReportStatus.Draft },
      select: { id: true },
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
    });
    if (existingDraft) return { draftId: existingDraft.id };

    const created = await tx.shiftReport.create({
      data: {
        locationId,
        authorId,
        shiftType: data.shiftType ?? null,
        date: data.date,
        isSplitShift: data.isSplitShift,
        splitShiftPosition: data.splitShiftPosition ?? null,
        status: requestedStatus,
        submittedAt: requestedStatus === ShiftReportStatus.Submitted ? new Date() : null,
        cleaningNotes: data.cleaningNotes ?? null,
        suppliesNotes: data.suppliesNotes ?? null,
        otherNotes: data.otherNotes ?? null,
        catEntries: { create: data.catEntries.map(buildCatEntryCreate) },
        meetAndGreets: {
          create: data.meetAndGreets.map((meetAndGreet) => ({
            note: meetAndGreet.note,
            cats: { create: meetAndGreet.catIds.map((catId) => ({ catId })) },
          })),
        },
        playGroups: {
          create: data.playGroups.map((playGroup) => ({
            note: playGroup.note,
            cats: { create: playGroup.catIds.map((catId) => ({ catId })) },
          })),
        },
        medicalNotes: {
          create: await medicalNoteRows(prisma, data.medicalNotes),
        },
        kennelsStatus: {
          create: data.kennelsStatus.map((k) => ({
            kennelId: k.kennelId,
            reportedState: k.reportedState,
          })),
        },
      },
    });

    const shiftReport = await tx.shiftReport.findUniqueOrThrow({
      where: { id: created.id },
      include: shiftReportInclude,
      omit: outboxOmit,
    });
    return { shiftReport };
  });

  if ("draftId" in result) {
    res
      .status(409)
      .json({ error: "You already have a draft in progress", draftId: result.draftId });
    return;
  }
  res.status(201).json({ shiftReport: result.shiftReport });
});

router.put("/:id", async (req, res: Response) => {
  const id = Number(req.params.id);
  const user = currentUser(req);

  const existing = await prisma.shiftReport.findUnique({
    where: { id, locationId: activeLocation(req).id },
    include: { catEntries: { select: { id: true, entryType: true } } },
  });
  if (!existing) {
    res.status(404).json({ error: "Shift report not found" });
    return;
  }
  if (existing.authorId !== user.id && activeLocation(req).role !== LocationRole.Admin) {
    res.status(403).json({ error: "Only the report's author or an Admin can edit it" });
    return;
  }
  // A Submitted report is read-only; its author unsubmits it (POST
  // /:id/unsubmit) to turn it back into a Draft and edit that.
  if (existing.status === ShiftReportStatus.Submitted) {
    res.status(409).json({ error: "Unsubmit the report to edit it" });
    return;
  }

  const effectiveStatus = resolveRequestedStatus(req.body);
  const contentSchema =
    effectiveStatus === ShiftReportStatus.Draft ? draftShiftReportSchema : updateShiftReportSchema;

  const parsed = validate(contentSchema, req.body, res);
  if (!parsed) return;
  const data = withoutMidDayWetFood(parsed);

  if (!(await validateReferences(data, activeLocation(req).id, res))) return;

  const existingEntryById = new Map(existing.catEntries.map((entry) => [entry.id, entry]));
  for (const entry of data.catEntries) {
    if (entry.id === undefined) continue;
    const existingEntry = existingEntryById.get(entry.id);
    if (!existingEntry) {
      res.status(404).json({ error: "Cat entry not found on this report" });
      return;
    }
    if (existingEntry.entryType !== entry.entryType) {
      res
        .status(409)
        .json({ error: "Cannot change a cat entry's type — remove and re-add instead" });
      return;
    }
  }

  const incomingIds = new Set(
    data.catEntries
      .map((entry) => entry.id)
      .filter((entryId): entryId is number => entryId !== undefined),
  );
  const removedEntryIds = existing.catEntries
    .map((entry) => entry.id)
    .filter((entryId) => !incomingIds.has(entryId));

  await prisma.$transaction(
    async (tx) => {
      if (removedEntryIds.length > 0) {
        await tx.catEntry.deleteMany({ where: { id: { in: removedEntryIds } } });
      }

      for (const entry of data.catEntries) {
        if (entry.id === undefined) {
          await tx.catEntry.create({
            data: { ...buildCatEntryCreate(entry), shiftReportId: id },
          });
          continue;
        }

        if (entry.entryType === CatEntryType.Individual) {
          await tx.catEntry.update({
            where: { id: entry.id },
            data: {
              catId: entry.catId,
              fecalScores: entry.fecalScores,
              fecalEmpty: entry.fecalEmpty,
              pee: entry.pee,
              peePoopNotes: entry.peePoopNotes ?? null,
              dryFoodAmount: entry.dryFoodAmount ?? null,
              wetFoodAmount: entry.wetFoodAmount ?? null,
              foodNotes: entry.foodNotes ?? null,
            },
          });
          continue;
        }

        await tx.catEntry.update({
          where: { id: entry.id },
          data: {
            kennelMatesId: entry.kennelMatesId,
            fecalScores: entry.fecalScores,
            fecalEmpty: entry.fecalEmpty,
            pee: entry.pee,
            peePoopNotes: entry.peePoopNotes ?? null,
            dryFoodAmount: entry.dryFoodAmount ?? null,
            foodNotes: entry.foodNotes ?? null,
          },
        });

        const currentDetails = await tx.kennelMatesEntryCatDetail.findMany({
          where: { catEntryId: entry.id },
          select: { catId: true },
        });
        const incomingCatIds = new Set(entry.catDetails.map((detail) => detail.catId));
        const droppedCatIds = currentDetails
          .map((detail) => detail.catId)
          .filter((catId) => !incomingCatIds.has(catId));

        if (droppedCatIds.length > 0) {
          await tx.kennelMatesEntryCatDetail.deleteMany({
            where: { catEntryId: entry.id, catId: { in: droppedCatIds } },
          });
        }

        for (const detail of entry.catDetails) {
          await tx.kennelMatesEntryCatDetail.upsert({
            where: { catEntryId_catId: { catEntryId: entry.id, catId: detail.catId } },
            create: { catEntryId: entry.id, catId: detail.catId, ...detailFields(detail) },
            update: detailFields(detail),
          });
        }
      }

      await tx.meetAndGreet.deleteMany({ where: { shiftReportId: id } });
      for (const meetAndGreet of data.meetAndGreets) {
        await tx.meetAndGreet.create({
          data: {
            shiftReportId: id,
            note: meetAndGreet.note,
            cats: { create: meetAndGreet.catIds.map((catId) => ({ catId })) },
          },
        });
      }

      await tx.playGroup.deleteMany({ where: { shiftReportId: id } });
      for (const playGroup of data.playGroups) {
        await tx.playGroup.create({
          data: {
            shiftReportId: id,
            note: playGroup.note,
            cats: { create: playGroup.catIds.map((catId) => ({ catId })) },
          },
        });
      }

      await tx.medicalNote.deleteMany({ where: { shiftReportId: id } });
      if (data.medicalNotes.length > 0) {
        await tx.medicalNote.createMany({
          data: (await medicalNoteRows(tx, data.medicalNotes)).map((m) => ({
            ...m,
            shiftReportId: id,
          })),
        });
      }

      await tx.shiftReportKennelStatus.deleteMany({ where: { shiftReportId: id } });
      if (data.kennelsStatus.length > 0) {
        await tx.shiftReportKennelStatus.createMany({
          data: data.kennelsStatus.map((k) => ({
            shiftReportId: id,
            kennelId: k.kennelId,
            reportedState: k.reportedState,
          })),
        });
      }

      await tx.shiftReport.update({
        where: { id },
        data: {
          shiftType: data.shiftType ?? null,
          date: data.date,
          isSplitShift: data.isSplitShift,
          splitShiftPosition: data.splitShiftPosition ?? null,
          status: effectiveStatus,
          submittedAt: effectiveStatus === ShiftReportStatus.Submitted ? new Date() : null,
          cleaningNotes: data.cleaningNotes ?? null,
          suppliesNotes: data.suppliesNotes ?? null,
          otherNotes: data.otherNotes ?? null,
        },
      });
    },
    { timeout: 15_000 },
  );

  const shiftReport = await prisma.shiftReport.findUniqueOrThrow({
    where: { id },
    include: shiftReportInclude,
    omit: outboxOmit,
  });

  res.json({ shiftReport });
});

// Only the author can unsubmit their Submitted report, turning it back into
// their Draft so they can correct it and submit again. Resubmitting sends the
// group a fresh email, marked "(Updated)" if the first one already went out.
// Blocked while the author has another Draft open, to keep the one-open-draft
// rule that POST enforces (under the same per-author lock).
router.post("/:id/unsubmit", async (req, res: Response) => {
  const id = Number(req.params.id);
  const user = currentUser(req);

  const existing = await prisma.shiftReport.findUnique({
    where: { id, locationId: activeLocation(req).id },
    select: { authorId: true, locationId: true, status: true },
  });
  if (!existing) {
    res.status(404).json({ error: "Shift report not found" });
    return;
  }
  if (existing.authorId !== user.id) {
    res.status(403).json({ error: "Only the report's author can unsubmit it" });
    return;
  }

  const result = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${draftLockKey(existing.authorId, existing.locationId)}))`;
    const report = await tx.shiftReport.findUniqueOrThrow({
      where: { id },
      select: { status: true, emailSentAt: true, resubmitted: true },
    });
    if (report.status !== ShiftReportStatus.Submitted) return { notSubmitted: true as const };

    const otherDraft = await tx.shiftReport.findFirst({
      where: {
        authorId: existing.authorId,
        locationId: existing.locationId,
        status: ShiftReportStatus.Draft,
      },
      select: { id: true },
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
    });
    if (otherDraft) return { draftId: otherDraft.id };

    await tx.shiftReport.update({
      where: { id },
      data: {
        status: ShiftReportStatus.Draft,
        submittedAt: null,
        resubmitted: report.resubmitted || report.emailSentAt !== null,
        emailSentAt: null,
        emailAttempts: 0,
        emailLastError: null,
        // Resubmitting follows the email setting at that time.
        emailSkipped: false,
      },
    });
    const shiftReport = await tx.shiftReport.findUniqueOrThrow({
      where: { id },
      include: shiftReportInclude,
      omit: outboxOmit,
    });
    return { shiftReport };
  });

  if ("notSubmitted" in result) {
    res.status(409).json({ error: "Only a submitted report can be unsubmitted" });
    return;
  }
  if ("draftId" in result) {
    res.status(409).json({
      error: "You already have a draft in progress — submit or discard it first",
      draftId: result.draftId,
    });
    return;
  }
  res.json({ shiftReport: result.shiftReport });
});

// Admins can delete any report; an author can discard their own Draft (most
// often one they forgot to submit), but never a Submitted report.
router.delete("/:id", async (req, res: Response) => {
  const id = Number(req.params.id);
  const user = currentUser(req);

  const existing = await prisma.shiftReport.findUnique({
    where: { id, locationId: activeLocation(req).id },
  });
  if (!existing) {
    res.status(404).json({ error: "Shift report not found" });
    return;
  }
  const isAdmin = activeLocation(req).role === LocationRole.Admin;
  const isOwnDraft = existing.authorId === user.id && existing.status === ShiftReportStatus.Draft;
  if (!isAdmin && !isOwnDraft) {
    res.status(403).json({
      error: "Only an Admin can delete this report — authors can only discard their own draft",
    });
    return;
  }

  // Storage isn't transactional with Postgres, so the files are queued in the
  // same transaction and deleted after commit (and retried) by the outbox.
  await prisma.$transaction(async (tx) => {
    const photos = await tx.photo.findMany({
      where: { shiftReportId: id },
      select: { storageKey: true, thumbnailKey: true },
    });
    await tx.shiftReport.delete({ where: { id } });
    await queueStorageDeletes(tx, photoStorageKeys(photos));
  });

  res.json({ message: "Shift report deleted" });
});

export default router;

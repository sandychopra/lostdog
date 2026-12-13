import { Router, type Response } from "express";
import {
  createReminderSchema,
  moveReminderSchema,
  updateReminderSchema,
} from "shared/schemas/reminders.ts";
import { LocationRole } from "shared/constants/locationRole.ts";
import { validate } from "../lib/validate.ts";
import { prisma } from "../lib/prisma.ts";
import {
  activeLocation,
  requireLocation,
  requireLocationAdmin,
} from "../middleware/requireLocation.ts";

const router = Router();

// Every route acts in the request's location (X-Location-Id); see requireLocation.
router.use(requireLocation);

// Each location has its own reminders. Everyone sees the active ones (Home
// rotates through them); Admins can ask for hidden ones too, for the
// management page.
router.get("/", async (req, res: Response) => {
  const location = activeLocation(req);
  const includeInactive =
    location.role === LocationRole.Admin && req.query.includeInactive === "true";
  const reminders = await prisma.reminder.findMany({
    where: { locationId: location.id, ...(!includeInactive && { active: true }) },
    orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
  });
  res.json({ reminders });
});

router.post("/", requireLocationAdmin, async (req, res: Response) => {
  const data = validate(createReminderSchema, req.body, res);
  if (!data) return;

  const locationId = activeLocation(req).id;
  const last = await prisma.reminder.findFirst({
    where: { locationId },
    orderBy: { sortOrder: "desc" },
  });
  const reminder = await prisma.reminder.create({
    data: { locationId, text: data.text, sortOrder: (last?.sortOrder ?? 0) + 1 },
  });
  res.status(201).json({ reminder });
});

router.put("/:id", requireLocationAdmin, async (req, res: Response) => {
  const id = Number(req.params.id);
  const data = validate(updateReminderSchema, req.body, res);
  if (!data) return;

  const existing = await prisma.reminder.findFirst({
    where: { id, locationId: activeLocation(req).id },
  });
  if (!existing) {
    res.status(404).json({ error: "Reminder not found" });
    return;
  }
  const reminder = await prisma.reminder.update({ where: { id }, data });
  res.json({ reminder });
});

// Swaps a reminder with its neighbour; moving past either end is a no-op.
router.post("/:id/move", requireLocationAdmin, async (req, res: Response) => {
  const id = Number(req.params.id);
  const data = validate(moveReminderSchema, req.body, res);
  if (!data) return;

  const reminder = await prisma.reminder.findFirst({
    where: { id, locationId: activeLocation(req).id },
  });
  if (!reminder) {
    res.status(404).json({ error: "Reminder not found" });
    return;
  }

  const up = data.direction === "up";
  const neighbour = await prisma.reminder.findFirst({
    where: {
      locationId: reminder.locationId,
      sortOrder: up ? { lt: reminder.sortOrder } : { gt: reminder.sortOrder },
    },
    orderBy: { sortOrder: up ? "desc" : "asc" },
  });
  if (neighbour) {
    await prisma.$transaction([
      prisma.reminder.update({ where: { id }, data: { sortOrder: neighbour.sortOrder } }),
      prisma.reminder.update({
        where: { id: neighbour.id },
        data: { sortOrder: reminder.sortOrder },
      }),
    ]);
  }
  res.status(204).end();
});

router.delete("/:id", requireLocationAdmin, async (req, res: Response) => {
  const id = Number(req.params.id);
  const existing = await prisma.reminder.findFirst({
    where: { id, locationId: activeLocation(req).id },
  });
  if (!existing) {
    res.status(404).json({ error: "Reminder not found" });
    return;
  }
  await prisma.reminder.delete({ where: { id } });
  res.status(204).end();
});

export default router;

import { Router, type Response } from "express";
import {
  createReminderSchema,
  moveReminderSchema,
  updateReminderSchema,
} from "shared/schemas/reminders.ts";
import { Role } from "shared/constants/role.ts";
import { requireAuth, type AuthedRequest } from "../middleware/requireAuth.ts";
import { requireAdmin } from "../middleware/requireAdmin.ts";
import { validate } from "../lib/validate.ts";
import { prisma } from "../lib/prisma.ts";

const router = Router();

// Everyone sees the active reminders (Home rotates through them); Admins can
// ask for hidden ones too, for the management page.
router.get("/", requireAuth, async (req, res: Response) => {
  const isAdmin = (req as AuthedRequest).session.user.role === Role.Admin;
  const includeInactive = isAdmin && req.query.includeInactive === "true";
  const reminders = await prisma.reminder.findMany({
    where: includeInactive ? undefined : { active: true },
    orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
  });
  res.json({ reminders });
});

router.post("/", requireAuth, requireAdmin, async (req, res: Response) => {
  const data = validate(createReminderSchema, req.body, res);
  if (!data) return;

  const last = await prisma.reminder.findFirst({ orderBy: { sortOrder: "desc" } });
  const reminder = await prisma.reminder.create({
    data: { text: data.text, sortOrder: (last?.sortOrder ?? 0) + 1 },
  });
  res.status(201).json({ reminder });
});

router.put("/:id", requireAuth, requireAdmin, async (req, res: Response) => {
  const id = Number(req.params.id);
  const data = validate(updateReminderSchema, req.body, res);
  if (!data) return;

  const existing = await prisma.reminder.findUnique({ where: { id } });
  if (!existing) {
    res.status(404).json({ error: "Reminder not found" });
    return;
  }
  const reminder = await prisma.reminder.update({ where: { id }, data });
  res.json({ reminder });
});

// Swaps a reminder with its neighbour; moving past either end is a no-op.
router.post("/:id/move", requireAuth, requireAdmin, async (req, res: Response) => {
  const id = Number(req.params.id);
  const data = validate(moveReminderSchema, req.body, res);
  if (!data) return;

  const reminder = await prisma.reminder.findUnique({ where: { id } });
  if (!reminder) {
    res.status(404).json({ error: "Reminder not found" });
    return;
  }

  const up = data.direction === "up";
  const neighbour = await prisma.reminder.findFirst({
    where: { sortOrder: up ? { lt: reminder.sortOrder } : { gt: reminder.sortOrder } },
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

router.delete("/:id", requireAuth, requireAdmin, async (req, res: Response) => {
  const id = Number(req.params.id);
  const existing = await prisma.reminder.findUnique({ where: { id } });
  if (!existing) {
    res.status(404).json({ error: "Reminder not found" });
    return;
  }
  await prisma.reminder.delete({ where: { id } });
  res.status(204).end();
});

export default router;

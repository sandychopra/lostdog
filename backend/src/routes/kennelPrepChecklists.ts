import { Router, type Response } from "express";
import { currentUser } from "../middleware/requireAuth.ts";
import { prisma } from "../lib/prisma.ts";
import {
  completeChecklistAction,
  InvalidChecklistActionError,
  uncompleteChecklistAction,
} from "../lib/kennelPrepChecklists.ts";
import { activeLocation, requireLocation } from "../middleware/requireLocation.ts";

const checklistActionInclude = {
  kennel: { select: { id: true, number: true } },
  cat: { select: { id: true, name: true } },
  kennelMates: { select: { id: true, cats: { select: { id: true, name: true } } } },
} as const;

const router = Router();

// Every route acts in the request's location (X-Location-Id); see requireLocation.
router.use(requireLocation);

// Checklist creation happens via POST /api/notifications (an ad-hoc Manual
// notification can carry a task list) — this router only completes (and
// undoes) tasks.
for (const [path, run] of [
  ["complete", completeChecklistAction],
  ["uncomplete", uncompleteChecklistAction],
] as const) {
  router.patch(`/actions/:id/${path}`, async (req, res: Response) => {
    const id = Number(req.params.id);
    const actorId = currentUser(req).id;

    // A step belongs to its checklist's location.
    const existing = await prisma.checklistAction.findUnique({ where: { id } });
    const checklist =
      existing &&
      (await prisma.kennelPrepChecklist.findUnique({
        where: { id: existing.checklistId, locationId: activeLocation(req).id },
      }));
    if (!existing || !checklist) {
      res.status(404).json({ error: "Checklist action not found" });
      return;
    }

    try {
      await prisma.$transaction((tx) => run(tx, { checklistActionId: id, actorId }));
    } catch (err) {
      if (err instanceof InvalidChecklistActionError) {
        res.status(409).json({ error: err.message });
        return;
      }
      throw err;
    }

    const action = await prisma.checklistAction.findUniqueOrThrow({
      where: { id },
      include: checklistActionInclude,
    });
    res.json({ action });
  });
}

export default router;

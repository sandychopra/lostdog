import { Router, type Response } from "express";
import { TaskState } from "shared/constants/taskState.ts";
import { currentUser } from "../middleware/requireAuth.ts";
import { prisma } from "../lib/prisma.ts";
import { completeSignTask, uncompleteSignTask, SignTaskConflictError } from "../lib/catStatus.ts";
import { activeLocation, requireLocation } from "../middleware/requireLocation.ts";

const router = Router();

// Every route acts in the request's location (X-Location-Id); see requireLocation.
router.use(requireLocation);

// SignTasks are still system-created only (see catStatus.ts) — no POST here —
// but completion now happens directly from the Notifications page rather than
// via a ShiftReport submission.
router.get("/", async (req, res: Response) => {
  const signTasks = await prisma.signTask.findMany({
    where: { locationId: activeLocation(req).id, state: TaskState.Open },
    include: {
      cat: { select: { id: true, name: true } },
      kennel: { select: { id: true, number: true } },
    },
    orderBy: { id: "asc" },
  });

  res.json({ signTasks });
});

router.patch("/:id/complete", async (req, res: Response) => {
  const id = Number(req.params.id);
  const actorId = currentUser(req).id;

  const existing = await prisma.signTask.findUnique({
    where: { id, locationId: activeLocation(req).id },
  });
  if (!existing) {
    res.status(404).json({ error: "Sign task not found" });
    return;
  }
  if (existing.state !== TaskState.Open) {
    res.status(409).json({ error: "Sign task is not open" });
    return;
  }

  const signTask = await prisma.$transaction((tx) =>
    completeSignTask(tx, { signTaskId: id, actorId }),
  );

  res.json({ signTask });
});

router.patch("/:id/uncomplete", async (req, res: Response) => {
  const id = Number(req.params.id);
  const actorId = currentUser(req).id;

  const existing = await prisma.signTask.findUnique({
    where: { id, locationId: activeLocation(req).id },
  });
  if (!existing) {
    res.status(404).json({ error: "Sign task not found" });
    return;
  }
  if (existing.state !== TaskState.Done) {
    res.status(409).json({ error: "Sign task is not completed" });
    return;
  }

  try {
    const signTask = await prisma.$transaction((tx) =>
      uncompleteSignTask(tx, { signTaskId: id, actorId }),
    );
    res.json({ signTask });
  } catch (err) {
    if (err instanceof SignTaskConflictError) {
      res.status(409).json({ error: err.message });
      return;
    }
    throw err;
  }
});

export default router;

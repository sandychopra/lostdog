import { Router, type Response, type Request } from "express";
import { createKennelMoveRequestSchema } from "shared/schemas/kennelMoveRequests.ts";
import { TaskState } from "shared/constants/taskState.ts";
import { currentUser } from "../middleware/requireAuth.ts";
import { validate } from "../lib/validate.ts";
import { prisma } from "../lib/prisma.ts";
import {
  createKennelMoveRequest,
  cancelKennelMoveRequest,
  completeKennelMoveRequest,
  InvalidKennelMoveError,
  uncompleteKennelMoveRequest,
} from "../lib/kennelMoveRequests.ts";
import { isKennelOccupied } from "../lib/kennelResets.ts";
import {
  activeLocation,
  requireLocation,
  requireLocationAdmin,
} from "../middleware/requireLocation.ts";

const router = Router();

// Every route acts in the request's location (X-Location-Id); see requireLocation.
router.use(requireLocation);

const kennelMoveRequestInclude = {
  cat: { select: { id: true, name: true } },
  kennelMates: { select: { id: true, cats: { select: { id: true, name: true } } } },
  fromKennel: { select: { id: true, number: true } },
  toKennel: { select: { id: true, number: true } },
} as const;

router.get("/", async (req, res: Response) => {
  const kennelMoveRequests = await prisma.kennelMoveRequest.findMany({
    where: { locationId: activeLocation(req).id, state: TaskState.Open },
    include: kennelMoveRequestInclude,
  });

  res.json({ kennelMoveRequests });
});

router.post("/", requireLocationAdmin, async (req: Request, res: Response) => {
  const data = validate(createKennelMoveRequestSchema, req.body, res);
  if (!data) return;

  const locationId = activeLocation(req).id;
  const toKennel = await prisma.kennel.findUnique({
    where: { id: data.toKennelId, locationId, deletedAt: null },
  });
  if (!toKennel) {
    res.status(404).json({ error: "Destination kennel not found" });
    return;
  }
  if (await isKennelOccupied(prisma, data.toKennelId)) {
    res.status(409).json({ error: `Kennel ${toKennel.number} is already occupied` });
    return;
  }

  if (data.catId !== undefined) {
    const cat = await prisma.cat.findUnique({ where: { id: data.catId, locationId } });
    if (!cat || !cat.active) {
      res.status(404).json({ error: "Cat not found" });
      return;
    }
    if (cat.kennelId !== data.fromKennelId) {
      res.status(409).json({ error: "Cat is not currently in that kennel" });
      return;
    }
  } else {
    const kennelMates = await prisma.kennelMates.findUnique({
      where: { id: data.kennelMatesId!, locationId },
    });
    if (!kennelMates) {
      res.status(404).json({ error: "Kennel mates not found" });
      return;
    }
    if (kennelMates.kennelId !== data.fromKennelId) {
      res.status(409).json({ error: "These kennel mates are not currently in that kennel" });
      return;
    }
  }

  const requestedById = currentUser(req).id;

  const kennelMoveRequest = await prisma.$transaction((tx) =>
    createKennelMoveRequest(tx, { ...data, requestedById }),
  );

  res.status(201).json({ kennelMoveRequest });
});

router.patch("/:id/cancel", requireLocationAdmin, async (req, res: Response) => {
  const id = Number(req.params.id);
  const actorId = currentUser(req).id;

  const existing = await prisma.kennelMoveRequest.findUnique({
    where: { id, locationId: activeLocation(req).id },
  });
  if (!existing) {
    res.status(404).json({ error: "Kennel move request not found" });
    return;
  }

  try {
    await prisma.$transaction((tx) =>
      cancelKennelMoveRequest(tx, { kennelMoveRequestId: id, actorId }),
    );
  } catch (err) {
    if (err instanceof InvalidKennelMoveError) {
      res.status(409).json({ error: err.message });
      return;
    }
    throw err;
  }

  res.json({ message: "Kennel move request cancelled" });
});

// Completed directly from the Notifications page — any authenticated user, same as a Sign Task.
router.patch("/:id/complete", async (req, res: Response) => {
  const id = Number(req.params.id);
  const actorId = currentUser(req).id;

  const existing = await prisma.kennelMoveRequest.findUnique({
    where: { id, locationId: activeLocation(req).id },
  });
  if (!existing) {
    res.status(404).json({ error: "Kennel move request not found" });
    return;
  }

  try {
    await prisma.$transaction((tx) =>
      completeKennelMoveRequest(tx, { kennelMoveRequestId: id, actorId }),
    );
  } catch (err) {
    if (err instanceof InvalidKennelMoveError) {
      res.status(409).json({ error: err.message });
      return;
    }
    throw err;
  }

  const kennelMoveRequest = await prisma.kennelMoveRequest.findUniqueOrThrow({
    where: { id },
    include: kennelMoveRequestInclude,
  });
  res.json({ kennelMoveRequest });
});

// Undoes a mistaken completion — any authenticated user, like unticking a
// sign or a kennel reset — while the move hasn't been overtaken.
router.patch("/:id/uncomplete", async (req, res: Response) => {
  const id = Number(req.params.id);
  const actorId = currentUser(req).id;

  const existing = await prisma.kennelMoveRequest.findUnique({
    where: { id, locationId: activeLocation(req).id },
  });
  if (!existing) {
    res.status(404).json({ error: "Kennel move request not found" });
    return;
  }

  try {
    await prisma.$transaction((tx) =>
      uncompleteKennelMoveRequest(tx, { kennelMoveRequestId: id, actorId }),
    );
  } catch (err) {
    if (err instanceof InvalidKennelMoveError) {
      res.status(409).json({ error: err.message });
      return;
    }
    throw err;
  }

  const kennelMoveRequest = await prisma.kennelMoveRequest.findUniqueOrThrow({
    where: { id },
    include: kennelMoveRequestInclude,
  });
  res.json({ kennelMoveRequest });
});

export default router;

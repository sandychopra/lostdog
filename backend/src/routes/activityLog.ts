import { Router, type Response } from "express";
import { ActivityEntityType } from "shared/constants/activityLog.ts";
import { prisma } from "../lib/prisma.ts";
import { parseIdParam, parsePaging } from "../lib/reportQueries.ts";
import {
  activeLocation,
  requireLocation,
  requireLocationAdmin,
} from "../middleware/requireLocation.ts";

const router = Router();

// Every route acts in the request's location (X-Location-Id); see requireLocation.
router.use(requireLocation);

// Admin-only audit trail for a single Cat or Kennel, newest first.
router.get("/", requireLocationAdmin, async (req, res: Response) => {
  const entityType = req.query.entityType;
  const entityId = parseIdParam(req.query.entityId);
  if (
    (entityType !== ActivityEntityType.Cat && entityType !== ActivityEntityType.Kennel) ||
    !entityId
  ) {
    res.status(400).json({ error: "entityType (Cat or Kennel) and entityId are required" });
    return;
  }

  // A kennel's history is its location's. A cat's whole history follows it
  // when it's transferred, so it's shown once the cat is in this location.
  const locationId = activeLocation(req).id;
  if (entityType === ActivityEntityType.Cat) {
    const cat = await prisma.cat.findFirst({ where: { id: entityId, locationId } });
    if (!cat) {
      res.status(404).json({ error: "Cat not found" });
      return;
    }
  }

  const activity = await prisma.activityLog.findMany({
    where: {
      entityType,
      entityId,
      ...(entityType === ActivityEntityType.Kennel && { locationId }),
    },
    include: { actor: { select: { id: true, name: true } } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    ...parsePaging(req.query),
  });

  res.json({ activity });
});

export default router;

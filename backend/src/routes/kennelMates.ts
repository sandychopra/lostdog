import { Router, type Response } from "express";
import {
  addKennelMatesCatSchema,
  createKennelMatesSchema,
  updateKennelMatesSchema,
} from "shared/schemas/kennelMates.ts";
import { currentUser } from "../middleware/requireAuth.ts";
import { validate } from "../lib/validate.ts";
import { prisma } from "../lib/prisma.ts";
import { isKennelOccupied, markKennelNeedsReset, markKennelOccupied } from "../lib/kennelResets.ts";
import { logActivity } from "../lib/activityLog.ts";
import { addCatToKennelMates, removeCatFromKennelMates } from "../lib/kennelMates.ts";
import { activeLocation, requireLocation } from "../middleware/requireLocation.ts";

const router = Router();

// Every route acts in the request's location (X-Location-Id); see requireLocation.
router.use(requireLocation);

router.post("/", async (req, res: Response) => {
  const actorId = currentUser(req).id;
  const data = validate(createKennelMatesSchema, req.body, res);
  if (!data) return;

  const locationId = activeLocation(req).id;
  const cats = await prisma.cat.findMany({
    where: { id: { in: data.catIds }, locationId, active: true },
  });
  if (cats.length !== data.catIds.length) {
    res.status(404).json({ error: "One or more cats not found" });
    return;
  }
  if (cats.some((cat) => cat.kennelMatesId !== null)) {
    res.status(409).json({ error: "One or more cats already have kennel mates" });
    return;
  }

  const kennel = await prisma.kennel.findUnique({
    where: { id: data.kennelId, locationId, deletedAt: null },
  });
  if (!kennel) {
    res.status(404).json({ error: "Kennel not found" });
    return;
  }

  const currentKennelIds = new Set(
    cats.map((cat) => cat.kennelId).filter((id): id is number => id !== null),
  );
  const destinationIsOwnKennel = currentKennelIds.has(data.kennelId);

  if (!destinationIsOwnKennel) {
    if (await isKennelOccupied(prisma, data.kennelId)) {
      res.status(409).json({ error: "That kennel is already occupied" });
      return;
    }
  }

  const kennelsToVacate = [...currentKennelIds].filter((id) => id !== data.kennelId);

  const kennelMates = await prisma.$transaction(async (tx) => {
    const created = await tx.kennelMates.create({
      data: { locationId, kennelId: data.kennelId, bonded: data.bonded },
    });

    await tx.cat.updateMany({
      where: { id: { in: data.catIds } },
      data: { kennelMatesId: created.id, kennelId: null },
    });

    await markKennelOccupied(tx, data.kennelId, actorId);

    for (const kennelId of kennelsToVacate) {
      await markKennelNeedsReset(tx, kennelId, actorId);
    }

    for (const cat of cats) {
      await logActivity(tx, {
        entityType: "Cat",
        entityId: cat.id,
        action: "Update",
        actorId,
        description: `Joined kennel mates ${created.id} in kennel ${kennel.number}`,
      });
    }

    return created;
  });

  res.status(201).json({ kennelMates });
});

router.put("/:id", async (req, res: Response) => {
  const id = Number(req.params.id);

  const data = validate(updateKennelMatesSchema, req.body, res);
  if (!data) return;

  const locationId = activeLocation(req).id;
  const kennelMates = await prisma.kennelMates.findUnique({ where: { id, locationId } });
  if (!kennelMates) {
    res.status(404).json({ error: "Kennel mates not found" });
    return;
  }

  if (data.bonded) {
    const catCount = await prisma.cat.count({ where: { kennelMatesId: id } });
    if (catCount !== 2) {
      res.status(400).json({ error: "Bonded can only be set on kennel mates of exactly two cats" });
      return;
    }
  }

  const updated = await prisma.kennelMates.update({ where: { id }, data: { bonded: data.bonded } });

  res.json({ kennelMates: updated });
});

router.post("/:id/cats", async (req, res: Response) => {
  const id = Number(req.params.id);
  const actorId = currentUser(req).id;

  const data = validate(addKennelMatesCatSchema, req.body, res);
  if (!data) return;

  const locationId = activeLocation(req).id;
  const kennelMates = await prisma.kennelMates.findUnique({ where: { id, locationId } });
  if (!kennelMates) {
    res.status(404).json({ error: "Kennel mates not found" });
    return;
  }

  const cat = await prisma.cat.findUnique({ where: { id: data.catId, locationId } });
  if (!cat || !cat.active) {
    res.status(404).json({ error: "Cat not found" });
    return;
  }
  if (cat.kennelMatesId !== null) {
    res.status(409).json({ error: "This cat already has kennel mates" });
    return;
  }

  const kennelToVacate =
    cat.kennelId !== null && cat.kennelId !== kennelMates.kennelId ? cat.kennelId : null;

  await prisma.$transaction(async (tx) => {
    await addCatToKennelMates(tx, { catId: data.catId, kennelMatesId: id, actorId });

    if (kennelToVacate !== null) {
      await markKennelNeedsReset(tx, kennelToVacate, actorId, data.catId);
    }
  });

  res.json({ message: "Cat added to kennel mates" });
});

router.delete("/:id/cats/:catId", async (req, res: Response) => {
  const kennelMatesId = Number(req.params.id);
  const catId = Number(req.params.catId);
  const actorId = currentUser(req).id;

  const locationId = activeLocation(req).id;
  const kennelMates = await prisma.kennelMates.findUnique({
    where: { id: kennelMatesId, locationId },
  });
  if (!kennelMates) {
    res.status(404).json({ error: "Kennel mates not found" });
    return;
  }

  const cat = await prisma.cat.findUnique({ where: { id: catId, locationId } });
  if (!cat || cat.kennelMatesId !== kennelMatesId) {
    res.status(404).json({ error: "Cat not found in these kennel mates" });
    return;
  }

  await prisma.$transaction((tx) =>
    removeCatFromKennelMates(tx, { catId, kennelMatesId, actorId }),
  );

  res.json({ message: "Cat removed from kennel mates" });
});

export default router;

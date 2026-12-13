import { TaskState } from "shared/constants/taskState.ts";
import { ActivityAction, ActivityEntityType } from "shared/constants/activityLog.ts";
import type { Prisma } from "../generated/prisma/client.ts";
import { logActivity } from "./activityLog.ts";

type Tx = Prisma.TransactionClient;

export interface RemoveCatFromKennelMatesResult {
  /** The group's kennel at the time of removal. */
  kennelMatesKennelId: number | null;
  /** Cats still in the kennel after removal (0 means the kennel is now empty). */
  catsLeftInKennel: number;
}

/**
 * Ends a group that no longer has cats sharing a kennel. Open move requests for
 * it are cancelled first. The row is only deleted when nothing references it:
 * shift-report entries, checklist steps and move requests keep their group
 * (their check constraints require a cat or a group), so a group with history
 * is retired instead — it keeps its id but no longer holds a kennel.
 */
async function retireKennelMates(tx: Tx, kennelMatesId: number, actorId: string): Promise<void> {
  const openMoves = await tx.kennelMoveRequest.findMany({
    where: { kennelMatesId, state: TaskState.Open },
  });
  for (const move of openMoves) {
    await tx.kennelMoveRequest.update({
      where: { id: move.id },
      data: { state: TaskState.Cancelled },
    });
    if (move.notificationId !== null) {
      await tx.notification.update({
        where: { id: move.notificationId },
        data: { resolved: true, resolvedAt: new Date(), resolvedById: actorId },
      });
    }
  }

  const [entries, checklistSteps, moves] = await Promise.all([
    tx.catEntry.count({ where: { kennelMatesId } }),
    tx.checklistAction.count({ where: { kennelMatesId } }),
    tx.kennelMoveRequest.count({ where: { kennelMatesId } }),
  ]);
  if (entries + checklistSteps + moves > 0) {
    await tx.kennelMates.update({
      where: { id: kennelMatesId },
      data: { kennelId: null, bonded: false },
    });
  } else {
    await tx.kennelMates.delete({ where: { id: kennelMatesId } });
  }
}

/**
 * Takes a cat out of its group (the cat ends up with no group and no kennel).
 * A group left with one cat dissolves — that cat takes the group's kennel — and
 * a group left with none is retired (see retireKennelMates). Shared by the Admin "Remove from kennel mates"
 * action, Confirm Pickup and Return to RCC.
 */
export async function removeCatFromKennelMates(
  tx: Tx,
  args: { catId: number; kennelMatesId: number; actorId: string; reason?: string },
): Promise<RemoveCatFromKennelMatesResult> {
  const kennelMates = await tx.kennelMates.findUniqueOrThrow({ where: { id: args.kennelMatesId } });

  await tx.cat.update({ where: { id: args.catId }, data: { kennelMatesId: null, kennelId: null } });
  await logActivity(tx, {
    entityType: ActivityEntityType.Cat,
    entityId: args.catId,
    action: ActivityAction.Update,
    actorId: args.actorId,
    description: args.reason
      ? `Removed from kennel mates ${args.kennelMatesId} (${args.reason})`
      : `Removed from kennel mates ${args.kennelMatesId}`,
  });

  const otherCats = await tx.cat.findMany({ where: { kennelMatesId: args.kennelMatesId } });

  if (otherCats.length === 1) {
    const lastCat = otherCats[0]!;
    await tx.cat.update({
      where: { id: lastCat.id },
      data: { kennelMatesId: null, kennelId: kennelMates.kennelId },
    });
    await logActivity(tx, {
      entityType: ActivityEntityType.Cat,
      entityId: lastCat.id,
      action: ActivityAction.Update,
      actorId: args.actorId,
      description: `Kennel mates ${args.kennelMatesId} dissolved`,
    });
    await retireKennelMates(tx, args.kennelMatesId, args.actorId);
  } else if (otherCats.length === 0) {
    await retireKennelMates(tx, args.kennelMatesId, args.actorId);
  }

  return { kennelMatesKennelId: kennelMates.kennelId, catsLeftInKennel: otherCats.length };
}

/**
 * Puts an ungrouped cat into an existing group (it gives up any kennel of its
 * own). Bonded is pairwise-only, so a bonded group gaining a third cat loses
 * the flag. Vacating the cat's previous kennel is the caller's job.
 */
export async function addCatToKennelMates(
  tx: Tx,
  args: { catId: number; kennelMatesId: number; actorId: string },
): Promise<void> {
  const kennelMates = await tx.kennelMates.findUniqueOrThrow({ where: { id: args.kennelMatesId } });
  await tx.cat.update({
    where: { id: args.catId },
    data: { kennelMatesId: kennelMates.id, kennelId: null },
  });
  await logActivity(tx, {
    entityType: ActivityEntityType.Cat,
    entityId: args.catId,
    action: ActivityAction.Update,
    actorId: args.actorId,
    description: `Joined kennel mates ${kennelMates.id}`,
  });
  if (kennelMates.bonded) {
    await tx.kennelMates.update({ where: { id: kennelMates.id }, data: { bonded: false } });
  }
}

export class KennelOccupiedError extends Error {
  constructor() {
    super("That kennel is already occupied");
  }
}

/**
 * Assigns an ungrouped cat to a kennel. An empty kennel just takes the cat.
 * An occupied one throws KennelOccupiedError unless `shareKennel` is set, in
 * which case the cat becomes a kennel mate: it joins the kennel's group, or
 * forms a new group with the individual cat already there (bonded if asked
 * and it's a pair). Takes a per-kennel advisory lock so two saves into the
 * same kennel can't both see it empty. Kennel state and vacating the cat's
 * previous kennel are the caller's job.
 */
export async function placeCatInKennel(
  tx: Tx,
  args: {
    catId: number;
    kennelId: number;
    actorId: string;
    shareKennel?: boolean;
    bonded?: boolean;
  },
): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`kennel:${args.kennelId}`}))`;

  // Callers look both up in the request's location; this is the backstop that
  // a cat never lands in another location's kennel.
  const [kennel, cat] = await Promise.all([
    tx.kennel.findUniqueOrThrow({ where: { id: args.kennelId }, select: { locationId: true } }),
    tx.cat.findUniqueOrThrow({ where: { id: args.catId }, select: { locationId: true } }),
  ]);
  if (kennel.locationId !== cat.locationId) {
    throw new Error(`Cat ${args.catId} and kennel ${args.kennelId} are in different locations`);
  }

  const [kennelMates, occupants] = await Promise.all([
    tx.kennelMates.findFirst({ where: { kennelId: args.kennelId } }),
    tx.cat.findMany({
      where: { kennelId: args.kennelId, active: true, id: { not: args.catId } },
    }),
  ]);

  if (!kennelMates && occupants.length === 0) {
    await tx.cat.update({ where: { id: args.catId }, data: { kennelId: args.kennelId } });
    return;
  }
  if (!args.shareKennel) throw new KennelOccupiedError();

  if (kennelMates) {
    await addCatToKennelMates(tx, {
      catId: args.catId,
      kennelMatesId: kennelMates.id,
      actorId: args.actorId,
    });
    return;
  }

  const catIds = [...occupants.map((c) => c.id), args.catId];
  const created = await tx.kennelMates.create({
    data: {
      locationId: kennel.locationId,
      kennelId: args.kennelId,
      bonded: args.bonded === true && catIds.length === 2,
    },
  });
  await tx.cat.updateMany({
    where: { id: { in: catIds } },
    data: { kennelMatesId: created.id, kennelId: null },
  });
  for (const catId of catIds) {
    await logActivity(tx, {
      entityType: ActivityEntityType.Cat,
      entityId: catId,
      action: ActivityAction.Update,
      actorId: args.actorId,
      description: `Joined kennel mates ${created.id} as kennel mates`,
    });
  }
}

import { TaskState } from "shared/constants/taskState.ts";
import { ActivityAction, ActivityEntityType } from "shared/constants/activityLog.ts";
import type { Prisma } from "../generated/prisma/client.ts";
import { logActivity } from "./activityLog.ts";

type Tx = Prisma.TransactionClient;

export interface RemoveCatFromGroupResult {
  /** The group's kennel at the time of removal. */
  groupKennelId: number | null;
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
async function retireGroup(tx: Tx, groupId: number, actorId: string): Promise<void> {
  const openMoves = await tx.kennelMoveRequest.findMany({
    where: { groupId, state: TaskState.Open },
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
    tx.catEntry.count({ where: { groupId } }),
    tx.checklistAction.count({ where: { groupId } }),
    tx.kennelMoveRequest.count({ where: { groupId } }),
  ]);
  if (entries + checklistSteps + moves > 0) {
    await tx.group.update({ where: { id: groupId }, data: { kennelId: null, bonded: false } });
  } else {
    await tx.group.delete({ where: { id: groupId } });
  }
}

/**
 * Takes a cat out of its group (the cat ends up with no group and no kennel).
 * A group left with one cat dissolves — that cat takes the group's kennel — and
 * a group left with none is retired (see retireGroup). Shared by the Admin "Remove from Group"
 * action, Confirm Pickup and Return to RCC.
 */
export async function removeCatFromGroup(
  tx: Tx,
  args: { catId: number; groupId: number; actorId: string; reason?: string },
): Promise<RemoveCatFromGroupResult> {
  const group = await tx.group.findUniqueOrThrow({ where: { id: args.groupId } });

  await tx.cat.update({ where: { id: args.catId }, data: { groupId: null, kennelId: null } });
  await logActivity(tx, {
    entityType: ActivityEntityType.Cat,
    entityId: args.catId,
    action: ActivityAction.Update,
    actorId: args.actorId,
    description: args.reason
      ? `Removed from group ${args.groupId} (${args.reason})`
      : `Removed from group ${args.groupId}`,
  });

  const otherCats = await tx.cat.findMany({ where: { groupId: args.groupId } });

  if (otherCats.length === 1) {
    const lastCat = otherCats[0]!;
    await tx.cat.update({
      where: { id: lastCat.id },
      data: { groupId: null, kennelId: group.kennelId },
    });
    await logActivity(tx, {
      entityType: ActivityEntityType.Cat,
      entityId: lastCat.id,
      action: ActivityAction.Update,
      actorId: args.actorId,
      description: `Group ${args.groupId} dissolved`,
    });
    await retireGroup(tx, args.groupId, args.actorId);
  } else if (otherCats.length === 0) {
    await retireGroup(tx, args.groupId, args.actorId);
  }

  return { groupKennelId: group.kennelId, catsLeftInKennel: otherCats.length };
}

/**
 * Puts an ungrouped cat into an existing group (it gives up any kennel of its
 * own). Bonded is pairwise-only, so a bonded group gaining a third cat loses
 * the flag. Vacating the cat's previous kennel is the caller's job.
 */
export async function addCatToGroup(
  tx: Tx,
  args: { catId: number; groupId: number; actorId: string },
): Promise<void> {
  const group = await tx.group.findUniqueOrThrow({ where: { id: args.groupId } });
  await tx.cat.update({ where: { id: args.catId }, data: { groupId: group.id, kennelId: null } });
  await logActivity(tx, {
    entityType: ActivityEntityType.Cat,
    entityId: args.catId,
    action: ActivityAction.Update,
    actorId: args.actorId,
    description: `Joined group ${group.id}`,
  });
  if (group.bonded) {
    await tx.group.update({ where: { id: group.id }, data: { bonded: false } });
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

  const [group, occupants] = await Promise.all([
    tx.group.findFirst({ where: { kennelId: args.kennelId } }),
    tx.cat.findMany({
      where: { kennelId: args.kennelId, active: true, id: { not: args.catId } },
    }),
  ]);

  if (!group && occupants.length === 0) {
    await tx.cat.update({ where: { id: args.catId }, data: { kennelId: args.kennelId } });
    return;
  }
  if (!args.shareKennel) throw new KennelOccupiedError();

  if (group) {
    await addCatToGroup(tx, { catId: args.catId, groupId: group.id, actorId: args.actorId });
    return;
  }

  const catIds = [...occupants.map((c) => c.id), args.catId];
  const created = await tx.group.create({
    data: { kennelId: args.kennelId, bonded: args.bonded === true && catIds.length === 2 },
  });
  await tx.cat.updateMany({
    where: { id: { in: catIds } },
    data: { groupId: created.id, kennelId: null },
  });
  for (const catId of catIds) {
    await logActivity(tx, {
      entityType: ActivityEntityType.Cat,
      entityId: catId,
      action: ActivityAction.Update,
      actorId: args.actorId,
      description: `Joined group ${created.id} as kennel mates`,
    });
  }
}

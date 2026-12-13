import { ChecklistActionType } from "shared/constants/checklistActionType.ts";
import { NotificationType } from "shared/constants/notificationType.ts";
import { KennelState, KENNEL_STATE_LABELS } from "shared/constants/kennelState.ts";
import { ActivityAction, ActivityEntityType } from "shared/constants/activityLog.ts";
import type { Prisma } from "../generated/prisma/client.ts";
import { logActivity, logOccupantMoved } from "./activityLog.ts";
import { isKennelOccupied, markKennelOccupied, markKennelReady } from "./kennelResets.ts";
import { InvalidKennelMoveError, moveOccupantBack } from "./kennelMoveRequests.ts";

export class InvalidChecklistActionError extends Error {}

type Tx = Prisma.TransactionClient;

interface TaskInput {
  actionType: ChecklistActionType;
  description?: string;
  kennelId?: number;
  catId?: number;
  kennelMatesId?: number;
}

/** Creates a KennelPrepChecklist with its ordered tasks — no Notification of
 * its own; the caller (an ad-hoc Manual notification) owns that. */
export async function createChecklistTasks(
  tx: Tx,
  args: { actions: TaskInput[]; createdById: string; locationId: number },
) {
  const checklist = await tx.kennelPrepChecklist.create({
    data: { createdById: args.createdById, locationId: args.locationId },
  });

  await tx.checklistAction.createMany({
    data: args.actions.map((action, index) => ({
      checklistId: checklist.id,
      order: index,
      actionType: action.actionType,
      kennelId: action.kennelId ?? null,
      catId: action.catId ?? null,
      kennelMatesId: action.kennelMatesId ?? null,
      description: action.description ?? null,
    })),
  });

  return tx.kennelPrepChecklist.findUniqueOrThrow({
    where: { id: checklist.id },
    include: { actions: { orderBy: { order: "asc" } } },
  });
}

/** Completes the next-in-order ChecklistAction, from the Notifications page. */
export async function completeChecklistAction(
  tx: Tx,
  args: { checklistActionId: number; actorId: string },
) {
  const action = await tx.checklistAction.findUniqueOrThrow({
    where: { id: args.checklistActionId },
  });
  if (action.completed) {
    throw new InvalidChecklistActionError(`Checklist action ${action.id} is already completed`);
  }

  const earlierIncomplete = await tx.checklistAction.count({
    where: { checklistId: action.checklistId, order: { lt: action.order }, completed: false },
  });
  if (earlierIncomplete > 0) {
    throw new InvalidChecklistActionError(
      `Checklist action ${action.id} has an earlier step that isn't done yet`,
    );
  }

  let movedFromKennelId: number | null = null;
  if (action.actionType === ChecklistActionType.ResetKennel) {
    // A kennel is Ready only when it's empty, so the occupant must be moved out
    // first (an earlier move step, or an Admin reassignment).
    if (await isKennelOccupied(tx, action.kennelId!)) {
      throw new InvalidChecklistActionError(
        "This kennel is still occupied — move its occupant out before resetting it",
      );
    }
    await markKennelReady(tx, action.kennelId!, args.actorId);
    // The reset is done, so the kennel's "needs reset" notification is too.
    await tx.notification.updateMany({
      where: {
        type: NotificationType.KennelNeedsReset,
        kennelId: action.kennelId!,
        resolved: false,
      },
      data: { resolved: true, resolvedAt: new Date(), resolvedById: args.actorId },
    });
  } else if (action.actionType === ChecklistActionType.MoveCat) {
    // Re-check the occupant at completion time: the cat may have been picked up
    // or returned to RCC (or the group retired) since the checklist was posted.
    let fromKennelId: number | null;
    if (action.catId !== null) {
      const cat = await tx.cat.findUniqueOrThrow({ where: { id: action.catId } });
      if (!cat.active) {
        throw new InvalidChecklistActionError("This cat is no longer on the active roster");
      }
      fromKennelId = cat.kennelId;
    } else {
      const kennelMates = await tx.kennelMates.findUniqueOrThrow({
        where: { id: action.kennelMatesId! },
      });
      if (kennelMates.kennelId === null) {
        throw new InvalidChecklistActionError("These kennel mates no longer have a kennel");
      }
      fromKennelId = kennelMates.kennelId;
    }

    if (await isKennelOccupied(tx, action.kennelId!)) {
      throw new InvalidChecklistActionError("Destination kennel is already occupied");
    }

    if (action.catId !== null) {
      await tx.cat.update({ where: { id: action.catId! }, data: { kennelId: action.kennelId! } });
    } else {
      await tx.kennelMates.update({
        where: { id: action.kennelMatesId! },
        data: { kennelId: action.kennelId! },
      });
    }
    await markKennelOccupied(tx, action.kennelId!, args.actorId);
    await logOccupantMoved(tx, {
      catId: action.catId,
      kennelMatesId: action.kennelMatesId,
      fromKennelId,
      toKennelId: action.kennelId!,
      actorId: args.actorId,
    });
    movedFromKennelId = fromKennelId;
  }
  // FreeText: no side effect beyond marking it completed below.

  await tx.checklistAction.update({
    where: { id: action.id },
    data: {
      completed: true,
      completedById: args.actorId,
      completedAt: new Date(),
      // Where a move came from, so a mistaken tick can be undone.
      ...(movedFromKennelId !== null && { movedFromKennelId }),
    },
  });

  const remainingIncomplete = await tx.checklistAction.count({
    where: { checklistId: action.checklistId, completed: false },
  });
  if (remainingIncomplete === 0) {
    await tx.notification.updateMany({
      where: { checklistId: action.checklistId },
      data: { resolved: true, resolvedAt: new Date(), resolvedById: args.actorId },
    });
  }
}

/**
 * Undoes the checklist's most recently completed step, for a mistaken checkoff.
 * A move step puts the cat or group back where it came from (see
 * moveOccupantBack), while nothing has changed since. Reopens the checklist's
 * notification if completing the step had closed it.
 */
export async function uncompleteChecklistAction(
  tx: Tx,
  args: { checklistActionId: number; actorId: string },
) {
  const action = await tx.checklistAction.findUniqueOrThrow({
    where: { id: args.checklistActionId },
  });
  if (!action.completed) {
    throw new InvalidChecklistActionError(`Checklist action ${action.id} is not completed`);
  }
  const laterCompleted = await tx.checklistAction.count({
    where: { checklistId: action.checklistId, order: { gt: action.order }, completed: true },
  });
  if (laterCompleted > 0) {
    throw new InvalidChecklistActionError("Only the most recently completed step can be undone");
  }

  if (action.actionType === ChecklistActionType.MoveCat) {
    if (action.movedFromKennelId === null) {
      throw new InvalidChecklistActionError(
        "This move was done before moves could be undone — post a new move request to put it back",
      );
    }
    try {
      await moveOccupantBack(tx, {
        catId: action.catId,
        kennelMatesId: action.kennelMatesId,
        fromKennelId: action.movedFromKennelId,
        toKennelId: action.kennelId!,
        actorId: args.actorId,
      });
    } catch (err) {
      if (err instanceof InvalidKennelMoveError) {
        throw new InvalidChecklistActionError(err.message);
      }
      throw err;
    }
  }

  if (action.actionType === ChecklistActionType.ResetKennel) {
    const kennel = await tx.kennel.findUniqueOrThrow({ where: { id: action.kennelId! } });
    if (kennel.state !== KennelState.Ready) {
      throw new InvalidChecklistActionError(
        `Cannot undo — kennel ${kennel.number} is no longer empty`,
      );
    }
    // No separate KennelNeedsReset card: the reopened step is the kennel's
    // completable reset.
    await tx.kennel.update({
      where: { id: kennel.id },
      data: { state: KennelState.NeedsReset },
    });
    await logActivity(tx, {
      entityType: ActivityEntityType.Kennel,
      entityId: kennel.id,
      action: ActivityAction.Update,
      actorId: args.actorId,
      description: `State changed from ${KENNEL_STATE_LABELS.Ready} to ${KENNEL_STATE_LABELS.NeedsReset} (checklist step undone)`,
    });
  }

  await tx.checklistAction.update({
    where: { id: action.id },
    data: { completed: false, completedById: null, completedAt: null, movedFromKennelId: null },
  });
  await tx.notification.updateMany({
    where: { checklistId: action.checklistId, resolved: true, dismissed: false },
    data: { resolved: false, resolvedAt: null, resolvedById: null },
  });
}

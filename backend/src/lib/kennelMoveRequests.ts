import { TaskState } from "shared/constants/taskState.ts";
import { NotificationType } from "shared/constants/notificationType.ts";
import type { Prisma } from "../generated/prisma/client.ts";
import {
  isKennelOccupied,
  markKennelNeedsReset,
  markKennelOccupied,
  markKennelReady,
} from "./kennelResets.ts";
import { logOccupantMoved } from "./activityLog.ts";

export class InvalidKennelMoveError extends Error {}

type Tx = Prisma.TransactionClient;

/** Creates a KennelMoveRequest and its triggering Notification together, in the kennels' location. */
export async function createKennelMoveRequest(
  tx: Tx,
  args: {
    catId?: number;
    kennelMatesId?: number;
    fromKennelId: number;
    toKennelId: number;
    reason?: string;
    requestedById: string;
  },
) {
  const [from, to] = await Promise.all([
    tx.kennel.findUniqueOrThrow({ where: { id: args.fromKennelId }, select: { locationId: true } }),
    tx.kennel.findUniqueOrThrow({ where: { id: args.toKennelId }, select: { locationId: true } }),
  ]);
  if (from.locationId !== to.locationId) {
    throw new InvalidKennelMoveError("Both kennels must be in the same location");
  }
  const locationId = from.locationId;

  const notification = await tx.notification.create({
    data: {
      locationId,
      type: NotificationType.KennelMoveRequested,
      catId: args.catId ?? null,
      createdById: args.requestedById,
    },
  });

  return tx.kennelMoveRequest.create({
    data: {
      locationId,
      catId: args.catId ?? null,
      kennelMatesId: args.kennelMatesId ?? null,
      fromKennelId: args.fromKennelId,
      toKennelId: args.toKennelId,
      reason: args.reason ?? null,
      requestedById: args.requestedById,
      notificationId: notification.id,
      state: TaskState.Open,
    },
  });
}

/** Performs the requested move, from the Notifications page, and resolves its Notification. */
export async function completeKennelMoveRequest(
  tx: Tx,
  args: { kennelMoveRequestId: number; actorId: string },
) {
  const request = await tx.kennelMoveRequest.findUniqueOrThrow({
    where: { id: args.kennelMoveRequestId },
  });
  if (request.state !== TaskState.Open) {
    throw new InvalidKennelMoveError(`Kennel move request ${request.id} is not open`);
  }

  const currentKennelId =
    request.catId !== null
      ? (await tx.cat.findUniqueOrThrow({ where: { id: request.catId } })).kennelId
      : (await tx.kennelMates.findUniqueOrThrow({ where: { id: request.kennelMatesId! } }))
          .kennelId;
  if (currentKennelId !== request.fromKennelId) {
    throw new InvalidKennelMoveError(
      `Kennel move request ${request.id}'s occupant is no longer in the source kennel`,
    );
  }

  if (await isKennelOccupied(tx, request.toKennelId)) {
    throw new InvalidKennelMoveError("Destination kennel is already occupied");
  }

  if (request.catId !== null) {
    await tx.cat.update({ where: { id: request.catId }, data: { kennelId: request.toKennelId } });
  } else {
    await tx.kennelMates.update({
      where: { id: request.kennelMatesId! },
      data: { kennelId: request.toKennelId },
    });
  }

  // A kennel mates move has no one cat to credit; the reset stays the kennel's.
  await markKennelNeedsReset(tx, request.fromKennelId, args.actorId, request.catId);
  await markKennelOccupied(tx, request.toKennelId, args.actorId);
  await logOccupantMoved(tx, {
    catId: request.catId,
    kennelMatesId: request.kennelMatesId,
    fromKennelId: request.fromKennelId,
    toKennelId: request.toKennelId,
    actorId: args.actorId,
  });

  await tx.kennelMoveRequest.update({
    where: { id: request.id },
    data: {
      state: TaskState.Done,
      completedById: args.actorId,
      completedAt: new Date(),
    },
  });

  if (request.notificationId !== null) {
    await tx.notification.update({
      where: { id: request.notificationId },
      data: { resolved: true, resolvedAt: new Date(), resolvedById: args.actorId },
    });
  }
}

/** Cancels an open KennelMoveRequest and resolves its Notification. */
export async function cancelKennelMoveRequest(
  tx: Tx,
  args: { kennelMoveRequestId: number; actorId: string },
) {
  const request = await tx.kennelMoveRequest.findUniqueOrThrow({
    where: { id: args.kennelMoveRequestId },
  });
  if (request.state !== TaskState.Open) {
    throw new InvalidKennelMoveError(`Kennel move request ${request.id} is not open`);
  }

  await tx.kennelMoveRequest.update({
    where: { id: request.id },
    data: { state: TaskState.Cancelled },
  });

  if (request.notificationId !== null) {
    await tx.notification.update({
      where: { id: request.notificationId },
      data: { resolved: true, resolvedAt: new Date(), resolvedById: args.actorId },
    });
  }
}

/**
 * Puts a cat or group that was moved back where it came from, for undoing a
 * mistaken move tick (a move request or a checklist Move step). Only while
 * nothing has happened since: the occupant is still in the kennel it was
 * moved to, and the kennel it left is still empty and not archived. The
 * kennel it moved into is empty again: Ready, or NeedsReset if it still has
 * an open reset card. Throws InvalidKennelMoveError otherwise.
 */
export async function moveOccupantBack(
  tx: Tx,
  args: {
    catId: number | null;
    kennelMatesId: number | null;
    /** Where the occupant was before the move, and goes back to. */
    fromKennelId: number;
    /** Where the move put it. */
    toKennelId: number;
    actorId: string;
  },
): Promise<void> {
  const currentKennelId =
    args.catId !== null
      ? await tx.cat
          .findUniqueOrThrow({ where: { id: args.catId } })
          .then((cat) => (cat.active ? cat.kennelId : null))
      : ((await tx.kennelMates.findUnique({ where: { id: args.kennelMatesId! } }))?.kennelId ??
        null);
  if (currentKennelId !== args.toKennelId) {
    throw new InvalidKennelMoveError("Can't undo — it has moved again or left since");
  }

  const from = await tx.kennel.findUniqueOrThrow({ where: { id: args.fromKennelId } });
  if (from.deletedAt !== null) {
    throw new InvalidKennelMoveError(`Can't undo — kennel ${from.number} has been archived`);
  }
  if (await isKennelOccupied(tx, args.fromKennelId)) {
    throw new InvalidKennelMoveError(`Can't undo — kennel ${from.number} has been filled since`);
  }

  if (args.catId !== null) {
    await tx.cat.update({ where: { id: args.catId }, data: { kennelId: args.fromKennelId } });
  } else {
    await tx.kennelMates.update({
      where: { id: args.kennelMatesId! },
      data: { kennelId: args.fromKennelId },
    });
  }
  await markKennelOccupied(tx, args.fromKennelId, args.actorId);

  const openReset = await tx.notification.findFirst({
    where: { type: NotificationType.KennelNeedsReset, kennelId: args.toKennelId, resolved: false },
  });
  if (openReset) {
    await markKennelNeedsReset(tx, args.toKennelId, args.actorId);
  } else {
    await markKennelReady(tx, args.toKennelId, args.actorId);
  }

  await logOccupantMoved(tx, {
    catId: args.catId,
    kennelMatesId: args.kennelMatesId,
    fromKennelId: args.toKennelId,
    toKennelId: args.fromKennelId,
    actorId: args.actorId,
  });
}

/**
 * Undoes a completed move request (any Volunteer or Admin, like unticking a
 * sign or a reset): the occupant goes back, the request is open again and its
 * card reopens. The reset card the move posted for the kennel it left is
 * removed, since that kennel is occupied again.
 */
export async function uncompleteKennelMoveRequest(
  tx: Tx,
  args: { kennelMoveRequestId: number; actorId: string },
) {
  const request = await tx.kennelMoveRequest.findUniqueOrThrow({
    where: { id: args.kennelMoveRequestId },
  });
  if (request.state !== TaskState.Done) {
    throw new InvalidKennelMoveError(`Kennel move request ${request.id} is not done`);
  }

  await moveOccupantBack(tx, {
    catId: request.catId,
    kennelMatesId: request.kennelMatesId,
    fromKennelId: request.fromKennelId,
    toKennelId: request.toKennelId,
    actorId: args.actorId,
  });

  // Completing the move posted a reset card for the kennel it left (newer
  // than this request's own card); it's occupied again, so that card goes.
  await tx.notification.deleteMany({
    where: {
      type: NotificationType.KennelNeedsReset,
      kennelId: request.fromKennelId,
      resolved: false,
      ...(request.notificationId !== null ? { id: { gt: request.notificationId } } : {}),
    },
  });

  await tx.kennelMoveRequest.update({
    where: { id: request.id },
    data: { state: TaskState.Open, completedById: null, completedAt: null },
  });
  if (request.notificationId !== null) {
    await tx.notification.update({
      where: { id: request.notificationId },
      data: { resolved: false, resolvedAt: null, resolvedById: null },
    });
  }
}

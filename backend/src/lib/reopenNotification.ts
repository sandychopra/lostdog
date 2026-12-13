import { CatStatus } from "shared/constants/catStatus.ts";
import { NotificationType } from "shared/constants/notificationType.ts";
import { SignAction } from "shared/constants/signAction.ts";
import { TaskState } from "shared/constants/taskState.ts";
import type { Prisma } from "../generated/prisma/client.ts";

type Tx = Prisma.TransactionClient;

export class ReopenConflictError extends Error {}

// The status a cat must still have for a cancelled post-sign task to make
// sense again. Remove-sign tasks only need to still be the cat's latest task:
// the sign they take down is still up.
const STATUS_FOR_POST: Partial<Record<SignAction, CatStatus>> = {
  [SignAction.PostPending]: CatStatus.PendingAdoption,
  [SignAction.PostAdopted]: CatStatus.Adopted,
};

/**
 * Admin-only undo of Cancel task. Cancel task cancels the card's open sign task
 * and kennel move, so reopening puts back whichever of those still makes
 * sense: a sign task that is still the cat's latest (and, for posting a sign,
 * the cat still has that status), and a move whose occupant is still in the
 * source kennel with no other move open for it. If the card had steps and
 * none of them can come back, it isn't reopened: an open card with nothing
 * to do would just sit there.
 */
export async function reopenNotification(tx: Tx, args: { notificationId: number }) {
  const notification = await tx.notification.findUniqueOrThrow({
    where: { id: args.notificationId },
  });
  if (!notification.dismissed) {
    throw new ReopenConflictError("Only closed tasks can be reopened");
  }

  const cancelledSigns = await tx.signTask.findMany({
    where: { notificationId: notification.id, state: TaskState.Cancelled },
    orderBy: { id: "desc" },
  });
  const cancelledMoves = await tx.kennelMoveRequest.findMany({
    where: { notificationId: notification.id, state: TaskState.Cancelled },
    orderBy: { id: "desc" },
  });

  let restored = 0;

  // A card has at most one sign task in play: only the newest can come back.
  const sign = cancelledSigns[0];
  if (sign) {
    const newer = await tx.signTask.findFirst({
      where: { catId: sign.catId, id: { gt: sign.id } },
    });
    const cat = await tx.cat.findUniqueOrThrow({ where: { id: sign.catId } });
    // A cat brought back since starts with no sign up (see currentlyPostedSign).
    const readmittedSince = await tx.notification.findFirst({
      where: { catId: sign.catId, type: NotificationType.Readmitted, id: { gt: notification.id } },
    });
    const neededStatus = STATUS_FOR_POST[sign.action as SignAction];
    const statusStillFits = !neededStatus || (cat.active && cat.status === neededStatus);
    if (!newer && !readmittedSince && statusStillFits) {
      await tx.signTask.update({ where: { id: sign.id }, data: { state: TaskState.Open } });
      restored++;
    }
  }

  const move = cancelledMoves[0];
  if (move) {
    const occupantKennelId =
      move.catId !== null
        ? (await tx.cat.findUniqueOrThrow({ where: { id: move.catId } })).kennelId
        : (await tx.kennelMates.findUnique({ where: { id: move.kennelMatesId! } }))?.kennelId;
    const otherOpen = await tx.kennelMoveRequest.findFirst({
      where: {
        state: TaskState.Open,
        ...(move.catId !== null ? { catId: move.catId } : { kennelMatesId: move.kennelMatesId }),
      },
    });
    const toKennel = await tx.kennel.findUniqueOrThrow({ where: { id: move.toKennelId } });
    if (occupantKennelId === move.fromKennelId && !otherOpen && toKennel.deletedAt === null) {
      await tx.kennelMoveRequest.update({
        where: { id: move.id },
        data: { state: TaskState.Open },
      });
      restored++;
    }
  }

  if ((sign || move) && restored === 0) {
    throw new ReopenConflictError(
      sign
        ? "Can't reopen — the cat's status or sign has changed since, so its sign step no longer applies"
        : "Can't reopen — the cat has moved or has another move open, so this move no longer applies",
    );
  }

  return tx.notification.update({
    where: { id: notification.id },
    data: {
      resolved: false,
      resolvedAt: null,
      resolvedById: null,
      dismissed: false,
      dismissReason: null,
      dismissNote: null,
    },
  });
}

import { CAT_STATUS_LABELS, CatStatus } from "shared/constants/catStatus.ts";
import { partnerRescueLabel } from "shared/constants/partnerRescue.ts";
import { SignAction } from "shared/constants/signAction.ts";
import { NotificationType } from "shared/constants/notificationType.ts";
import { TaskState } from "shared/constants/taskState.ts";
import { VALID_STATUS_TRANSITIONS } from "shared/constants/catStatusTransitions.ts";
import type { CreateCatInput } from "shared/schemas/cats.ts";
import type { Prisma } from "../generated/prisma/client.ts";
import { ActivityAction, ActivityEntityType } from "shared/constants/activityLog.ts";
import { logActivity } from "./activityLog.ts";
import { KennelState } from "shared/constants/kennelState.ts";
import { isKennelOccupied, markKennelNeedsReset, markKennelOccupied } from "./kennelResets.ts";
import { syncDewormerNotification, syncProbioticNotification } from "./medicalAlerts.ts";
import { placeCatInKennel, removeCatFromKennelMates } from "./kennelMates.ts";
import type { DewormerStatus } from "shared/constants/dewormerStatus.ts";

export class InvalidCatStatusTransitionError extends Error {}
export class InvalidPickupError extends Error {}
export class SignTaskConflictError extends Error {}
export class InvalidReadmitError extends Error {}
export class PickupUndoConflictError extends Error {}
export class InvalidTransferError extends Error {}

/** Cards after which a cat starts with no sign up: it came back, or came from another location. */
/** The partner rescue's name for a location's organization ("RCC"), for activity text. */
async function partnerOf(tx: Tx, locationId: number): Promise<string> {
  const location = await tx.location.findUnique({
    where: { id: locationId },
    select: { organizationId: true },
  });
  const organization = location
    ? await tx.organization.findUnique({ where: { id: location.organizationId } })
    : null;
  return partnerRescueLabel(organization?.partnerRescueName);
}

export const FRESH_START_TYPES: NotificationType[] = [
  NotificationType.Readmitted,
  NotificationType.TransferredIn,
];

type Tx = Prisma.TransactionClient;

function logCatActivity(tx: Tx, catId: number, actorId: string, description: string) {
  return logActivity(tx, {
    entityType: ActivityEntityType.Cat,
    entityId: catId,
    action: ActivityAction.Update,
    actorId,
    description,
  });
}

// The Notification types that a Cat's status directly drives — a new status
// change (or Returned to RCC) always supersedes whichever of these is still open.
const DRIVING_NOTIFICATION_TYPES = [
  NotificationType.PendingAdoption,
  NotificationType.Adopted,
  NotificationType.BackAvailable,
];

// A grouped cat has no kennelId of its own — it lives in its group's kennel.
async function effectiveKennelId(
  tx: Tx,
  cat: { kennelId: number | null; kennelMatesId: number | null },
): Promise<number | null> {
  if (cat.kennelId !== null || cat.kennelMatesId === null) return cat.kennelId;
  const kennelMates = await tx.kennelMates.findUniqueOrThrow({ where: { id: cat.kennelMatesId } });
  return kennelMates.kennelId;
}

/**
 * A cat leaving the shelter (picked up or returned to RCC) closes out
 * everything still open about it: every unresolved cat notification and any
 * open kennel move request for the cat. Sign tasks are handled separately by
 * cancelOpenSignTasks.
 */
async function closeOpenCatNotifications(
  tx: Tx,
  catId: number,
  actorId: string,
  at: Date = new Date(),
): Promise<void> {
  await tx.kennelMoveRequest.updateMany({
    where: { catId, state: TaskState.Open },
    data: { state: TaskState.Cancelled },
  });
  await tx.notification.updateMany({
    where: { catId, resolved: false },
    data: { resolved: true, resolvedAt: at, resolvedById: actorId },
  });
}

async function cancelOpenSignTasks(tx: Tx, catId: number): Promise<void> {
  await tx.signTask.updateMany({
    where: { catId, state: TaskState.Open },
    data: { state: TaskState.Cancelled },
  });
}

// Which adoption sign is physically on the kennel right now, if any: the most
// recent SignTask for this cat that reached Done. A Done Post* means that sign
// is up (posting Adopted replaces Pending, so only the latest one counts); a
// Done Remove* means it came down. Open/Cancelled tasks never happened
// physically, so they're skipped — e.g. Pending posted, then an Adopted task
// that was never checked off, leaves the Pending sign up. SignTask has no
// createdAt column, so `id desc` is the recency proxy (autoincrement ids are
// monotonic with insertion). A cat brought back after leaving starts with no
// sign up: tasks from its earlier stay — attached to notifications older than
// its latest Readmitted one — are ignored (e.g. a picked-up cat's Adopted sign
// came down with the kennel reset, not with a remove-sign task). Likewise a
// cat transferred in starts fresh: its old location's signs are tracked there.
async function currentlyPostedSign(
  tx: Tx,
  catId: number,
): Promise<(typeof SignAction)["PostPending" | "PostAdopted"] | null> {
  const readmitted = await tx.notification.findFirst({
    where: { catId, type: { in: FRESH_START_TYPES } },
    orderBy: { id: "desc" },
    select: { id: true },
  });
  const last = await tx.signTask.findFirst({
    where: {
      catId,
      state: TaskState.Done,
      ...(readmitted ? { notificationId: { gt: readmitted.id } } : {}),
    },
    orderBy: { id: "desc" },
  });
  if (last?.action === SignAction.PostPending || last?.action === SignAction.PostAdopted) {
    return last.action;
  }
  return null;
}

async function resolveDrivingNotification(tx: Tx, catId: number, actorId: string): Promise<void> {
  await tx.notification.updateMany({
    where: { catId, type: { in: DRIVING_NOTIFICATION_TYPES }, resolved: false },
    data: { resolved: true, resolvedAt: new Date(), resolvedById: actorId },
  });
}

function removeActionFor(
  priorAction: (typeof SignAction)["PostPending" | "PostAdopted"],
): SignAction {
  return priorAction === SignAction.PostPending
    ? SignAction.RemovePending
    : SignAction.RemoveAdopted;
}

// A notification with nothing left to do (no task, or its last task just got
// done) is closed straight away rather than sitting in the Open list.
function resolveNotification(tx: Tx, notificationId: number, actorId: string | null) {
  return tx.notification.update({
    where: { id: notificationId },
    data: { resolved: true, resolvedAt: new Date(), resolvedById: actorId },
  });
}

// Creates a remove-sign SignTask attached to `notificationId` for whichever sign
// is actually up (see currentlyPostedSign), if any — shared by the Available
// fallthrough and Returned to RCC, which use identical logic. Returns whether
// a task was created.
async function maybeCreateRemoveSignTask(
  tx: Tx,
  args: { catId: number; kennelId: number | null; notificationId: number; locationId: number },
): Promise<boolean> {
  if (args.kennelId === null) return false;
  const posted = await currentlyPostedSign(tx, args.catId);
  if (!posted) return false;

  await tx.signTask.create({
    data: {
      locationId: args.locationId,
      catId: args.catId,
      kennelId: args.kennelId,
      action: removeActionFor(posted),
      notificationId: args.notificationId,
      state: TaskState.Open,
    },
  });
  return true;
}

/**
 * Admin-driven Cat status changes: available <-> pending adoption (skippable) <->
 * adopted, plus the pending-adoption/adopted -> available fallthroughs. Does NOT
 * handle the move to picked up — see confirmPickup (the status route sends
 * PickedUp there).
 */
export async function changeCatStatus(
  tx: Tx,
  args: { catId: number; targetStatus: CatStatus; pickupAt?: Date | null; actorId: string },
) {
  const cat = await tx.cat.findUniqueOrThrow({ where: { id: args.catId } });

  // Same-status call while adopted: just reschedule pickupAt, no side
  // effects — this is the one legal "no-op" transition. Only an Adopted cat
  // has a pickup time.
  if (args.targetStatus === cat.status && cat.status === CatStatus.Adopted) {
    await logCatActivity(tx, args.catId, args.actorId, "Pickup time rescheduled");
    return tx.cat.update({
      where: { id: args.catId },
      // undefined = not provided (keep it); an explicit null clears it.
      data: { pickupAt: args.pickupAt === undefined ? cat.pickupAt : args.pickupAt },
    });
  }

  const validTargets: readonly CatStatus[] = VALID_STATUS_TRANSITIONS[cat.status];
  if (args.targetStatus === CatStatus.PickedUp || !validTargets.includes(args.targetStatus)) {
    throw new InvalidCatStatusTransitionError(
      `Cannot change status from ${cat.status} to ${args.targetStatus}`,
    );
  }

  await cancelOpenSignTasks(tx, args.catId);
  const kennelId = await effectiveKennelId(tx, cat);

  // Every transition here supersedes whatever status notification was still
  // open for this cat — including PendingAdoption -> Adopted, whose pending
  // sign task (if still open) was just cancelled, leaving that card nothing to do.
  await resolveDrivingNotification(tx, args.catId, args.actorId);

  if (args.targetStatus === CatStatus.PendingAdoption || args.targetStatus === CatStatus.Adopted) {
    const notificationType =
      args.targetStatus === CatStatus.PendingAdoption
        ? NotificationType.PendingAdoption
        : NotificationType.Adopted;
    const signAction =
      args.targetStatus === CatStatus.PendingAdoption
        ? SignAction.PostPending
        : SignAction.PostAdopted;

    const notification = await tx.notification.create({
      data: {
        locationId: cat.locationId,
        type: notificationType,
        catId: args.catId,
        createdById: args.actorId,
      },
    });
    if (kennelId !== null) {
      await tx.signTask.create({
        data: {
          locationId: cat.locationId,
          catId: args.catId,
          kennelId,
          action: signAction,
          notificationId: notification.id,
          state: TaskState.Open,
        },
      });
    } else if (args.targetStatus === CatStatus.PendingAdoption) {
      // No kennel, no sign to post: nothing to do. (Adopted keeps pickup as its
      // remaining task, so it stays open.)
      await resolveNotification(tx, notification.id, args.actorId);
    }

    await logCatActivity(
      tx,
      args.catId,
      args.actorId,
      `Status changed from ${CAT_STATUS_LABELS[cat.status as CatStatus]} to ${CAT_STATUS_LABELS[args.targetStatus]}`,
    );
    return tx.cat.update({
      where: { id: args.catId },
      data: {
        status: args.targetStatus,
        pickupAt: args.targetStatus === CatStatus.Adopted ? (args.pickupAt ?? null) : null,
      },
    });
  }

  // targetStatus === Available: fallthrough from PendingAdoption or (per amendment) Adopted.
  const notification = await tx.notification.create({
    data: {
      locationId: cat.locationId,
      type: NotificationType.BackAvailable,
      catId: args.catId,
      createdById: args.actorId,
    },
  });
  const hasSignTask = await maybeCreateRemoveSignTask(tx, {
    catId: args.catId,
    kennelId,
    notificationId: notification.id,
    locationId: cat.locationId,
  });
  if (!hasSignTask) await resolveNotification(tx, notification.id, args.actorId);

  await logCatActivity(
    tx,
    args.catId,
    args.actorId,
    `Status changed from ${CAT_STATUS_LABELS[cat.status as CatStatus]} to ${CAT_STATUS_LABELS[CatStatus.Available]}`,
  );
  return tx.cat.update({
    where: { id: args.catId },
    data: { status: CatStatus.Available, pickupAt: null },
  });
}

const PICKUP_FROM_STATUSES: readonly CatStatus[] = [
  CatStatus.Available,
  CatStatus.PendingAdoption,
  CatStatus.Adopted,
];

/**
 * Marks a cat Picked Up — open to Volunteers as well as Admins. The cat leaves
 * the shelter: it becomes inactive (off the Cats page), leaves its kennel and
 * group, everything still open about it is closed, and a single PickedUp
 * notification replaces it.
 *
 * The Adopted card's Confirm pickup keeps requireScheduledPickup (adopted, with
 * a pickup date set). The Cats page's Change Status passes false: a cat that's
 * Available, Pending or Adopted can go home at once, scheduled or not. The
 * status it left is kept in pickedUpFromStatus for undoPickup.
 */
export async function confirmPickup(
  tx: Tx,
  args: { catId: number; actorId: string; requireScheduledPickup?: boolean },
) {
  const cat = await tx.cat.findUniqueOrThrow({ where: { id: args.catId } });
  if (args.requireScheduledPickup !== false) {
    if (cat.status !== CatStatus.Adopted || cat.pickupAt === null) {
      throw new InvalidPickupError(`Cat ${args.catId} is not adopted with a scheduled pickup`);
    }
  } else if (!cat.active || !PICKUP_FROM_STATUSES.includes(cat.status)) {
    throw new InvalidPickupError(`${cat.name} can't be marked picked up from ${cat.status}`);
  }

  const kennelId = await effectiveKennelId(tx, cat);
  // Checked before cancelOpenSignTasks, which doesn't touch Done tasks anyway.
  const postedSign = await currentlyPostedSign(tx, args.catId);
  // One timestamp for pickedUpAt and every card the pickup closes, so
  // undoPickup can find exactly those cards again.
  const at = new Date();

  await cancelOpenSignTasks(tx, args.catId);

  // Closes the Adopted notification (pickup was its last task) along with
  // every other open item about this cat (dewormer, probiotic, move requests).
  await closeOpenCatNotifications(tx, args.catId, args.actorId, at);

  // kennelId records the kennel the cat left, which undoPickup puts it back in.
  const pickedUp = await tx.notification.create({
    data: {
      locationId: cat.locationId,
      type: NotificationType.PickedUp,
      catId: args.catId,
      kennelId,
      createdById: args.actorId,
    },
  });

  await logCatActivity(
    tx,
    args.catId,
    args.actorId,
    `Status changed from ${CAT_STATUS_LABELS[cat.status as CatStatus]} to ${CAT_STATUS_LABELS[CatStatus.PickedUp]} (pickup confirmed)`,
  );

  // Leaving the kennel: a solo cat empties it, so it needs a reset (which also
  // covers taking the sign down). A cat leaving a group leaves its kennel-mates
  // behind — no reset, but whichever sign is still up (Adopted, or Pending if
  // the Adopted one never went up) has to come down, tracked as its own task
  // on the PickedUp card.
  let kennelNowEmpty = true;
  if (cat.kennelMatesId !== null) {
    const result = await removeCatFromKennelMates(tx, {
      catId: args.catId,
      kennelMatesId: cat.kennelMatesId,
      actorId: args.actorId,
      reason: "picked up",
    });
    kennelNowEmpty = result.catsLeftInKennel === 0;
  }

  let hasSignTask = false;
  if (kennelId !== null) {
    if (kennelNowEmpty) {
      await markKennelNeedsReset(tx, kennelId, args.actorId, args.catId);
    } else if (postedSign) {
      await tx.signTask.create({
        data: {
          locationId: cat.locationId,
          catId: args.catId,
          kennelId,
          action: removeActionFor(postedSign),
          notificationId: pickedUp.id,
          state: TaskState.Open,
        },
      });
      hasSignTask = true;
    }
  }
  // No sign to take down: the PickedUp card is informational only.
  if (!hasSignTask) await resolveNotification(tx, pickedUp.id, args.actorId);

  return tx.cat.update({
    where: { id: args.catId },
    data: {
      status: CatStatus.PickedUp,
      pickedUpFromStatus: cat.status,
      pickedUpById: args.actorId,
      pickedUpAt: at,
      active: false,
      kennelId: null,
      kennelMatesId: null,
    },
  });
}

// Cards closed by a pickup carry its pickedUpAt as resolvedAt. Pickups made
// before that was a single shared timestamp resolved them a few ms earlier.
const PICKUP_CLOSE_WINDOW_MS = 5000;

/**
 * Reverses a mistaken Confirm Pickup, for an Admin or whoever confirmed it
 * (checked by the route). Only while nothing has happened since: the kennel
 * the cat left hasn't been reset or reused, and no sign has come down. The
 * cat goes back to Adopted in that kennel (rejoining any kennel mates still
 * there), the cards the pickup closed reopen, and the Picked Up card and the
 * kennel reset it caused are removed. The cat gets back the status it was
 * picked up from (Adopted for pickups made before that was recorded).
 */
export async function undoPickup(tx: Tx, args: { catId: number; actorId: string }) {
  const cat = await tx.cat.findUniqueOrThrow({ where: { id: args.catId } });
  if (cat.status !== CatStatus.PickedUp || cat.active || cat.pickedUpAt === null) {
    throw new PickupUndoConflictError(`${cat.name} isn't picked up`);
  }

  const pickedUp = await tx.notification.findFirst({
    where: { catId: args.catId, type: NotificationType.PickedUp },
    orderBy: { id: "desc" },
  });
  if (!pickedUp || pickedUp.kennelId === null) {
    throw new PickupUndoConflictError(
      `Can't undo this pickup — use Bring back to PetSmart from ${cat.name}'s page instead`,
    );
  }
  const kennelId = pickedUp.kennelId;
  const kennel = await tx.kennel.findUniqueOrThrow({ where: { id: kennelId } });
  if (kennel.deletedAt !== null) {
    throw new PickupUndoConflictError(`Can't undo — kennel ${kennel.number} has been archived`);
  }

  const doneSignTask = await tx.signTask.findFirst({
    where: { notificationId: pickedUp.id, state: TaskState.Done },
  });
  if (doneSignTask) {
    throw new PickupUndoConflictError(
      `Can't undo — the sign on kennel ${kennel.number} was already taken down. Untick that step first`,
    );
  }

  const resetSincePickup = await tx.notification.findFirst({
    where: {
      type: NotificationType.KennelNeedsReset,
      kennelId,
      id: { gt: pickedUp.id },
      resolved: true,
    },
  });
  const occupied = await isKennelOccupied(tx, kennelId);
  if (resetSincePickup || (!occupied && kennel.state !== KennelState.NeedsReset)) {
    throw new PickupUndoConflictError(
      `Can't undo — kennel ${kennel.number} has been reset since. Undo the reset first`,
    );
  }

  // The Picked Up card goes, along with any open remove-sign task on it.
  await tx.signTask.deleteMany({ where: { notificationId: pickedUp.id } });
  await tx.notification.delete({ where: { id: pickedUp.id } });

  // Reopen what the pickup closed (the Adopted card, dewormer/probiotic,
  // medical concerns), and the sign tasks it cancelled on them. Cancelled
  // kennel moves stay cancelled.
  const closedByPickup = await tx.notification.findMany({
    where: {
      catId: args.catId,
      resolved: true,
      resolvedById: cat.pickedUpById,
      resolvedAt: {
        gte: new Date(cat.pickedUpAt.getTime() - PICKUP_CLOSE_WINDOW_MS),
        lte: cat.pickedUpAt,
      },
    },
  });
  const reopenable = closedByPickup.filter(
    (n) => n.type !== NotificationType.PickedUp && n.type !== NotificationType.KennelMoveRequested,
  );
  for (const notification of reopenable) {
    await tx.notification.update({
      where: { id: notification.id },
      data: { resolved: false, resolvedAt: null, resolvedById: null },
    });
    await tx.signTask.updateMany({
      where: { notificationId: notification.id, state: TaskState.Cancelled },
      data: { state: TaskState.Open },
    });
  }

  const restoredStatus = cat.pickedUpFromStatus ?? CatStatus.Adopted;
  await tx.cat.update({
    where: { id: args.catId },
    data: {
      status: restoredStatus,
      active: true,
      pickedUpFromStatus: null,
      pickedUpById: null,
      pickedUpAt: null,
    },
  });

  if (occupied) {
    // Kennel mates are still there: rejoin them.
    await placeCatInKennel(tx, {
      catId: args.catId,
      kennelId,
      actorId: args.actorId,
      shareKennel: true,
    });
  } else {
    // Drop the reset card the pickup posted; the kennel is occupied again.
    await tx.notification.deleteMany({
      where: {
        type: NotificationType.KennelNeedsReset,
        kennelId,
        id: { gt: pickedUp.id },
        resolved: false,
      },
    });
    await tx.cat.update({ where: { id: args.catId }, data: { kennelId } });
    await markKennelOccupied(tx, kennelId, args.actorId);
  }

  await logCatActivity(
    tx,
    args.catId,
    args.actorId,
    `Pickup undone: status changed from ${CatStatus.PickedUp} to ${restoredStatus}, back in kennel ${kennel.number}`,
  );

  return tx.cat.findUniqueOrThrow({ where: { id: args.catId } });
}

/** Returns a Cat to its organization's partner rescue (e.g. the RCC): deactivates it and mirrors the same sign-task/notification rules as a status change. */
export async function returnCatToPartner(
  tx: Tx,
  args: { catId: number; reason?: string; actorId: string },
) {
  const cat = await tx.cat.findUniqueOrThrow({ where: { id: args.catId } });
  const partner = await partnerOf(tx, cat.locationId);
  const kennelId = await effectiveKennelId(tx, cat);

  await cancelOpenSignTasks(tx, args.catId);
  // Leaving the active roster closes everything still open about this cat
  // (status, dewormer/probiotic reminders, move requests) — without touching
  // the underlying dewormerStatus/needsProbiotic flags themselves.
  await closeOpenCatNotifications(tx, args.catId, args.actorId);

  const notification = await tx.notification.create({
    data: {
      locationId: cat.locationId,
      type: NotificationType.ReturnedToPartner,
      catId: args.catId,
      createdById: args.actorId,
    },
  });
  const hasSignTask = await maybeCreateRemoveSignTask(tx, {
    catId: args.catId,
    kennelId,
    notificationId: notification.id,
    locationId: cat.locationId,
  });
  if (!hasSignTask) await resolveNotification(tx, notification.id, args.actorId);

  // Same as Confirm Pickup: a cat leaving its kennel mates leaves them in the
  // kennel (a pair dissolves, the other cat keeping the kennel), so the kennel
  // only needs a reset once nobody is left in it.
  let kennelNowEmpty = true;
  if (cat.kennelMatesId !== null) {
    const result = await removeCatFromKennelMates(tx, {
      catId: args.catId,
      kennelMatesId: cat.kennelMatesId,
      actorId: args.actorId,
      reason: `returned to ${partner}`,
    });
    kennelNowEmpty = result.catsLeftInKennel === 0;
  }
  if (kennelId !== null && kennelNowEmpty) {
    await markKennelNeedsReset(tx, kennelId, args.actorId, args.catId);
  }

  await logCatActivity(
    tx,
    args.catId,
    args.actorId,
    args.reason ? `Returned to ${partner}: ${args.reason}` : `Returned to ${partner}`,
  );

  return tx.cat.update({
    where: { id: args.catId },
    data: {
      active: false,
      inactiveReason: args.reason ?? null,
      kennelId: null,
      kennelMatesId: null,
    },
  });
}

/**
 * Admin-only: brings a cat that left (returned to RCC or picked up) back onto
 * the roster as the same record — Available, in the chosen kennel, with its
 * dewormer/probiotic status set afresh — and posts an informational Readmitted
 * notification. Earlier pickup details are cleared from the Cat; the activity
 * log and the earlier notifications keep that history.
 */
export async function readmitCat(
  tx: Tx,
  args: {
    catId: number;
    kennelId: number;
    shareKennel?: boolean;
    bonded?: boolean;
    dewormerStatus: DewormerStatus;
    dewormerDueDate?: Date;
    needsProbiotic: boolean;
    actorId: string;
  },
) {
  const cat = await tx.cat.findUniqueOrThrow({ where: { id: args.catId } });
  if (cat.active) {
    throw new InvalidReadmitError(`Cat ${args.catId} is already at PetSmart`);
  }
  const leftAs =
    cat.status === CatStatus.PickedUp
      ? "Picked up"
      : `Returned to ${await partnerOf(tx, cat.locationId)}`;

  await tx.cat.update({
    where: { id: args.catId },
    data: {
      active: true,
      status: CatStatus.Available,
      inactiveReason: null,
      pickupAt: null,
      pickedUpFromStatus: null,
      pickedUpById: null,
      pickedUpAt: null,
      dewormerStatus: args.dewormerStatus,
      dewormerDueDate: args.dewormerDueDate ?? null,
      needsProbiotic: args.needsProbiotic,
    },
  });
  await logCatActivity(tx, args.catId, args.actorId, `Back at PetSmart (was: ${leftAs})`);

  await placeCatInKennel(tx, {
    catId: args.catId,
    kennelId: args.kennelId,
    actorId: args.actorId,
    shareKennel: args.shareKennel,
    bonded: args.bonded,
  });
  await markKennelOccupied(tx, args.kennelId, args.actorId);

  // Nothing to do on it, so it's created already closed (like New Arrival).
  await tx.notification.create({
    data: {
      locationId: cat.locationId,
      type: NotificationType.Readmitted,
      catId: args.catId,
      createdById: args.actorId,
      resolved: true,
      resolvedAt: new Date(),
      resolvedById: args.actorId,
    },
  });
  await syncDewormerNotification(tx, { catId: args.catId, actorId: args.actorId });
  await syncProbioticNotification(tx, { catId: args.catId, actorId: args.actorId });

  return tx.cat.findUniqueOrThrow({ where: { id: args.catId } });
}

/** Creates a new Cat (always `Available`) and its NewArrival Notification together,
 * plus a DewormerDue/ProbioticNeeded notification if it arrives already needing either. */
export async function createCatWithArrivalNotification(
  tx: Tx,
  data: Omit<CreateCatInput, "kennelId" | "shareKennel" | "bonded"> & { locationId: number },
  args?: { actorId?: string },
) {
  const cat = await tx.cat.create({ data });
  // Nothing to do on a New Arrival, so it's created already closed.
  await tx.notification.create({
    data: {
      locationId: cat.locationId,
      type: NotificationType.NewArrival,
      catId: cat.id,
      createdById: args?.actorId ?? null,
      resolved: true,
      resolvedAt: new Date(),
      resolvedById: args?.actorId ?? null,
    },
  });
  await syncDewormerNotification(tx, { catId: cat.id, actorId: args?.actorId });
  await syncProbioticNotification(tx, { catId: cat.id, actorId: args?.actorId });
  return cat;
}

function resolvesItsNotification(action: SignAction): boolean {
  return (
    action === SignAction.RemovePending ||
    action === SignAction.RemoveAdopted ||
    action === SignAction.PostPending
  );
}

/** Completes an open SignTask, from the Notifications page. */
export async function completeSignTask(tx: Tx, args: { signTaskId: number; actorId: string }) {
  const task = await tx.signTask.findUniqueOrThrow({ where: { id: args.signTaskId } });
  if (task.state !== TaskState.Open) {
    throw new Error(`Sign task ${args.signTaskId} is not open`);
  }

  const updated = await tx.signTask.update({
    where: { id: args.signTaskId },
    data: {
      state: TaskState.Done,
      completedById: args.actorId,
      completedAt: new Date(),
    },
  });

  // The task was the card's last thing to do: a remove-sign task closes its
  // BackAvailable/ReturnedToPartner/PickedUp card, and posting the pending sign
  // closes the PendingAdoption card. (PostAdopted doesn't — the Adopted card
  // still has the pickup to do.)
  if (resolvesItsNotification(updated.action)) {
    await tx.notification.update({
      where: { id: updated.notificationId },
      data: { resolved: true, resolvedAt: new Date(), resolvedById: args.actorId },
    });
  }

  return updated;
}

/** Reverts a completed SignTask back to Open, undoing whatever completeSignTask did.
 * Only legal if nothing has happened for this cat since — see the conflict check below. */
export async function uncompleteSignTask(tx: Tx, args: { signTaskId: number; actorId: string }) {
  const task = await tx.signTask.findUniqueOrThrow({ where: { id: args.signTaskId } });
  if (task.state !== TaskState.Done) {
    throw new Error(`Sign task ${args.signTaskId} is not completed`);
  }

  // A newer SignTask row for this cat (any state) means the cat has gone
  // through a further status transition since — undoing now would misrepresent
  // reality (mirrors the cancelOpenSignTasks/currentlyPostedSign invariant above).
  const newer = await tx.signTask.findFirst({
    where: { catId: task.catId, id: { gt: task.id } },
    select: { id: true },
  });
  if (newer) {
    throw new SignTaskConflictError(
      `Cannot undo — cat ${task.catId} has had further sign activity since this task was completed`,
    );
  }

  // Confirm Pickup for a cat housed alone creates no newer SignTask (the kennel
  // reset covers taking the sign down), so the check above misses it. A sign
  // that was posted for a cat who has since gone home can't be "un-posted".
  if (task.action === SignAction.PostPending || task.action === SignAction.PostAdopted) {
    const cat = await tx.cat.findUniqueOrThrow({
      where: { id: task.catId },
      select: { status: true },
    });
    if (cat.status === CatStatus.PickedUp) {
      throw new SignTaskConflictError(
        `Cannot undo — cat ${task.catId} has been picked up since this task was completed`,
      );
    }
  }

  const updated = await tx.signTask.update({
    where: { id: args.signTaskId },
    data: { state: TaskState.Open, completedById: null, completedAt: null },
  });

  // Mirror image of completeSignTask's resolution side effect.
  if (resolvesItsNotification(updated.action)) {
    await tx.notification.update({
      where: { id: updated.notificationId },
      data: { resolved: false, resolvedAt: null, resolvedById: null },
    });
  }

  return updated;
}

/**
 * Moves a cat to another location of the same organization, as the same Cat
 * record: everything open about it at the old location closes (like Returned
 * to RCC, it leaves its kennel and kennel mates, a kennel left empty needs a
 * reset, and a sign still up gets a remove task on the TransferredOut card),
 * then it lands in the chosen kennel at the new one with an informational
 * TransferredIn card and its dewormer/probiotic reminders reopened there.
 * Litters are per location, so it leaves its litter. Only an Available cat
 * moves: an adoption in progress belongs to its location. Callers check the
 * actor is an Admin at both locations and the kennel is the destination's.
 */
export async function transferCat(
  tx: Tx,
  args: {
    catId: number;
    toLocationId: number;
    kennelId: number;
    shareKennel?: boolean;
    bonded?: boolean;
    note?: string;
    actorId: string;
  },
) {
  const cat = await tx.cat.findUniqueOrThrow({ where: { id: args.catId } });
  if (!cat.active) throw new InvalidTransferError(`${cat.name} isn't at a location to move from`);
  if (cat.status !== CatStatus.Available) {
    throw new InvalidTransferError(
      `${cat.name} is ${cat.status === CatStatus.Adopted ? "adopted" : "pending adoption"}; set them back to Available before moving them`,
    );
  }
  if (cat.locationId === args.toLocationId) {
    throw new InvalidTransferError(`${cat.name} is already at that location`);
  }
  const [from, to] = await Promise.all([
    tx.location.findUniqueOrThrow({ where: { id: cat.locationId } }),
    tx.location.findUniqueOrThrow({ where: { id: args.toLocationId } }),
  ]);
  if (from.organizationId !== to.organizationId) {
    throw new InvalidTransferError("Cats can only move between locations of the same organization");
  }

  // Leaving the old location.
  const kennelId = await effectiveKennelId(tx, cat);
  await cancelOpenSignTasks(tx, args.catId);
  await closeOpenCatNotifications(tx, args.catId, args.actorId);
  const out = await tx.notification.create({
    data: {
      locationId: from.id,
      type: NotificationType.TransferredOut,
      catId: args.catId,
      message: `Moved to ${to.name}${args.note ? `: ${args.note}` : ""}`,
      createdById: args.actorId,
    },
  });
  const hasSignTask = await maybeCreateRemoveSignTask(tx, {
    catId: args.catId,
    kennelId,
    notificationId: out.id,
    locationId: from.id,
  });
  if (!hasSignTask) await resolveNotification(tx, out.id, args.actorId);

  let kennelNowEmpty = true;
  if (cat.kennelMatesId !== null) {
    const result = await removeCatFromKennelMates(tx, {
      catId: args.catId,
      kennelMatesId: cat.kennelMatesId,
      actorId: args.actorId,
      reason: `moved to ${to.name}`,
    });
    kennelNowEmpty = result.catsLeftInKennel === 0;
  }
  if (kennelId !== null && kennelNowEmpty) {
    await markKennelNeedsReset(tx, kennelId, args.actorId, args.catId);
  }
  await logCatActivity(tx, args.catId, args.actorId, `Moved from ${from.name} to ${to.name}`);

  // Arriving at the new one.
  await tx.cat.update({
    where: { id: args.catId },
    data: { locationId: to.id, kennelId: null, kennelMatesId: null, litterId: null },
  });
  await placeCatInKennel(tx, {
    catId: args.catId,
    kennelId: args.kennelId,
    actorId: args.actorId,
    shareKennel: args.shareKennel,
    bonded: args.bonded,
  });
  await markKennelOccupied(tx, args.kennelId, args.actorId);
  await tx.notification.create({
    data: {
      locationId: to.id,
      type: NotificationType.TransferredIn,
      catId: args.catId,
      message: `Moved here from ${from.name}${args.note ? `: ${args.note}` : ""}`,
      createdById: args.actorId,
      resolved: true,
      resolvedAt: new Date(),
      resolvedById: args.actorId,
    },
  });
  await syncDewormerNotification(tx, { catId: args.catId, actorId: args.actorId });
  await syncProbioticNotification(tx, { catId: args.catId, actorId: args.actorId });
  await tx.catTransfer.create({
    data: {
      catId: args.catId,
      fromLocationId: from.id,
      toLocationId: to.id,
      transferredById: args.actorId,
      note: args.note ?? null,
    },
  });

  return tx.cat.findUniqueOrThrow({ where: { id: args.catId } });
}

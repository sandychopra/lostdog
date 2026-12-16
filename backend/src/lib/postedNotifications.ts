import { NotificationType } from "shared/constants/notificationType.ts";
import { PostedEmail, type PostedNotification } from "shared/constants/postedNotification.ts";
import { prisma } from "./prisma.ts";
import { disabledEmailKeys, notificationEmailKey } from "./emailSettings.ts";
import { EMAILED_NOTIFICATION_TYPES } from "./emailTemplates.ts";

// The cards a cat action posts. Dewormer/probiotic re-syncs (readmit) aren't
// what the person did, so they aren't reported unless asked for (`types`).
const STATUS_NOTIFICATION_TYPES: readonly NotificationType[] = [
  NotificationType.PendingAdoption,
  NotificationType.Adopted,
  NotificationType.BackAvailable,
  NotificationType.PickedUp,
  NotificationType.ReturnedToPartner,
  NotificationType.Readmitted,
  NotificationType.TransferredOut,
  NotificationType.TransferredIn,
];

/** The newest notification id about a cat, taken before an action runs. */
export async function lastNotificationId(catId: number): Promise<number> {
  const last = await prisma.notification.findFirst({
    where: { catId },
    orderBy: { id: "desc" },
  });
  return last?.id ?? 0;
}

/**
 * The status cards posted about a cat since `afterId`, each with whether its
 * email will go out — decided as the email outbox decides it: the type must be
 * emailed, switched on in the location's Email settings, and the location
 * must have recipients.
 */
export async function postedSince(
  catId: number,
  afterId: number,
  types: readonly NotificationType[] = STATUS_NOTIFICATION_TYPES,
): Promise<PostedNotification[]> {
  const rows = await prisma.notification.findMany({
    where: { catId, id: { gt: afterId }, type: { in: [...types] } },
    orderBy: { id: "asc" },
  });
  if (rows.length === 0) return [];

  const locationIds = [...new Set(rows.map((row) => row.locationId))];
  const locations = await prisma.location.findMany({ where: { id: { in: locationIds } } });
  const disabled = new Map(
    await Promise.all(locationIds.map(async (id) => [id, await disabledEmailKeys(id)] as const)),
  );
  const emailed: readonly string[] = EMAILED_NOTIFICATION_TYPES;

  return rows.map((row) => {
    const location = locations.find((l) => l.id === row.locationId);
    let email: PostedEmail;
    if (!emailed.includes(row.type)) email = PostedEmail.NotEmailed;
    else if (disabled.get(row.locationId)?.has(notificationEmailKey(row))) email = PostedEmail.Off;
    else if (!location || location.notificationEmails.length === 0) {
      email = PostedEmail.NoRecipients;
    } else email = PostedEmail.WillSend;
    return {
      id: row.id,
      type: row.type,
      locationId: row.locationId,
      locationName: location?.name ?? "",
      email,
    };
  });
}

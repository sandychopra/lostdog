import { EmailSettingKey } from "shared/constants/emailSetting.ts";
import { NotificationType } from "shared/constants/notificationType.ts";
import { prisma } from "./prisma.ts";

/** The keys a location's Admin has switched off. A key with no saved setting is on. */
export async function disabledEmailKeys(locationId: number): Promise<Set<EmailSettingKey>> {
  const rows = await prisma.emailSetting.findMany({ where: { locationId, enabled: false } });
  return new Set(rows.map((row) => row.key as EmailSettingKey));
}

/** Which Email settings switch governs a notification's email. */
export function notificationEmailKey(notification: {
  type: string;
  checklistId: number | null;
}): EmailSettingKey {
  if (notification.type === NotificationType.Manual) {
    return notification.checklistId === null ? EmailSettingKey.Announcement : EmailSettingKey.Task;
  }
  return notification.type as EmailSettingKey;
}

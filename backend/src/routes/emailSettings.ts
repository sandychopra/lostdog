import { Router, type Response } from "express";
import {
  EMAIL_SETTING_GROUPS,
  EMAIL_SETTING_LABELS,
  type EmailSettingKey,
} from "shared/constants/emailSetting.ts";
import { partnerRescueLabel } from "shared/constants/partnerRescue.ts";
import { emailSettingKeySchema, updateEmailSettingSchema } from "shared/schemas/emailSettings.ts";
import { locationEmailDeliverySchema } from "shared/schemas/organizations.ts";
import { currentUser } from "../middleware/requireAuth.ts";
import { validate } from "../lib/validate.ts";
import { prisma } from "../lib/prisma.ts";
import { disabledEmailKeys } from "../lib/emailSettings.ts";
import {
  activeLocation,
  requireLocation,
  requireLocationAdmin,
} from "../middleware/requireLocation.ts";

const router = Router();

// Every route acts in the request's location (X-Location-Id); see requireLocation.
router.use(requireLocation);

// Every automatic email's switch at this location, grouped as the Email
// settings page shows them.
router.get("/", requireLocationAdmin, async (req, res: Response) => {
  const locationId = activeLocation(req).id;
  const [disabled, location] = await Promise.all([
    disabledEmailKeys(locationId),
    prisma.location.findUniqueOrThrow({
      where: { id: locationId },
      select: { notificationEmails: true, timeZone: true, organizationId: true },
    }),
  ]);
  const organization = await prisma.organization.findUnique({
    where: { id: location.organizationId },
  });
  // "Returned to RCC" for an organization whose partner rescue is the RCC.
  const labelFor = (key: EmailSettingKey) =>
    key === "ReturnedToPartner"
      ? `Returned to ${partnerRescueLabel(organization?.partnerRescueName)}`
      : EMAIL_SETTING_LABELS[key];
  res.json({
    delivery: { notificationEmails: location.notificationEmails, timeZone: location.timeZone },
    groups: EMAIL_SETTING_GROUPS.map((group) => ({
      title: group.title,
      settings: group.keys.map((key) => ({
        key,
        label: labelFor(key),
        enabled: !disabled.has(key),
      })),
    })),
  });
});

// Who gets this location's emails, and the time zone their times are shown in.
router.put("/delivery", requireLocationAdmin, async (req, res: Response) => {
  const data = validate(locationEmailDeliverySchema, req.body, res);
  if (!data) return;
  const delivery = await prisma.location.update({
    where: { id: activeLocation(req).id },
    data,
    select: { notificationEmails: true, timeZone: true },
  });
  res.json({ delivery });
});

router.put("/:key", requireLocationAdmin, async (req, res: Response) => {
  const key = emailSettingKeySchema.safeParse(req.params.key);
  if (!key.success) {
    res.status(400).json({ error: "Unknown email type" });
    return;
  }
  const data = validate(updateEmailSettingSchema, req.body, res);
  if (!data) return;

  const updatedById = currentUser(req).id;
  const locationId = activeLocation(req).id;
  const setting = await prisma.emailSetting.upsert({
    where: { locationId_key: { locationId, key: key.data } },
    create: { locationId, key: key.data, enabled: data.enabled, updatedById },
    update: { enabled: data.enabled, updatedById },
  });
  res.json({ setting: { key: setting.key as EmailSettingKey, enabled: setting.enabled } });
});

export default router;

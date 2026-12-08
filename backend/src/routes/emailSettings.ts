import { Router, type Response } from "express";
import {
  EMAIL_SETTING_GROUPS,
  EMAIL_SETTING_LABELS,
  type EmailSettingKey,
} from "shared/constants/emailSetting.ts";
import { emailSettingKeySchema, updateEmailSettingSchema } from "shared/schemas/emailSettings.ts";
import { requireAuth, type AuthedRequest } from "../middleware/requireAuth.ts";
import { requireAdmin } from "../middleware/requireAdmin.ts";
import { validate } from "../lib/validate.ts";
import { prisma } from "../lib/prisma.ts";
import { disabledEmailKeys } from "../lib/emailSettings.ts";

const router = Router();

// Every automatic email's switch, grouped as the Email settings page shows them.
router.get("/", requireAuth, requireAdmin, async (_req, res: Response) => {
  const disabled = await disabledEmailKeys();
  res.json({
    groups: EMAIL_SETTING_GROUPS.map((group) => ({
      title: group.title,
      settings: group.keys.map((key) => ({
        key,
        label: EMAIL_SETTING_LABELS[key],
        enabled: !disabled.has(key),
      })),
    })),
  });
});

router.put("/:key", requireAuth, requireAdmin, async (req, res: Response) => {
  const key = emailSettingKeySchema.safeParse(req.params.key);
  if (!key.success) {
    res.status(400).json({ error: "Unknown email type" });
    return;
  }
  const data = validate(updateEmailSettingSchema, req.body, res);
  if (!data) return;

  const updatedById = (req as AuthedRequest).session.user.id;
  const setting = await prisma.emailSetting.upsert({
    where: { key: key.data },
    create: { key: key.data, enabled: data.enabled, updatedById },
    update: { enabled: data.enabled, updatedById },
  });
  res.json({ setting: { key: setting.key as EmailSettingKey, enabled: setting.enabled } });
});

export default router;

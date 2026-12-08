import { z } from "zod";
import { EmailSettingKey } from "../constants/emailSetting.ts";

export const emailSettingKeySchema = z.enum(EmailSettingKey);

export const updateEmailSettingSchema = z.object({ enabled: z.boolean() });

export type UpdateEmailSettingInput = z.infer<typeof updateEmailSettingSchema>;

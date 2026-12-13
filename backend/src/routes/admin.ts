import { Router, type Response } from "express";
import {
  addAdminSchema,
  createLocationSchema,
  createOrganizationSchema,
  updateLocationSchema,
  updateOrganizationSchema,
} from "shared/schemas/organizations.ts";
import { KennelState } from "shared/constants/kennelState.ts";
import { requireAuth, currentUser } from "../middleware/requireAuth.ts";
import { requireSuperAdmin } from "../middleware/requireLocation.ts";
import { validate } from "../lib/validate.ts";
import { prisma } from "../lib/prisma.ts";
import { mailer } from "../lib/mailer.ts";
import { createLocation, slugify } from "../lib/locations.ts";
import { findOrCreateUser } from "../lib/users.ts";
import { hasPassword, sendPasswordLink } from "../lib/passwordLinks.ts";
import { logActivity } from "../lib/activityLog.ts";
import { renderOrganizationAdminEmail } from "../lib/emailTemplates.ts";
import { isUniqueViolation } from "../lib/prismaErrors.ts";
import { storage } from "../lib/storage.ts";
import { queueStorageDeletes } from "../lib/storageDeletes.ts";
import { detectImageType } from "../lib/imageType.ts";
import {
  buildImageKey,
  discardStoredImage,
  imageUpload,
  uploadLimiter,
} from "../lib/imageUpload.ts";

// Platform setup, for the super admin only: organizations, their locations,
// and who administers each organization. Not location-scoped.

const router = Router();
router.use(requireAuth, requireSuperAdmin);

function parseId(raw: unknown): number | null {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
}

/** Every organization (archived ones too) with its locations and admins. */
router.get("/organizations", async (_req, res: Response) => {
  const [organizations, locations, admins, members, cats] = await Promise.all([
    prisma.organization.findMany({ orderBy: { name: "asc" } }),
    prisma.location.findMany({ orderBy: { name: "asc" } }),
    prisma.organizationMembership.findMany({ orderBy: { createdAt: "asc" } }),
    prisma.locationMembership.groupBy({
      by: ["locationId"],
      where: { deactivatedAt: null },
      _count: { _all: true },
    }),
    prisma.cat.groupBy({ by: ["locationId"], where: { active: true }, _count: { _all: true } }),
  ]);
  const users = await prisma.user.findMany({
    where: { id: { in: admins.map((a) => a.userId) } },
    select: { id: true, name: true, email: true, deactivatedAt: true },
  });
  const passwords = await prisma.account.findMany({
    where: { providerId: "credential", userId: { in: users.map((u) => u.id) } },
    select: { userId: true },
  });
  const withPassword = new Set(passwords.map((p) => p.userId));
  const userById = new Map(users.map((u) => [u.id, u]));
  const membersAt = new Map(members.map((m) => [m.locationId, m._count._all]));
  const catsAt = new Map(cats.map((c) => [c.locationId, c._count._all]));

  res.json({
    organizations: organizations.map((org) => ({
      ...org,
      locations: locations
        .filter((l) => l.organizationId === org.id)
        .map((l) => ({
          ...l,
          memberCount: membersAt.get(l.id) ?? 0,
          catCount: catsAt.get(l.id) ?? 0,
        })),
      admins: admins
        .filter((a) => a.organizationId === org.id)
        .flatMap((a) => {
          const user = userById.get(a.userId);
          return user ? [{ ...user, invitePending: !withPassword.has(user.id) }] : [];
        }),
    })),
  });
});

router.post("/organizations", async (req, res: Response) => {
  const data = validate(createOrganizationSchema, req.body, res);
  if (!data) return;
  const slug = data.slug ?? slugify(data.name);
  if (!slug) {
    res.status(400).json({ error: "Give the organization a name with letters or numbers" });
    return;
  }
  try {
    const organization = await prisma.organization.create({
      data: { name: data.name, slug, partnerRescueName: data.partnerRescueName },
    });
    res.status(201).json({ organization });
  } catch (error) {
    if (isUniqueViolation(error)) {
      res.status(409).json({ error: `Another organization already uses "${slug}"` });
      return;
    }
    throw error;
  }
});

router.put("/organizations/:id", async (req, res: Response) => {
  const id = parseId(req.params.id);
  const data = validate(updateOrganizationSchema, req.body, res);
  if (!data) return;
  const existing = id === null ? null : await prisma.organization.findUnique({ where: { id } });
  if (!existing) {
    res.status(404).json({ error: "Organization not found" });
    return;
  }
  const organization = await prisma.organization.update({
    where: { id: existing.id },
    data: {
      name: data.name,
      partnerRescueName: data.partnerRescueName,
      ...(data.archived !== undefined && {
        archivedAt: data.archived ? (existing.archivedAt ?? new Date()) : null,
      }),
    },
  });
  res.json({ organization });
});

// The organization's logo, shown beside its name in the app. Replacing or
// removing it queues the old file for deletion.
router.post(
  "/organizations/:id/logo",
  uploadLimiter,
  imageUpload.single("logo"),
  async (req, res: Response) => {
    const id = parseId(req.params.id);
    const organization =
      id === null ? null : await prisma.organization.findUnique({ where: { id } });
    if (!organization) {
      res.status(404).json({ error: "Organization not found" });
      return;
    }
    if (!req.file) {
      res.status(400).json({ error: "No logo uploaded" });
      return;
    }
    const contentType = detectImageType(req.file.buffer);
    if (!contentType) {
      res.status(415).json({ error: "The logo must be a JPEG, PNG, GIF, WebP, or HEIC image" });
      return;
    }
    const key = buildImageKey(`organizations/${organization.id}`, req.file.originalname);
    await storage.put(key, req.file.buffer, contentType);
    try {
      await prisma.$transaction(async (tx) => {
        await tx.organization.update({ where: { id: organization.id }, data: { logoKey: key } });
        if (organization.logoKey) await queueStorageDeletes(tx, [organization.logoKey]);
      });
    } catch (error) {
      await discardStoredImage(key, null);
      throw error;
    }
    res.status(201).json({ logoKey: key });
  },
);

router.delete("/organizations/:id/logo", async (req, res: Response) => {
  const id = parseId(req.params.id);
  const organization = id === null ? null : await prisma.organization.findUnique({ where: { id } });
  if (!organization?.logoKey) {
    res.status(404).json({ error: "No logo to remove" });
    return;
  }
  await prisma.$transaction(async (tx) => {
    await tx.organization.update({ where: { id: organization.id }, data: { logoKey: null } });
    await queueStorageDeletes(tx, [organization.logoKey!]);
  });
  res.json({ message: "Logo removed" });
});

// Makes someone an admin of the whole organization (Admin at all its
// locations). A new email gets an account and an invite.
router.post("/organizations/:id/admins", async (req, res: Response) => {
  const id = parseId(req.params.id);
  const data = validate(addAdminSchema, req.body, res);
  if (!data) return;
  const organization = id === null ? null : await prisma.organization.findUnique({ where: { id } });
  if (!organization) {
    res.status(404).json({ error: "Organization not found" });
    return;
  }

  const { user, created } = await findOrCreateUser(data);
  if (user.deactivatedAt) {
    res.status(409).json({ error: "That account is deactivated" });
    return;
  }
  const already = await prisma.organizationMembership.findUnique({
    where: { userId_organizationId: { userId: user.id, organizationId: organization.id } },
  });
  if (already) {
    res.status(409).json({ error: `${user.name} is already an admin of ${organization.name}` });
    return;
  }
  await prisma.organizationMembership.create({
    data: { userId: user.id, organizationId: organization.id },
  });

  let emailSent: boolean;
  if (created || !(await hasPassword(user.id))) {
    emailSent = await sendPasswordLink(user, "invite");
  } else {
    try {
      await mailer.send(
        renderOrganizationAdminEmail(user, organization, process.env.FRONTEND_URL ?? ""),
      );
      emailSent = true;
    } catch (error) {
      console.error("Failed to send organization admin email:", error);
      emailSent = false;
    }
  }
  res.status(201).json({ admin: { id: user.id, name: user.name, email: user.email }, emailSent });
});

router.delete("/organizations/:id/admins/:userId", async (req, res: Response) => {
  const id = parseId(req.params.id);
  const userId = req.params.userId as string;
  const membership =
    id === null
      ? null
      : await prisma.organizationMembership.findUnique({
          where: { userId_organizationId: { userId, organizationId: id } },
        });
  if (!membership) {
    res.status(404).json({ error: "Not an admin of this organization" });
    return;
  }
  if (userId === currentUser(req).id) {
    res.status(403).json({ error: "You can't remove yourself" });
    return;
  }
  await prisma.organizationMembership.delete({ where: { id: membership.id } });
  res.json({ message: "Admin removed" });
});

// Opens a new location in an organization, with its starting reminders and,
// optionally, empty kennels 1–N.
router.post("/organizations/:id/locations", async (req, res: Response) => {
  const id = parseId(req.params.id);
  const data = validate(createLocationSchema, req.body, res);
  if (!data) return;
  const organization = id === null ? null : await prisma.organization.findUnique({ where: { id } });
  if (!organization) {
    res.status(404).json({ error: "Organization not found" });
    return;
  }
  const slug = data.slug ?? slugify(data.name);
  if (!slug) {
    res.status(400).json({ error: "Give the location a name with letters or numbers" });
    return;
  }
  if (
    await prisma.location.findUnique({
      where: { organizationId_slug: { organizationId: organization.id, slug } },
    })
  ) {
    res.status(409).json({ error: `${organization.name} already has a location "${slug}"` });
    return;
  }

  const actorId = currentUser(req).id;
  const location = await prisma.$transaction(async (tx) => {
    const created = await createLocation(tx, {
      organizationId: organization.id,
      name: data.name,
      slug,
      timeZone: data.timeZone,
      notificationEmails: data.notificationEmails,
    });
    for (let number = 1; number <= data.kennelCount; number++) {
      const kennel = await tx.kennel.create({
        data: { locationId: created.id, number, state: KennelState.Ready },
      });
      await logActivity(tx, {
        entityType: "Kennel",
        entityId: kennel.id,
        action: "Create",
        actorId,
        description: `Kennel ${number} created`,
        locationId: created.id,
      });
    }
    return created;
  });
  res.status(201).json({ location });
});

router.put("/locations/:id", async (req, res: Response) => {
  const id = parseId(req.params.id);
  const data = validate(updateLocationSchema, req.body, res);
  if (!data) return;
  const existing = id === null ? null : await prisma.location.findUnique({ where: { id } });
  if (!existing) {
    res.status(404).json({ error: "Location not found" });
    return;
  }
  const location = await prisma.location.update({
    where: { id: existing.id },
    data: {
      name: data.name,
      timeZone: data.timeZone,
      notificationEmails: data.notificationEmails,
      ...(data.archived !== undefined && {
        archivedAt: data.archived ? (existing.archivedAt ?? new Date()) : null,
      }),
    },
  });
  res.json({ location });
});

export default router;

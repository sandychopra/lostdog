import { Router, type Request, type Response } from "express";
import { ShiftReportStatus } from "shared/constants/shiftReportStatus.ts";
import { requireAuth, currentUser } from "../middleware/requireAuth.ts";
import { prisma } from "../lib/prisma.ts";
import { storage } from "../lib/storage.ts";
import { SIGNED_URL_TTL_SECONDS, sendImageFile } from "../lib/imageUpload.ts";

// An organization's overview, for its admins (and the super admin): every
// location at a glance. Read-only — the super admin sets organizations up,
// and day-to-day work happens inside each location.

const router = Router();
router.use(requireAuth);

/**
 * Whether the user works anywhere in the organization (to see its logo): an
 * admin of it, a member of one of its locations, or the super admin.
 */
async function canSeeOrganization(
  user: { id: string; isSuperAdmin?: boolean | null },
  organizationId: number,
) {
  if (user.isSuperAdmin) return true;
  const [admin, member] = await Promise.all([
    prisma.organizationMembership.count({ where: { userId: user.id, organizationId } }),
    prisma.locationMembership.count({
      where: { userId: user.id, deactivatedAt: null, location: { organizationId } },
    }),
  ]);
  return admin > 0 || member > 0;
}

async function findLogo(req: Request, res: Response) {
  const id = Number(req.params.id);
  const organization = Number.isInteger(id)
    ? await prisma.organization.findUnique({ where: { id } })
    : null;
  if (!organization?.logoKey || !(await canSeeOrganization(currentUser(req), organization.id))) {
    res.status(404).json({ error: "Logo not found" });
    return null;
  }
  return organization.logoKey;
}

// Same /url + /file pair as photos (see AuthenticatedImage): a signed bucket
// URL when storage can sign, else the file streamed through the API.
router.get("/:id/logo/url", async (req, res: Response) => {
  const key = await findLogo(req, res);
  if (!key) return;
  res.json({ url: await storage.signedUrl(key, SIGNED_URL_TTL_SECONDS) });
});

router.get("/:id/logo/file", async (req, res: Response) => {
  const key = await findLogo(req, res);
  if (!key) return;
  const file = await storage.get(key);
  if (!file) {
    res.status(404).json({ error: "Logo file not found in storage" });
    return;
  }
  sendImageFile(res, file, "inline");
});

router.get("/:id", async (req, res: Response) => {
  const id = Number(req.params.id);
  const user = currentUser(req);
  const organization = Number.isInteger(id)
    ? await prisma.organization.findFirst({ where: { id, archivedAt: null } })
    : null;
  const isAdmin =
    organization !== null &&
    (user.isSuperAdmin ||
      (await prisma.organizationMembership.count({
        where: { userId: user.id, organizationId: organization.id },
      })) > 0);
  if (!organization || !isAdmin) {
    res.status(404).json({ error: "Organization not found" });
    return;
  }

  const locations = await prisma.location.findMany({
    where: { organizationId: organization.id, archivedAt: null },
    orderBy: { name: "asc" },
    select: { id: true, name: true, timeZone: true, notificationEmails: true },
  });
  const ids = locations.map((l) => l.id);
  const [members, cats, openTasks, lastReports, adminRows] = await Promise.all([
    prisma.locationMembership.groupBy({
      by: ["locationId"],
      where: { locationId: { in: ids }, deactivatedAt: null },
      _count: { _all: true },
    }),
    prisma.cat.groupBy({
      by: ["locationId"],
      where: { locationId: { in: ids }, active: true },
      _count: { _all: true },
    }),
    prisma.notification.groupBy({
      by: ["locationId"],
      where: { locationId: { in: ids }, resolved: false },
      _count: { _all: true },
    }),
    prisma.shiftReport.groupBy({
      by: ["locationId"],
      where: { locationId: { in: ids }, status: ShiftReportStatus.Submitted },
      _max: { date: true },
    }),
    prisma.organizationMembership.findMany({
      where: { organizationId: organization.id },
      orderBy: { createdAt: "asc" },
    }),
  ]);
  const adminUsers = await prisma.user.findMany({
    where: { id: { in: adminRows.map((a) => a.userId) } },
    select: { id: true, name: true, email: true },
  });
  const count = (rows: { locationId: number; _count: { _all: number } }[], locationId: number) =>
    rows.find((r) => r.locationId === locationId)?._count._all ?? 0;

  res.json({
    organization: {
      id: organization.id,
      name: organization.name,
      admins: adminRows.flatMap((a) => adminUsers.filter((u) => u.id === a.userId)),
      locations: locations.map((l) => ({
        ...l,
        memberCount: count(members, l.id),
        catCount: count(cats, l.id),
        openTaskCount: count(openTasks, l.id),
        lastReportDate: lastReports.find((r) => r.locationId === l.id)?._max.date ?? null,
      })),
    },
  });
});

export default router;

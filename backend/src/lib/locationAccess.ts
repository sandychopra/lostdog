import { LocationRole } from "shared/constants/locationRole.ts";
import { prisma } from "./prisma.ts";

/** How a user gets into a location — which decides their effective role there. */
export type LocationAccessVia = "superAdmin" | "organization" | "membership";

/** The location a request acts in, with the user's effective role there. */
export interface ActiveLocation {
  id: number;
  organizationId: number;
  name: string;
  timeZone: string;
  role: LocationRole;
  via: LocationAccessVia;
}

interface AccessUser {
  id: string;
  isSuperAdmin?: boolean | null;
}

/**
 * The user's effective role at a location, or null when they can't enter it.
 * A super admin, or an admin of the location's organization, is Admin there;
 * anyone else needs an active LocationMembership, whose role applies. Archived
 * locations (or ones whose organization is archived) can't be entered.
 */
export async function resolveLocationAccess(
  user: AccessUser,
  locationId: number,
): Promise<ActiveLocation | null> {
  const location = await prisma.location.findFirst({
    where: { id: locationId, archivedAt: null, organization: { archivedAt: null } },
    select: {
      id: true,
      organizationId: true,
      name: true,
      timeZone: true,
      memberships: { where: { userId: user.id, deactivatedAt: null }, select: { role: true } },
      organization: {
        select: { memberships: { where: { userId: user.id }, select: { role: true } } },
      },
    },
  });
  if (!location) return null;

  const base = {
    id: location.id,
    organizationId: location.organizationId,
    name: location.name,
    timeZone: location.timeZone,
  };
  if (user.isSuperAdmin) return { ...base, role: LocationRole.Admin, via: "superAdmin" };
  if (location.organization.memberships.length > 0) {
    return { ...base, role: LocationRole.Admin, via: "organization" };
  }
  const membership = location.memberships[0];
  return membership ? { ...base, role: membership.role, via: "membership" } : null;
}

export interface AccessibleOrganization {
  id: number;
  name: string;
  slug: string;
  /** "RCC": where cats go back to when they leave without being adopted. */
  partnerRescueName: string | null;
  /** Has a logo, served at /api/organizations/:id/logo (`logoVersion` changes when it does). */
  logoVersion: string | null;
  /** The user is an admin of the whole organization (or a super admin). */
  isAdmin: boolean;
  locations: { id: number; name: string; slug: string; role: LocationRole }[];
}

/**
 * Every location the user can enter, grouped by organization, for /api/me and
 * the location switcher. A super admin sees every active organization.
 */
export async function accessibleOrganizations(user: AccessUser): Promise<AccessibleOrganization[]> {
  const organizations = await prisma.organization.findMany({
    where: {
      archivedAt: null,
      ...(!user.isSuperAdmin && {
        OR: [
          { memberships: { some: { userId: user.id } } },
          {
            locations: {
              some: {
                archivedAt: null,
                memberships: { some: { userId: user.id, deactivatedAt: null } },
              },
            },
          },
        ],
      }),
    },
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      slug: true,
      partnerRescueName: true,
      logoKey: true,
      memberships: { where: { userId: user.id }, select: { role: true } },
      locations: {
        where: { archivedAt: null },
        orderBy: { name: "asc" },
        select: {
          id: true,
          name: true,
          slug: true,
          memberships: { where: { userId: user.id, deactivatedAt: null }, select: { role: true } },
        },
      },
    },
  });

  return organizations.map((org) => {
    const isAdmin = !!user.isSuperAdmin || org.memberships.length > 0;
    return {
      id: org.id,
      name: org.name,
      slug: org.slug,
      partnerRescueName: org.partnerRescueName,
      logoVersion: org.logoKey ? (org.logoKey.split("/").pop()?.slice(0, 8) ?? null) : null,
      isAdmin,
      locations: org.locations.flatMap((location) => {
        const role = isAdmin ? LocationRole.Admin : location.memberships[0]?.role;
        return role ? [{ id: location.id, name: location.name, slug: location.slug, role }] : [];
      }),
    };
  });
}

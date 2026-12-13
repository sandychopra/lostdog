import { beforeEach, describe, expect, mock, test } from "bun:test";

// resolveLocationAccess asks Prisma for the location with the user's
// memberships folded in; this stub answers that one query from plain data.
type Location = {
  id: number;
  organizationId: number;
  archived?: boolean;
  orgArchived?: boolean;
};
let locations: Location[] = [];
let locationMembers: { userId: string; locationId: number; role: string; deactivated?: boolean }[] =
  [];
let orgAdmins: { userId: string; organizationId: number }[] = [];

mock.module("./prisma.ts", () => ({
  prisma: {
    location: {
      findFirst: async ({
        where,
        select,
      }: {
        where: { id: number };
        select: { memberships: { where: { userId: string } } };
      }) => {
        const loc = locations.find((l) => l.id === where.id && !l.archived && !l.orgArchived);
        if (!loc) return null;
        // The query asks only for the signed-in user's memberships.
        const userId = select.memberships.where.userId;
        return {
          id: loc.id,
          organizationId: loc.organizationId,
          name: `Location ${loc.id}`,
          timeZone: "America/New_York",
          memberships: locationMembers
            .filter((m) => m.userId === userId && m.locationId === loc.id && !m.deactivated)
            .map((m) => ({ userId: m.userId, role: m.role })),
          organization: {
            memberships: orgAdmins
              .filter((a) => a.userId === userId && a.organizationId === loc.organizationId)
              .map((a) => ({ userId: a.userId, role: "Admin" })),
          },
        };
      },
    },
  },
}));

const { resolveLocationAccess } = await import("./locationAccess.ts");

async function access(userId: string, locationId: number, isSuperAdmin = false) {
  const result = await resolveLocationAccess({ id: userId, isSuperAdmin }, locationId);
  return result && { role: result.role, via: result.via };
}

beforeEach(() => {
  locations = [
    { id: 1, organizationId: 10 },
    { id: 2, organizationId: 10 },
    { id: 3, organizationId: 20 },
    { id: 4, organizationId: 10, archived: true },
  ];
  locationMembers = [];
  orgAdmins = [];
});

describe("resolveLocationAccess", () => {
  test("a member gets their own role at their location, and nothing elsewhere", async () => {
    locationMembers = [{ userId: "vol", locationId: 1, role: "Volunteer" }];
    expect(await access("vol", 1)).toEqual({ role: "Volunteer", via: "membership" });
    expect(await access("vol", 2)).toBeNull();
  });

  test("a removed member can't enter", async () => {
    locationMembers = [{ userId: "vol", locationId: 1, role: "Admin", deactivated: true }];
    expect(await access("vol", 1)).toBeNull();
  });

  test("an organization admin is Admin at every location of that organization only", async () => {
    orgAdmins = [{ userId: "boss", organizationId: 10 }];
    expect(await access("boss", 1)).toEqual({ role: "Admin", via: "organization" });
    expect(await access("boss", 2)).toEqual({ role: "Admin", via: "organization" });
    expect(await access("boss", 3)).toBeNull();
  });

  test("someone else's organization role doesn't carry over", async () => {
    orgAdmins = [{ userId: "boss", organizationId: 10 }];
    locationMembers = [{ userId: "vol", locationId: 1, role: "Volunteer" }];
    expect(await access("vol", 1)).toEqual({ role: "Volunteer", via: "membership" });
  });

  test("an organization admin outranks a Volunteer membership", async () => {
    orgAdmins = [{ userId: "boss", organizationId: 10 }];
    locationMembers = [{ userId: "boss", locationId: 1, role: "Volunteer" }];
    expect(await access("boss", 1)).toEqual({ role: "Admin", via: "organization" });
  });

  test("a super admin is Admin everywhere", async () => {
    expect(await access("root", 3, true)).toEqual({ role: "Admin", via: "superAdmin" });
  });

  test("nobody enters an archived location, not even a super admin", async () => {
    expect(await access("root", 4, true)).toBeNull();
  });

  test("an unknown location is refused", async () => {
    expect(await access("root", 99, true)).toBeNull();
  });
});

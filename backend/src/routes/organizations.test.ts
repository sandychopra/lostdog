import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test";
import { createFakeDb, type FakeDb } from "../test/fakeDb.ts";
import { fakeAuthModule, serveRouter } from "../test/routeHarness.ts";

let db: FakeDb = createFakeDb();
mock.module("../lib/prisma.ts", () => ({
  prisma: new Proxy({}, { get: (_t, prop) => (db.client as Record<PropertyKey, unknown>)[prop] }),
}));
mock.module("../middleware/requireAuth.ts", () => fakeAuthModule);

const { default: router } = await import("./organizations.ts");
const server = await serveRouter("/api/organizations", router);
afterAll(() => server.close());

beforeEach(() => {
  db = createFakeDb();
  db.insert("organization", { id: 1, name: "Lost Dog", archivedAt: null });
  db.insert("organization", { id: 2, name: "Other Rescue", archivedAt: null });
  for (const [id, name, organizationId] of [
    [1, "7 Corners", 1],
    [2, "Fairfax", 1],
    [3, "Springfield", 2],
  ] as const) {
    db.insert("location", { id, name, organizationId, archivedAt: null, notificationEmails: [] });
  }
  db.insert("user", { id: "boss", name: "Boss", email: "boss@example.org" });
  db.insert("organizationMembership", { userId: "boss", organizationId: 1 });
  db.insert("cat", { locationId: 1, active: true });
  db.insert("cat", { locationId: 1, active: false });
  db.insert("notification", { locationId: 2, resolved: false });
  db.insert("shiftReport", { locationId: 1, status: "Submitted", date: new Date("2026-12-01") });
  db.insert("shiftReport", { locationId: 1, status: "Submitted", date: new Date("2026-12-05") });
});

describe("GET /api/organizations/:id", () => {
  test("an organization admin sees each location at a glance", async () => {
    const res = await server.call("GET", "/1", { id: "boss", role: "Volunteer" });

    expect(res.status).toBe(200);
    expect(res.body.organization.admins).toEqual([
      { id: "boss", name: "Boss", email: "boss@example.org" },
    ]);
    expect(
      res.body.organization.locations.map(
        (l: { name: string; catCount: number; openTaskCount: number; lastReportDate: string }) => [
          l.name,
          l.catCount,
          l.openTaskCount,
          l.lastReportDate?.slice(0, 10) ?? null,
        ],
      ),
    ).toEqual([
      ["7 Corners", 1, 0, "2026-12-05"],
      ["Fairfax", 0, 1, null],
    ]);
  });

  test("another organization is not found", async () => {
    const res = await server.call("GET", "/2", { id: "boss", role: "Volunteer" });
    expect(res.status).toBe(404);
  });

  test("a member who isn't an organization admin is not let in", async () => {
    const res = await server.call("GET", "/1", { id: "volunteer", role: "Admin" });
    expect(res.status).toBe(404);
  });

  test("the super admin sees any organization", async () => {
    const res = await server.call("GET", "/2", { id: "root", role: "Admin", isSuperAdmin: true });
    expect(res.status).toBe(200);
  });
});

import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test";
import { createFakeDb, type FakeDb } from "../test/fakeDb.ts";
import { fakeAuthModule, fakeLocationModule, serveRouter } from "../test/routeHarness.ts";

let db: FakeDb = createFakeDb();
mock.module("../lib/prisma.ts", () => ({
  prisma: new Proxy({}, { get: (_t, prop) => (db.client as Record<PropertyKey, unknown>)[prop] }),
}));
mock.module("../middleware/requireAuth.ts", () => fakeAuthModule);
mock.module("../middleware/requireLocation.ts", () => fakeLocationModule);

const { default: router } = await import("./emailSettings.ts");
const server = await serveRouter("/api/email-settings", router);
afterAll(() => server.close());

const admin = { id: "admin", role: "Admin" } as const;
const volunteer = { id: "vol", role: "Volunteer" } as const;

type Setting = { key: string; label: string; enabled: boolean };
const settings = (body: { groups: { settings: Setting[] }[] }) =>
  body.groups.flatMap((g) => g.settings);

beforeEach(() => {
  db = createFakeDb();
  db.insert("organization", { id: 1, name: "Lost Dog", partnerRescueName: "RCC" });
  db.insert("location", {
    id: 1,
    organizationId: 1,
    name: "7 Corners",
    timeZone: "America/New_York",
    notificationEmails: ["team@example.org"],
  });
});

describe("delivery: recipients and time zone", () => {
  test("come back with the switches", async () => {
    const res = await server.call("GET", "/", admin);
    expect(res.body.delivery).toMatchObject({
      notificationEmails: ["team@example.org"],
      timeZone: "America/New_York",
    });
  });

  test("an Admin changes them for their own location", async () => {
    const res = await server.call("PUT", "/delivery", admin, {
      notificationEmails: ["Lead@Example.org", "vet@example.org"],
      timeZone: "America/Chicago",
    });

    expect(res.status).toBe(200);
    expect(db.get("location", 1)).toMatchObject({
      notificationEmails: ["lead@example.org", "vet@example.org"],
      timeZone: "America/Chicago",
    });
  });

  test("a Volunteer can't", async () => {
    const res = await server.call(
      "PUT",
      "/delivery",
      { id: "v", role: "Volunteer" },
      {
        notificationEmails: [],
        timeZone: "America/Chicago",
      },
    );
    expect(res.status).toBe(403);
  });
});

describe("GET /api/email-settings", () => {
  test("every email is on until an Admin switches it off", async () => {
    const res = await server.call("GET", "/", admin);
    expect(res.status).toBe(200);
    expect(res.body.groups.map((g: { title: string }) => g.title)).toEqual([
      "Cat status",
      "Kennels",
      "Posts",
      "Medical",
      "Shift reports",
    ]);
    const all = settings(res.body);
    expect(all).toHaveLength(15);
    // Named after this organization's partner rescue.
    expect(all.find((s) => s.key === "ReturnedToPartner")?.label).toBe("Returned to RCC");
    expect(all.every((s) => s.enabled)).toBe(true);
  });

  test("is Admin-only", async () => {
    expect((await server.call("GET", "/", volunteer)).status).toBe(403);
    expect((await server.call("GET", "/", null)).status).toBe(401);
  });
});

describe("PUT /api/email-settings/:key", () => {
  test("switches an email off and back on, recording who changed it", async () => {
    const off = await server.call("PUT", "/KennelNeedsReset", admin, { enabled: false });
    expect(off.status).toBe(200);
    expect(off.body.setting).toEqual({ key: "KennelNeedsReset", enabled: false });
    expect(db.rows("emailSetting")[0]!.updatedById).toBe("admin");

    const list = settings((await server.call("GET", "/", admin)).body);
    expect(list.find((s) => s.key === "KennelNeedsReset")!.enabled).toBe(false);

    await server.call("PUT", "/KennelNeedsReset", admin, { enabled: true });
    expect(db.rows("emailSetting")).toHaveLength(1);
    expect(db.rows("emailSetting")[0]!.enabled).toBe(true);
  });

  test("rejects an unknown email type or a bad body", async () => {
    expect((await server.call("PUT", "/Nope", admin, { enabled: false })).status).toBe(400);
    expect((await server.call("PUT", "/Adopted", admin, { enabled: "no" })).status).toBe(400);
  });

  test("Volunteers can't change settings", async () => {
    expect((await server.call("PUT", "/Adopted", volunteer, { enabled: false })).status).toBe(403);
  });
});

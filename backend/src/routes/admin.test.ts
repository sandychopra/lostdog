import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test";
import { createFakeDb, type FakeDb } from "../test/fakeDb.ts";
import { fakeAuthModule, fakeLocationModule, serveRouter } from "../test/routeHarness.ts";
import type { EmailMessage } from "../lib/mailer.ts";

let db: FakeDb = createFakeDb();
mock.module("../lib/prisma.ts", () => ({
  prisma: new Proxy({}, { get: (_t, prop) => (db.client as Record<PropertyKey, unknown>)[prop] }),
}));
mock.module("../middleware/requireAuth.ts", () => fakeAuthModule);
mock.module("../middleware/requireLocation.ts", () => fakeLocationModule);

let linksSent: { userId: string; kind: string }[] = [];
let mailSent: EmailMessage[] = [];
mock.module("../lib/passwordLinks.ts", () => ({
  hasPassword: async (userId: string) =>
    db.where("account", { userId, providerId: "credential" }).length > 0,
  sendPasswordLink: async (user: { id: string }, kind: string) => {
    linksSent.push({ userId: user.id, kind });
    return true;
  },
}));
const realMailer = { ...(await import("../lib/mailer.ts")) };
mock.module("../lib/mailer.ts", () => ({
  ...realMailer,
  mailer: { send: async (message: EmailMessage) => void mailSent.push(message) },
}));

const stored = new Map<string, Buffer>();
mock.module("../lib/storage.ts", () => ({
  storage: {
    put: async (key: string, data: Buffer) => void stored.set(key, data),
    get: async () => null,
    delete: async (key: string) => void stored.delete(key),
    signedUrl: async () => null,
    list: async function* () {},
  },
}));
const sharp = (await import("sharp")).default;
const png = await sharp({ create: { width: 2, height: 2, channels: 3, background: "#fff" } })
  .png()
  .toBuffer();

const { default: router } = await import("./admin.ts");
const server = await serveRouter("/api/admin", router);
afterAll(() => server.close());

const superAdmin = { id: "root", role: "Admin", isSuperAdmin: true } as const;
const orgAdmin = { id: "boss", role: "Admin" } as const;

beforeEach(() => {
  db = createFakeDb();
  linksSent = [];
  mailSent = [];
  db.insert("organization", { id: 1, name: "Lost Dog", slug: "lost-dog", archivedAt: null });
  db.insert("location", {
    id: 1,
    organizationId: 1,
    name: "7 Corners",
    slug: "7-corners",
    timeZone: "America/New_York",
    notificationEmails: [],
    archivedAt: null,
  });
  db.insert("user", { id: "root", name: "Root", email: "root@example.org", deactivatedAt: null });
  db.insert("user", { id: "boss", name: "Boss", email: "boss@example.org", deactivatedAt: null });
  db.insert("account", { id: "a-boss", userId: "boss", providerId: "credential" });
});

describe("/api/admin is for the super admin only", () => {
  test("an organization admin is refused", async () => {
    expect((await server.call("GET", "/organizations", orgAdmin)).status).toBe(403);
    expect((await server.call("POST", "/organizations", orgAdmin, { name: "Mine" })).status).toBe(
      403,
    );
  });
});

describe("organizations", () => {
  test("lists organizations with their locations and admins", async () => {
    db.insert("organizationMembership", { userId: "boss", organizationId: 1 });
    db.insert("locationMembership", { userId: "boss", locationId: 1, deactivatedAt: null });
    db.insert("cat", { locationId: 1, active: true });

    const res = await server.call("GET", "/organizations", superAdmin);

    expect(res.status).toBe(200);
    const [org] = res.body.organizations;
    expect(org.locations).toEqual([
      expect.objectContaining({ name: "7 Corners", memberCount: 1, catCount: 1 }),
    ]);
    expect(org.admins).toEqual([
      expect.objectContaining({ id: "boss", email: "boss@example.org", invitePending: false }),
    ]);
  });

  test("creates one with a slug from its name", async () => {
    const res = await server.call("POST", "/organizations", superAdmin, {
      name: "Happy Tails Rescue",
    });

    expect(res.status).toBe(201);
    expect(res.body.organization.slug).toBe("happy-tails-rescue");
  });

  test("archives and restores one", async () => {
    await server.call("PUT", "/organizations/1", superAdmin, { name: "Lost Dog", archived: true });
    expect(db.get("organization", 1).archivedAt).toBeInstanceOf(Date);
    await server.call("PUT", "/organizations/1", superAdmin, { name: "Lost Dog", archived: false });
    expect(db.get("organization", 1).archivedAt).toBeNull();
  });
});

describe("organization admins", () => {
  test("an existing account becomes admin and is told so", async () => {
    const res = await server.call("POST", "/organizations/1/admins", superAdmin, {
      email: "boss@example.org",
    });

    expect(res.status).toBe(201);
    expect(db.where("organizationMembership", { userId: "boss", organizationId: 1 })).toHaveLength(
      1,
    );
    expect(mailSent).toEqual([
      expect.objectContaining({
        to: "boss@example.org",
        subject: "You're now an admin of Lost Dog",
      }),
    ]);
    expect(linksSent).toHaveLength(0);
  });

  test("a new email gets an account and an invite", async () => {
    const res = await server.call("POST", "/organizations/1/admins", superAdmin, {
      email: "New@Example.org",
      name: "New Admin",
    });

    expect(res.status).toBe(201);
    const [created] = db.where("user", { email: "new@example.org" });
    expect(created?.name).toBe("New Admin");
    expect(linksSent).toEqual([{ userId: String(created?.id), kind: "invite" }]);
  });

  test("adding someone twice is refused", async () => {
    db.insert("organizationMembership", { userId: "boss", organizationId: 1 });
    const res = await server.call("POST", "/organizations/1/admins", superAdmin, {
      email: "boss@example.org",
    });
    expect(res.status).toBe(409);
  });

  test("removes an admin", async () => {
    db.insert("organizationMembership", { userId: "boss", organizationId: 1 });
    const res = await server.call("DELETE", "/organizations/1/admins/boss", superAdmin);
    expect(res.status).toBe(200);
    expect(db.where("organizationMembership", { userId: "boss" })).toHaveLength(0);
  });
});

describe("locations", () => {
  test("opens a location with its reminders and empty kennels", async () => {
    const res = await server.call("POST", "/organizations/1/locations", superAdmin, {
      name: "Fairfax",
      timeZone: "America/Chicago",
      notificationEmails: ["Team@Example.org", "team@example.org"],
      kennelCount: 3,
    });

    expect(res.status).toBe(201);
    const location = res.body.location;
    expect(location).toMatchObject({
      slug: "fairfax",
      timeZone: "America/Chicago",
      notificationEmails: ["team@example.org"],
    });
    expect(db.where("kennel", { locationId: location.id }).map((k) => k.number)).toEqual([1, 2, 3]);
    expect(db.where("reminder", { locationId: location.id }).length).toBeGreaterThan(0);
    expect(db.where("activityLog", { locationId: location.id })).toHaveLength(3);
  });

  test("a slug already used in the organization is refused", async () => {
    const res = await server.call("POST", "/organizations/1/locations", superAdmin, {
      name: "7 Corners",
    });
    expect(res.status).toBe(409);
  });

  test("an unknown time zone or bad email is refused", async () => {
    expect(
      (
        await server.call("POST", "/organizations/1/locations", superAdmin, {
          name: "Elsewhere",
          timeZone: "Mars/Olympus",
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await server.call("POST", "/organizations/1/locations", superAdmin, {
          name: "Elsewhere",
          notificationEmails: ["not an email"],
        })
      ).status,
    ).toBe(400);
  });

  test("updates a location's settings and archives it", async () => {
    const res = await server.call("PUT", "/locations/1", superAdmin, {
      name: "Seven Corners",
      timeZone: "America/Denver",
      notificationEmails: ["a@example.org"],
      archived: true,
    });

    expect(res.status).toBe(200);
    expect(db.get("location", 1)).toMatchObject({
      name: "Seven Corners",
      timeZone: "America/Denver",
      notificationEmails: ["a@example.org"],
    });
    expect(db.get("location", 1).archivedAt).toBeInstanceOf(Date);
  });
});

describe("partner rescue and logo", () => {
  test("an organization keeps its partner rescue's name, and a blank clears it", async () => {
    await server.call("PUT", "/organizations/1", superAdmin, {
      name: "Lost Dog",
      partnerRescueName: " RCC ",
    });
    expect(db.get("organization", 1).partnerRescueName).toBe("RCC");
    await server.call("PUT", "/organizations/1", superAdmin, {
      name: "Lost Dog",
      partnerRescueName: "",
    });
    expect(db.get("organization", 1).partnerRescueName).toBeNull();
  });

  function uploadLogo(file: Buffer, type = "image/png") {
    const form = new FormData();
    form.append("logo", new Blob([new Uint8Array(file)], { type }), "logo.png");
    return fetch(`${server.url}/organizations/1/logo`, {
      method: "POST",
      headers: {
        "x-test-user-id": "root",
        "x-test-user-role": "Admin",
        "x-test-super-admin": "true",
      },
      body: form,
    });
  }

  test("uploading a logo stores it, and replacing it queues the old file for deletion", async () => {
    expect((await uploadLogo(png)).status).toBe(201);
    const first = db.get("organization", 1).logoKey as string;
    expect(first).toStartWith("organizations/1/");
    expect(stored.has(first)).toBe(true);

    expect((await uploadLogo(png)).status).toBe(201);
    expect(db.get("organization", 1).logoKey).not.toBe(first);
    expect(db.rows("pendingStorageDelete").map((r) => r.key)).toEqual([first]);
  });

  test("a file that isn't an image is refused", async () => {
    const res = await uploadLogo(Buffer.from("not an image"), "text/plain");
    expect([400, 415]).toContain(res.status);
    expect(db.get("organization", 1).logoKey ?? null).toBeNull();
  });

  test("removing the logo queues its file for deletion", async () => {
    db.get("organization", 1).logoKey = "organizations/1/old.png";
    const res = await server.call("DELETE", "/organizations/1/logo", superAdmin);
    expect(res.status).toBe(200);
    expect(db.get("organization", 1).logoKey).toBeNull();
    expect(db.rows("pendingStorageDelete").map((r) => r.key)).toEqual(["organizations/1/old.png"]);
  });
});

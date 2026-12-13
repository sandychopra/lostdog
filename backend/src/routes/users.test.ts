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

// Record the links the route asks for instead of minting tokens and emailing.
let linksSent: { userId: string; kind: string }[] = [];
let mailSent: EmailMessage[] = [];
let emailWorks = true;
mock.module("../lib/passwordLinks.ts", () => ({
  hasPassword: async (userId: string) =>
    db.where("account", { userId, providerId: "credential" }).length > 0,
  sendPasswordLink: async (user: { id: string }, kind: string) => {
    linksSent.push({ userId: user.id, kind });
    return emailWorks;
  },
}));
const realMailer = { ...(await import("../lib/mailer.ts")) };
mock.module("../lib/mailer.ts", () => ({
  ...realMailer,
  mailer: {
    send: async (message: EmailMessage) => {
      if (!emailWorks) throw new Error("provider down");
      mailSent.push(message);
    },
  },
}));

const { default: router } = await import("./users.ts");
const server = await serveRouter("/api/users", router);
afterAll(() => server.close());

// Location 1 is the test location (see routeHarness); location 2 is another store.
const admin = { id: "admin", role: "Admin" } as const;
const newUser = { name: "New Volunteer", email: "new@example.org", role: "Volunteer" };

function member(userId: string, role: string, overrides: Record<string, unknown> = {}) {
  return db.insert("locationMembership", {
    userId,
    locationId: 1,
    role,
    categories: [],
    deactivatedAt: null,
    createdAt: new Date(),
    ...overrides,
  });
}

beforeEach(() => {
  db = createFakeDb();
  linksSent = [];
  mailSent = [];
  emailWorks = true;
  db.insert("organization", { id: 1, name: "Rescue" });
  db.insert("location", { id: 1, organizationId: 1, name: "7 Corners" });
  db.insert("location", { id: 2, organizationId: 1, name: "Fairfax" });
  db.insert("user", {
    id: "admin",
    name: "Admin",
    email: "admin@example.org",
    isSuperAdmin: false,
    deactivatedAt: null,
    mustChangePassword: false,
  });
  db.insert("user", {
    id: "vol",
    name: "Volunteer",
    email: "vol@example.org",
    isSuperAdmin: false,
    deactivatedAt: null,
    mustChangePassword: false,
  });
  member("admin", "Admin");
  member("vol", "Volunteer");
  db.insert("account", { id: "acc-vol", userId: "vol", providerId: "credential", password: "x" });
  db.insert("session", { id: "s-vol", userId: "vol" });
});

describe("POST /api/users", () => {
  test("adds a new person to this location with their role and categories", async () => {
    const res = await server.call("POST", "/", admin, {
      ...newUser,
      categories: ["Student", "Trainer", "Student"],
    });

    expect(res.status).toBe(201);
    const created = db.where("user", { email: newUser.email })[0]!;
    const [membership] = db.where("locationMembership", { userId: created.id });
    expect(membership).toMatchObject({
      locationId: 1,
      role: "Volunteer",
      categories: ["Student", "Trainer"],
    });
    expect(res.body.existingAccount).toBe(false);
  });

  test("rejects an unknown category", async () => {
    const res = await server.call("POST", "/", admin, { ...newUser, categories: ["Pilot"] });
    expect(res.status).toBe(400);
  });

  test("creates the user without a password and emails them an invite", async () => {
    const res = await server.call("POST", "/", admin, { ...newUser, password: "ignored-pass" });

    expect(res.status).toBe(201);
    expect(res.body.emailSent).toBe(true);
    expect(res.body.user.invitePending).toBe(true);
    const created = db.where("user", { email: newUser.email })[0];
    expect(created?.mustChangePassword ?? false).toBe(false);
    expect(db.where("account", { userId: created?.id })).toHaveLength(0);
    expect(linksSent).toEqual([{ userId: String(created?.id), kind: "invite" }]);
  });

  test("still creates the user when the invite email fails, and says so", async () => {
    emailWorks = false;

    const res = await server.call("POST", "/", admin, newUser);

    expect(res.status).toBe(201);
    expect(res.body.emailSent).toBe(false);
    expect(db.where("user", { email: newUser.email })).toHaveLength(1);
  });

  test("someone already in this location is refused and not emailed", async () => {
    const res = await server.call("POST", "/", admin, { ...newUser, email: "vol@example.org" });

    expect(res.status).toBe(409);
    expect(linksSent).toHaveLength(0);
    expect(mailSent).toHaveLength(0);
  });

  test("an account from another location joins this one and is told so, keeping its name", async () => {
    db.insert("user", {
      id: "elsewhere",
      name: "Fairfax Helper",
      email: "helper@example.org",
      isSuperAdmin: false,
      deactivatedAt: null,
    });
    member("elsewhere", "Admin", { locationId: 2 });
    db.insert("account", { id: "acc-e", userId: "elsewhere", providerId: "credential" });

    const res = await server.call("POST", "/", admin, {
      name: "Typed Differently",
      email: "helper@example.org",
      role: "Volunteer",
    });

    expect(res.status).toBe(201);
    expect(res.body.existingAccount).toBe(true);
    expect(res.body.user).toMatchObject({ name: "Fairfax Helper", role: "Volunteer" });
    expect(db.where("user", { email: "helper@example.org" })).toHaveLength(1);
    expect(db.where("locationMembership", { userId: "elsewhere", locationId: 2 })[0]?.role).toBe(
      "Admin",
    );
    expect(linksSent).toHaveLength(0);
    expect(mailSent).toEqual([
      expect.objectContaining({
        to: "helper@example.org",
        subject: "You've been added to 7 Corners",
      }),
    ]);
  });

  test("an existing account that never set a password gets the invite again instead", async () => {
    db.insert("user", {
      id: "pending",
      name: "Pending",
      email: "p@example.org",
      deactivatedAt: null,
    });
    member("pending", "Volunteer", { locationId: 2 });

    const res = await server.call("POST", "/", admin, { ...newUser, email: "p@example.org" });

    expect(res.status).toBe(201);
    expect(linksSent).toEqual([{ userId: "pending", kind: "invite" }]);
  });

  test("someone removed from this location is pointed at Reactivate", async () => {
    db.where("locationMembership", { userId: "vol" })[0]!.deactivatedAt = new Date();

    const res = await server.call("POST", "/", admin, { ...newUser, email: "vol@example.org" });

    expect(res.status).toBe(409);
    expect(res.body.error).toContain("reactivate");
  });
});

describe("GET /api/users", () => {
  test("lists this location's members with their role here, flagging pending invites", async () => {
    db.insert("user", { id: "other", name: "Other", email: "o@example.org", deactivatedAt: null });
    member("other", "Volunteer", { locationId: 2 });

    const res = await server.call("GET", "/", admin);

    const rows = res.body.users as { id: string; role: string; invitePending: boolean }[];
    expect(rows.map((u) => [u.id, u.role, u.invitePending])).toEqual([
      ["admin", "Admin", true],
      ["vol", "Volunteer", false],
    ]);
  });
});

describe("PUT /api/users/:id", () => {
  const volunteerUpdate = { name: "Volunteer", email: "vol@example.org", role: "Volunteer" };

  test("replaces the member's role and categories at this location", async () => {
    const res = await server.call("PUT", "/vol", admin, {
      ...volunteerUpdate,
      role: "Admin",
      categories: ["Military", "Substitute"],
    });

    expect(res.status).toBe(200);
    expect(db.where("locationMembership", { userId: "vol" })[0]).toMatchObject({
      role: "Admin",
      categories: ["Military", "Substitute"],
    });
  });

  test("a password in the body is ignored: admins can't set one", async () => {
    const res = await server.call("PUT", "/vol", admin, {
      ...volunteerUpdate,
      name: "Renamed Volunteer",
      password: "a-new-pass",
    });

    expect(res.status).toBe(200);
    expect(db.where("user", { id: "vol" })[0]?.name).toBe("Renamed Volunteer");
    expect(db.where("user", { id: "vol" })[0]?.mustChangePassword).toBe(false);
    expect(db.where("account", { userId: "vol" })[0]?.password).toBe("x");
    expect(db.where("session", { userId: "vol" })).toHaveLength(1);
  });

  test("the name and email of someone also at another location can't be changed here", async () => {
    member("vol", "Volunteer", { locationId: 2 });

    const res = await server.call("PUT", "/vol", admin, {
      ...volunteerUpdate,
      email: "takeover@example.org",
    });

    expect(res.status).toBe(403);
    expect(db.where("user", { id: "vol" })[0]?.email).toBe("vol@example.org");
  });

  test("but their role here can", async () => {
    member("vol", "Volunteer", { locationId: 2 });

    const res = await server.call("PUT", "/vol", admin, { ...volunteerUpdate, role: "Admin" });

    expect(res.status).toBe(200);
    expect(db.where("locationMembership", { userId: "vol", locationId: 1 })[0]?.role).toBe("Admin");
  });

  test("an organization admin's account can't be edited by a location admin", async () => {
    db.insert("organizationMembership", { userId: "vol", organizationId: 1, role: "Admin" });

    const res = await server.call("PUT", "/vol", admin, { ...volunteerUpdate, name: "Renamed" });

    expect(res.status).toBe(403);
  });

  test("someone not in this location is not found", async () => {
    db.insert("user", { id: "other", name: "Other", email: "o@example.org", deactivatedAt: null });
    member("other", "Volunteer", { locationId: 2 });

    const res = await server.call("PUT", "/other", admin, {
      name: "Other",
      email: "o@example.org",
      role: "Admin",
    });

    expect(res.status).toBe(404);
  });

  test("is refused until a removed member is reactivated", async () => {
    db.where("locationMembership", { userId: "vol" })[0]!.deactivatedAt = new Date();

    const res = await server.call("PUT", "/vol", admin, { ...volunteerUpdate, name: "Renamed" });

    expect(res.status).toBe(409);
    expect(db.where("user", { id: "vol" })[0]?.name).toBe("Volunteer");
  });
});

describe("POST /api/users/:id/password-link", () => {
  test("sends a reset link to a member who has a password", async () => {
    const res = await server.call("POST", "/vol/password-link", admin);

    expect(res.status).toBe(200);
    expect(res.body.kind).toBe("reset");
    expect(linksSent).toEqual([{ userId: "vol", kind: "reset" }]);
  });

  test("resends the invite to a member who never set one", async () => {
    db.insert("user", { id: "new", name: "New", email: "n@example.org", deactivatedAt: null });
    member("new", "Volunteer");

    const res = await server.call("POST", "/new/password-link", admin);

    expect(res.body.kind).toBe("invite");
    expect(linksSent).toEqual([{ userId: "new", kind: "invite" }]);
  });

  test("reports a failed email", async () => {
    emailWorks = false;

    const res = await server.call("POST", "/vol/password-link", admin);

    expect(res.status).toBe(502);
  });

  test("is refused for a removed member", async () => {
    db.where("locationMembership", { userId: "vol" })[0]!.deactivatedAt = new Date();

    const res = await server.call("POST", "/vol/password-link", admin);

    expect(res.status).toBe(409);
    expect(linksSent).toHaveLength(0);
  });

  test("404s for someone who isn't a member here", async () => {
    const res = await server.call("POST", "/nobody/password-link", admin);

    expect(res.status).toBe(404);
  });

  test("is admin-only", async () => {
    const res = await server.call("POST", "/admin/password-link", { id: "vol", role: "Volunteer" });

    expect(res.status).toBe(403);
    expect(linksSent).toHaveLength(0);
  });
});

describe("GET /api/users — removed members", () => {
  beforeEach(() => {
    db.insert("user", { id: "gone", name: "Gone", email: "gone@example.org", deactivatedAt: null });
    member("gone", "Volunteer", { deactivatedAt: new Date() });
  });

  test("are left out by default", async () => {
    const res = await server.call("GET", "/", admin);

    expect(res.status).toBe(200);
    const ids = (res.body.users as { id: string }[]).map((u) => u.id);
    expect(ids).toEqual(expect.arrayContaining(["admin", "vol"]));
    expect(ids).not.toContain("gone");
  });

  test("are included with ?includeInactive=true", async () => {
    const res = await server.call("GET", "/?includeInactive=true", admin);

    expect(res.status).toBe(200);
    const ids = (res.body.users as { id: string }[]).map((u) => u.id);
    expect(ids).toContain("gone");
  });

  test("a deactivated account is left out too", async () => {
    db.where("user", { id: "vol" })[0]!.deactivatedAt = new Date();

    const res = await server.call("GET", "/", admin);

    expect((res.body.users as { id: string }[]).map((u) => u.id)).toEqual(["admin"]);
  });

  test("the list is Admin-only", async () => {
    const res = await server.call("GET", "/", { id: "vol", role: "Volunteer" });
    expect(res.status).toBe(403);
  });
});

describe("POST /api/users/:id/deactivate", () => {
  test("removes the member from this location only", async () => {
    member("vol", "Volunteer", { locationId: 2 });

    const res = await server.call("POST", "/vol/deactivate", admin);

    expect(res.status).toBe(200);
    expect(
      db.where("locationMembership", { userId: "vol", locationId: 1 })[0]?.deactivatedAt,
    ).toBeInstanceOf(Date);
    expect(
      db.where("locationMembership", { userId: "vol", locationId: 2 })[0]?.deactivatedAt,
    ).toBeNull();
    expect(db.where("user", { id: "vol" })[0]?.deactivatedAt).toBeNull();
  });

  test("you can't deactivate yourself", async () => {
    const res = await server.call("POST", "/admin/deactivate", admin);
    expect(res.status).toBe(403);
    expect(db.where("locationMembership", { userId: "admin" })[0]?.deactivatedAt).toBeNull();
  });

  test("returns 409 for a member who is already removed", async () => {
    db.where("locationMembership", { userId: "vol" })[0]!.deactivatedAt = new Date();
    const res = await server.call("POST", "/vol/deactivate", admin);
    expect(res.status).toBe(409);
  });

  test("is Admin-only", async () => {
    const res = await server.call("POST", "/admin/deactivate", { id: "vol", role: "Volunteer" });
    expect(res.status).toBe(403);
  });
});

describe("POST /api/users/:id/reactivate", () => {
  test("puts a removed member back in this location", async () => {
    db.where("locationMembership", { userId: "vol" })[0]!.deactivatedAt = new Date();

    const res = await server.call("POST", "/vol/reactivate", admin);

    expect(res.status).toBe(200);
    expect(db.where("locationMembership", { userId: "vol" })[0]?.deactivatedAt).toBeNull();
  });

  test("returns 409 for a member who isn't removed", async () => {
    const res = await server.call("POST", "/vol/reactivate", admin);
    expect(res.status).toBe(409);
  });

  test("returns 404 for an unknown user", async () => {
    const res = await server.call("POST", "/nobody/reactivate", admin);
    expect(res.status).toBe(404);
  });

  test("is Admin-only", async () => {
    db.where("locationMembership", { userId: "vol" })[0]!.deactivatedAt = new Date();
    const res = await server.call("POST", "/vol/reactivate", { id: "vol", role: "Volunteer" });
    expect(res.status).toBe(403);
  });
});

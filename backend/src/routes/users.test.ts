import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test";
import { createFakeDb, type FakeDb } from "../test/fakeDb.ts";
import { fakeRequireAuth, serveRouter } from "../test/routeHarness.ts";

let db: FakeDb = createFakeDb();
mock.module("../lib/prisma.ts", () => ({
  prisma: new Proxy({}, { get: (_t, prop) => (db.client as Record<PropertyKey, unknown>)[prop] }),
}));
mock.module("../middleware/requireAuth.ts", () => ({ requireAuth: fakeRequireAuth }));

// Record the links the route asks for instead of minting tokens and emailing.
let linksSent: { userId: string; kind: string }[] = [];
let emailWorks = true;
mock.module("../lib/passwordLinks.ts", () => ({
  hasPassword: async (userId: string) =>
    db.where("account", { userId, providerId: "credential" }).length > 0,
  sendPasswordLink: async (user: { id: string }, kind: string) => {
    linksSent.push({ userId: user.id, kind });
    return emailWorks;
  },
}));

const { default: router } = await import("./users.ts");
const server = await serveRouter("/api/users", router);
afterAll(() => server.close());

const admin = { id: "admin", role: "Admin" } as const;
const newUser = { name: "New Volunteer", email: "new@example.org", role: "Volunteer" };

beforeEach(() => {
  db = createFakeDb();
  linksSent = [];
  emailWorks = true;
  db.insert("user", {
    id: "admin",
    name: "Admin",
    email: "admin@example.org",
    role: "Admin",
    mustChangePassword: false,
  });
  db.insert("user", {
    id: "vol",
    name: "Volunteer",
    email: "vol@example.org",
    role: "Volunteer",
    mustChangePassword: false,
  });
  db.insert("account", { id: "acc-vol", userId: "vol", providerId: "credential", password: "x" });
  db.insert("session", { id: "s-vol", userId: "vol" });
});

describe("POST /api/users", () => {
  test("saves the user's categories", async () => {
    const res = await server.call("POST", "/", admin, {
      ...newUser,
      categories: ["Student", "Trainer", "Student"],
    });

    expect(res.status).toBe(201);
    expect(db.where("user", { email: newUser.email })[0]?.categories).toEqual([
      "Student",
      "Trainer",
    ]);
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

  test("a duplicate email is refused and no invite is sent", async () => {
    const res = await server.call("POST", "/", admin, { ...newUser, email: "vol@example.org" });

    expect(res.status).toBe(409);
    expect(linksSent).toHaveLength(0);
  });
});

describe("GET /api/users", () => {
  test("flags users who haven't set a password yet", async () => {
    const res = await server.call("GET", "/", admin);

    const byId = Object.fromEntries(
      (res.body.users as { id: string; invitePending: boolean }[]).map((u) => [
        u.id,
        u.invitePending,
      ]),
    );
    expect(byId).toEqual({ admin: true, vol: false });
  });
});

describe("PUT /api/users/:id", () => {
  const volunteerUpdate = { name: "Volunteer", email: "vol@example.org", role: "Volunteer" };

  test("replaces the user's categories", async () => {
    const res = await server.call("PUT", "/vol", admin, {
      ...volunteerUpdate,
      categories: ["Military", "Substitute"],
    });

    expect(res.status).toBe(200);
    expect(db.where("user", { id: "vol" })[0]?.categories).toEqual(["Military", "Substitute"]);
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
});

describe("POST /api/users/:id/password-link", () => {
  test("sends a reset link to a user who has a password", async () => {
    const res = await server.call("POST", "/vol/password-link", admin);

    expect(res.status).toBe(200);
    expect(res.body.kind).toBe("reset");
    expect(linksSent).toEqual([{ userId: "vol", kind: "reset" }]);
  });

  test("resends the invite to a user who never set one", async () => {
    db.insert("user", { id: "new", name: "New", email: "n@example.org", role: "Volunteer" });

    const res = await server.call("POST", "/new/password-link", admin);

    expect(res.body.kind).toBe("invite");
    expect(linksSent).toEqual([{ userId: "new", kind: "invite" }]);
  });

  test("reports a failed email", async () => {
    emailWorks = false;

    const res = await server.call("POST", "/vol/password-link", admin);

    expect(res.status).toBe(502);
  });

  test("is refused for a deactivated user", async () => {
    db.insert("user", {
      id: "gone",
      name: "Gone",
      email: "g@example.org",
      deactivatedAt: new Date(),
    });

    const res = await server.call("POST", "/gone/password-link", admin);

    expect(res.status).toBe(409);
    expect(linksSent).toHaveLength(0);
  });

  test("404s for an unknown user", async () => {
    const res = await server.call("POST", "/nobody/password-link", admin);

    expect(res.status).toBe(404);
  });

  test("is admin-only", async () => {
    const res = await server.call("POST", "/admin/password-link", { id: "vol", role: "Volunteer" });

    expect(res.status).toBe(403);
    expect(linksSent).toHaveLength(0);
  });
});

describe("PUT /api/users/:id on a deactivated user", () => {
  test("is refused until the user is reactivated", async () => {
    db.where("user", { id: "vol" })[0]!.deactivatedAt = new Date();

    const res = await server.call("PUT", "/vol", admin, {
      name: "Renamed",
      email: "vol@example.org",
      role: "Volunteer",
    });

    expect(res.status).toBe(409);
    expect(db.where("user", { id: "vol" })[0]?.name).toBe("Volunteer");
  });
});

describe("GET /api/users", () => {
  beforeEach(() => {
    db.insert("user", {
      id: "gone",
      name: "Gone",
      email: "gone@example.org",
      role: "Volunteer",
      deactivatedAt: new Date(),
    });
  });

  test("leaves deactivated users out by default", async () => {
    const res = await server.call("GET", "/", admin);

    expect(res.status).toBe(200);
    const ids = (res.body.users as { id: string }[]).map((u) => u.id);
    expect(ids).toEqual(expect.arrayContaining(["admin", "vol"]));
    expect(ids).not.toContain("gone");
  });

  test("includes them with ?includeInactive=true", async () => {
    const res = await server.call("GET", "/?includeInactive=true", admin);

    expect(res.status).toBe(200);
    const ids = (res.body.users as { id: string }[]).map((u) => u.id);
    expect(ids).toContain("gone");
  });

  test("is Admin-only", async () => {
    const res = await server.call("GET", "/", { id: "vol", role: "Volunteer" });
    expect(res.status).toBe(403);
  });
});

describe("POST /api/users/:id/deactivate", () => {
  test("sets deactivatedAt and signs the user out", async () => {
    const res = await server.call("POST", "/vol/deactivate", admin);

    expect(res.status).toBe(200);
    expect(db.where("user", { id: "vol" })[0]?.deactivatedAt).toBeInstanceOf(Date);
    expect(db.where("session", { userId: "vol" })).toHaveLength(0);
  });

  test("you can't deactivate yourself", async () => {
    const res = await server.call("POST", "/admin/deactivate", admin);
    expect(res.status).toBe(403);
    expect(db.where("user", { id: "admin" })[0]?.deactivatedAt ?? null).toBeNull();
  });

  test("returns 409 for a user who is already deactivated", async () => {
    db.where("user", { id: "vol" })[0]!.deactivatedAt = new Date();
    const res = await server.call("POST", "/vol/deactivate", admin);
    expect(res.status).toBe(409);
  });

  test("is Admin-only", async () => {
    const res = await server.call("POST", "/admin/deactivate", { id: "vol", role: "Volunteer" });
    expect(res.status).toBe(403);
  });
});

describe("POST /api/users/:id/reactivate", () => {
  test("clears deactivatedAt so the user can sign in again", async () => {
    db.where("user", { id: "vol" })[0]!.deactivatedAt = new Date();

    const res = await server.call("POST", "/vol/reactivate", admin);

    expect(res.status).toBe(200);
    expect(db.where("user", { id: "vol" })[0]?.deactivatedAt).toBeNull();
  });

  test("returns 409 for a user who isn't deactivated", async () => {
    const res = await server.call("POST", "/vol/reactivate", admin);
    expect(res.status).toBe(409);
  });

  test("returns 404 for an unknown user", async () => {
    const res = await server.call("POST", "/nobody/reactivate", admin);
    expect(res.status).toBe(404);
  });

  test("is Admin-only", async () => {
    db.where("user", { id: "vol" })[0]!.deactivatedAt = new Date();
    const res = await server.call("POST", "/vol/reactivate", { id: "vol", role: "Volunteer" });
    expect(res.status).toBe(403);
  });
});

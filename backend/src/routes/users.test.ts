import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test";
import { createFakeDb, type FakeDb } from "../test/fakeDb.ts";
import { fakeRequireAuth, serveRouter } from "../test/routeHarness.ts";

let db: FakeDb = createFakeDb();
mock.module("../lib/prisma.ts", () => ({
  prisma: new Proxy({}, { get: (_t, prop) => (db.client as Record<PropertyKey, unknown>)[prop] }),
}));
mock.module("../middleware/requireAuth.ts", () => ({ requireAuth: fakeRequireAuth }));

// The real helper is a no-op under `bun test`; stand in a controllable one.
let passwordCheck: (password: string) => Promise<void> = async () => {};
const realPasswords = { ...(await import("../lib/passwords.ts")) };
const { PasswordCheckError } = realPasswords;
mock.module("../lib/passwords.ts", () => ({
  ...realPasswords,
  assertPasswordNotCompromised: (password: string) => passwordCheck(password),
}));

const { default: router } = await import("./users.ts");
const server = await serveRouter("/api/users", router);
afterAll(() => server.close());

const admin = { id: "admin", role: "Admin" } as const;
const newUser = { name: "New Volunteer", email: "new@example.org", role: "Volunteer" };

beforeEach(() => {
  db = createFakeDb();
  passwordCheck = async () => {};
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
  test("the admin-chosen password is temporary: the new user must change it", async () => {
    const res = await server.call("POST", "/", admin, { ...newUser, password: "a-good-pass" });

    expect(res.status).toBe(201);
    const created = db.where("user", { email: newUser.email })[0];
    expect(created?.mustChangePassword).toBe(true);
    expect(db.where("account", { userId: created?.id })).toHaveLength(1);
  });

  test("a breached password is refused and no user is created", async () => {
    passwordCheck = async () => {
      throw new PasswordCheckError("breached", 400);
    };

    const res = await server.call("POST", "/", admin, { ...newUser, password: "password123" });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe("breached");
    expect(db.where("user", { email: newUser.email })).toHaveLength(0);
  });

  test("returns 503 when the breach check can't run", async () => {
    passwordCheck = async () => {
      throw new PasswordCheckError("unavailable", 503);
    };

    const res = await server.call("POST", "/", admin, { ...newUser, password: "a-good-pass" });

    expect(res.status).toBe(503);
  });

  test("rejects passwords over 128 characters", async () => {
    const res = await server.call("POST", "/", admin, { ...newUser, password: "a".repeat(129) });

    expect(res.status).toBe(400);
  });
});

describe("PUT /api/users/:id", () => {
  const volunteerUpdate = { name: "Volunteer", email: "vol@example.org", role: "Volunteer" };

  test("resetting someone else's password forces a change and ends their sessions", async () => {
    const res = await server.call("PUT", "/vol", admin, {
      ...volunteerUpdate,
      password: "a-new-pass",
    });

    expect(res.status).toBe(200);
    const vol = db.where("user", { id: "vol" })[0];
    expect(vol?.mustChangePassword).toBe(true);
    expect(db.where("account", { userId: "vol" })[0]?.password).not.toBe("x");
    expect(db.where("session", { userId: "vol" })).toHaveLength(0);
  });

  test("editing without a password leaves the flag alone", async () => {
    const res = await server.call("PUT", "/vol", admin, { ...volunteerUpdate, password: "" });

    expect(res.status).toBe(200);
    expect(db.where("user", { id: "vol" })[0]?.mustChangePassword).toBe(false);
  });

  test("an admin resetting their own password isn't forced to change it again", async () => {
    const res = await server.call("PUT", "/admin", admin, {
      name: "Admin",
      email: "admin@example.org",
      role: "Admin",
      password: "a-new-pass",
    });

    expect(res.status).toBe(200);
    expect(db.where("user", { id: "admin" })[0]?.mustChangePassword).toBe(false);
  });

  test("a breached password is refused and nothing changes", async () => {
    passwordCheck = async () => {
      throw new PasswordCheckError("breached", 400);
    };

    const res = await server.call("PUT", "/vol", admin, {
      ...volunteerUpdate,
      password: "password123",
    });

    expect(res.status).toBe(400);
    expect(db.where("user", { id: "vol" })[0]?.mustChangePassword).toBe(false);
    expect(db.where("account", { userId: "vol" })[0]?.password).toBe("x");
    expect(db.where("session", { userId: "vol" })).toHaveLength(1);
  });
});

describe("PUT /api/users/:id on a deleted user", () => {
  test("is refused until the user is restored", async () => {
    db.where("user", { id: "vol" })[0]!.deletedAt = new Date();

    const res = await server.call("PUT", "/vol", admin, {
      name: "Renamed",
      email: "vol@example.org",
      role: "Volunteer",
      password: "",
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
      deletedAt: new Date(),
    });
  });

  test("leaves deleted users out by default", async () => {
    const res = await server.call("GET", "/", admin);

    expect(res.status).toBe(200);
    const ids = (res.body.users as { id: string }[]).map((u) => u.id);
    expect(ids).toEqual(expect.arrayContaining(["admin", "vol"]));
    expect(ids).not.toContain("gone");
  });

  test("includes them with ?includeDeleted=true", async () => {
    const res = await server.call("GET", "/?includeDeleted=true", admin);

    expect(res.status).toBe(200);
    const ids = (res.body.users as { id: string }[]).map((u) => u.id);
    expect(ids).toContain("gone");
  });

  test("is Admin-only", async () => {
    const res = await server.call("GET", "/", { id: "vol", role: "Volunteer" });
    expect(res.status).toBe(403);
  });
});

describe("POST /api/users/:id/restore", () => {
  test("clears deletedAt so the user can sign in again", async () => {
    db.where("user", { id: "vol" })[0]!.deletedAt = new Date();

    const res = await server.call("POST", "/vol/restore", admin);

    expect(res.status).toBe(200);
    expect(db.where("user", { id: "vol" })[0]?.deletedAt).toBeNull();
  });

  test("returns 409 for a user who isn't deleted", async () => {
    const res = await server.call("POST", "/vol/restore", admin);
    expect(res.status).toBe(409);
  });

  test("returns 404 for an unknown user", async () => {
    const res = await server.call("POST", "/nobody/restore", admin);
    expect(res.status).toBe(404);
  });

  test("is Admin-only", async () => {
    db.where("user", { id: "vol" })[0]!.deletedAt = new Date();
    const res = await server.call("POST", "/vol/restore", { id: "vol", role: "Volunteer" });
    expect(res.status).toBe(403);
  });
});

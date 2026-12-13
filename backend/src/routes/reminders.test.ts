import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test";
import { createFakeDb, type FakeDb } from "../test/fakeDb.ts";
import { fakeAuthModule, fakeLocationModule, serveRouter } from "../test/routeHarness.ts";

let db: FakeDb = createFakeDb();
mock.module("../lib/prisma.ts", () => ({
  prisma: new Proxy({}, { get: (_t, prop) => (db.client as Record<PropertyKey, unknown>)[prop] }),
}));
mock.module("../middleware/requireAuth.ts", () => fakeAuthModule);
mock.module("../middleware/requireLocation.ts", () => fakeLocationModule);

const { default: router } = await import("./reminders.ts");
const server = await serveRouter("/api/reminders", router);
afterAll(() => server.close());

const admin = { id: "admin", role: "Admin" } as const;
const volunteer = { id: "vol", role: "Volunteer" } as const;

function seed() {
  return [
    db.insert("reminder", { text: "First", active: true, sortOrder: 1 }),
    db.insert("reminder", { text: "Hidden", active: false, sortOrder: 2 }),
    db.insert("reminder", { text: "Third", active: true, sortOrder: 3 }),
  ];
}

const texts = () =>
  [...db.rows("reminder")]
    .sort((a, b) => Number(a.sortOrder) - Number(b.sortOrder))
    .map((r) => r.text);

beforeEach(() => {
  db = createFakeDb();
});

describe("GET /api/reminders", () => {
  test("returns only active reminders, in order", async () => {
    seed();
    const res = await server.call("GET", "/", volunteer);
    expect(res.status).toBe(200);
    expect(res.body.reminders.map((r: { text: string }) => r.text)).toEqual(["First", "Third"]);
  });

  test("includes hidden ones for Admins who ask", async () => {
    seed();
    const res = await server.call("GET", "/?includeInactive=true", admin);
    expect(res.body.reminders).toHaveLength(3);
  });

  test("ignores includeInactive for Volunteers", async () => {
    seed();
    const res = await server.call("GET", "/?includeInactive=true", volunteer);
    expect(res.body.reminders).toHaveLength(2);
  });

  test("requires sign-in", async () => {
    expect((await server.call("GET", "/", null)).status).toBe(401);
  });
});

describe("writes", () => {
  test("Volunteers can't create, edit, move or delete", async () => {
    const [first] = seed();
    expect((await server.call("POST", "/", volunteer, { text: "x" })).status).toBe(403);
    expect((await server.call("PUT", `/${first!.id}`, volunteer, { text: "x" })).status).toBe(403);
    expect(
      (await server.call("POST", `/${first!.id}/move`, volunteer, { direction: "down" })).status,
    ).toBe(403);
    expect((await server.call("DELETE", `/${first!.id}`, volunteer)).status).toBe(403);
  });

  test("create trims the text and appends at the end", async () => {
    seed();
    const res = await server.call("POST", "/", admin, { text: "  Wash bowls  " });
    expect(res.status).toBe(201);
    expect(res.body.reminder).toMatchObject({ text: "Wash bowls", sortOrder: 4 });
  });

  test("create rejects empty text", async () => {
    const res = await server.call("POST", "/", admin, { text: "   " });
    expect(res.status).toBe(400);
  });

  test("update can hide a reminder", async () => {
    const [first] = seed();
    const res = await server.call("PUT", `/${first!.id}`, admin, { active: false });
    expect(res.status).toBe(200);
    expect(db.get("reminder", first!.id).active).toBe(false);
  });

  test("update of a missing reminder is 404", async () => {
    expect((await server.call("PUT", "/999", admin, { text: "x" })).status).toBe(404);
  });

  test("delete removes the reminder", async () => {
    const [first] = seed();
    expect((await server.call("DELETE", `/${first!.id}`, admin)).status).toBe(204);
    expect(db.rows("reminder")).toHaveLength(2);
  });
});

describe("POST /api/reminders/:id/move", () => {
  test("swaps with the neighbour, hidden ones included", async () => {
    const [, , third] = seed();
    await server.call("POST", `/${third!.id}/move`, admin, { direction: "up" });
    expect(texts()).toEqual(["First", "Third", "Hidden"]);
  });

  test("moving past either end does nothing", async () => {
    const [first, , third] = seed();
    expect(
      (await server.call("POST", `/${first!.id}/move`, admin, { direction: "up" })).status,
    ).toBe(204);
    await server.call("POST", `/${third!.id}/move`, admin, { direction: "down" });
    expect(texts()).toEqual(["First", "Hidden", "Third"]);
  });
});

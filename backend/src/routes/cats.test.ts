import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test";
import { createFakeDb, type FakeDb } from "../test/fakeDb.ts";
import { fakeRequireAuth, serveRouter } from "../test/routeHarness.ts";

// Every Prisma call goes to an in-memory fake that each test swaps out, and
// requireAuth reads the user from test headers — no database, no Better Auth.
let db: FakeDb = createFakeDb();
mock.module("../lib/prisma.ts", () => ({
  prisma: new Proxy({}, { get: (_t, prop) => (db.client as Record<PropertyKey, unknown>)[prop] }),
}));
mock.module("../middleware/requireAuth.ts", () => ({ requireAuth: fakeRequireAuth }));

const { default: router } = await import("./cats.ts");
const server = await serveRouter("/api/cats", router);
afterAll(() => server.close());

const admin = { id: "admin", role: "Admin" } as const;

beforeEach(() => {
  db = createFakeDb();
});

function seedCat() {
  const kennel = db.insert("kennel", { number: 3, state: "Occupied" });
  const cat = db.insert("cat", {
    name: "Collar Test",
    kennelId: kennel.id,
    groupId: null,
    active: true,
    status: "Available",
  });
  return { kennel, cat };
}

describe("DELETE /api/cats/:id", () => {
  test("removes the cat's own notifications and move requests, leaving other cards alone", async () => {
    const { kennel, cat } = seedCat();
    const arrival = db.insert("notification", { type: "NewArrival", catId: cat.id });
    const move = db.insert("notification", { type: "KennelMoveRequested", catId: cat.id });
    db.insert("kennelMoveRequest", {
      catId: cat.id,
      fromKennelId: kennel.id,
      toKennelId: kennel.id,
      notificationId: move.id,
    });
    const other = db.insert("notification", { type: "Manual", catId: null, title: "Keep me" });

    const res = await server.call("DELETE", `/${cat.id}`, admin);

    expect(res.status).toBe(200);
    expect(db.rows("cat")).toHaveLength(0);
    expect(db.rows("kennelMoveRequest")).toHaveLength(0);
    const left = db.rows("notification").map((n) => n.id);
    expect(left).not.toContain(arrival.id);
    expect(left).not.toContain(move.id);
    expect(left).toContain(other.id);
    // Its kennel is now empty and gets the usual Kennel Needs Reset card.
    expect(db.where("notification", { type: "KennelNeedsReset" })).toHaveLength(1);
  });

  test("a cat with a medical note counts as having history, so it can't be deleted", async () => {
    const { cat } = seedCat();
    db.insert("medicalNote", { catId: cat.id, note: "Sneezing" });

    const res = await server.call("DELETE", `/${cat.id}`, admin);

    expect(res.status).toBe(409);
    expect(res.body.error).toContain("shift reports");
    expect(db.rows("cat")).toHaveLength(1);
  });

  test("a cat named in an announcement checklist step can't be deleted", async () => {
    const { cat } = seedCat();
    db.insert("checklistAction", { catId: cat.id, actionType: "MoveCat", order: 1 });

    const res = await server.call("DELETE", `/${cat.id}`, admin);

    expect(res.status).toBe(409);
    expect(res.body.error).toContain("announcement checklists");
  });
});

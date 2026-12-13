import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test";
import { createFakeDb, type FakeDb } from "../test/fakeDb.ts";
import { fakeAuthModule, fakeLocationModule, serveRouter } from "../test/routeHarness.ts";

let db: FakeDb = createFakeDb();
mock.module("../lib/prisma.ts", () => ({
  prisma: new Proxy({}, { get: (_t, prop) => (db.client as Record<PropertyKey, unknown>)[prop] }),
}));
mock.module("../middleware/requireAuth.ts", () => fakeAuthModule);
mock.module("../middleware/requireLocation.ts", () => fakeLocationModule);

const { default: router } = await import("./kennels.ts");
const server = await serveRouter("/api/kennels", router);
afterAll(() => server.close());

const admin = { id: "admin", role: "Admin" } as const;

beforeEach(() => {
  db = createFakeDb();
});

describe("PUT /api/kennels/:id", () => {
  test("logs a state change by its on-screen name (Ready shows as Empty)", async () => {
    const kennel = db.insert("kennel", { number: 2, state: "Occupied", deletedAt: null });

    const res = await server.call("PUT", `/${kennel.id}`, admin, { number: 2, state: "Ready" });

    expect(res.status).toBe(200);
    expect(db.rows("activityLog").map((r) => r.description)).toEqual(["state: Occupied → Empty"]);
  });
});

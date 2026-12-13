import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test";
import { createFakeDb, type FakeDb } from "../test/fakeDb.ts";
import { fakeAuthModule, fakeLocationModule, serveRouter } from "../test/routeHarness.ts";

// Every Prisma call goes to an in-memory fake that each test swaps out, and
// requireAuth reads the user from test headers — no database, no Better Auth.
let db: FakeDb = createFakeDb();
mock.module("../lib/prisma.ts", () => ({
  prisma: new Proxy({}, { get: (_t, prop) => (db.client as Record<PropertyKey, unknown>)[prop] }),
}));
mock.module("../middleware/requireAuth.ts", () => fakeAuthModule);
mock.module("../middleware/requireLocation.ts", () => fakeLocationModule);

// Where the caller is an Admin, for transfers: location id → organization.
let adminAt: Record<number, number> = {};
mock.module("../lib/locationAccess.ts", () => ({
  resolveLocationAccess: async (_user: unknown, locationId: number) =>
    adminAt[locationId] === undefined
      ? null
      : { id: locationId, organizationId: adminAt[locationId], role: "Admin", via: "organization" },
}));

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
    kennelMatesId: null,
    active: true,
    status: "Available",
  });
  return { kennel, cat };
}

describe("DELETE /api/cats/:id", () => {
  test("is Admin-only", async () => {
    const { cat } = seedCat();

    const res = await server.call("DELETE", `/${cat.id}`, { id: "vol", role: "Volunteer" });

    expect(res.status).toBe(403);
    expect(db.where("cat", { id: cat.id })).toHaveLength(1);
  });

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

describe("assigning a cat to a kennel that's already occupied", () => {
  const newCat = {
    name: "Whiskers",
    sex: "Female",
    colorPattern: "Calico",
    dewormerStatus: "NotNeeded",
    needsProbiotic: false,
  };

  test("creating into an occupied kennel without confirming is a 409", async () => {
    const { kennel, cat: pepsi } = seedCat();

    const res = await server.call("POST", "/", admin, { ...newCat, kennelId: kennel.id });

    expect(res.status).toBe(409);
    expect(res.body.code).toBe("KENNEL_OCCUPIED");
    // (The fake db doesn't roll back the transaction's cat insert; Postgres does.)
    expect(pepsi.kennelMatesId).toBeNull();
    expect(db.rows("kennelMates")).toHaveLength(0);
  });

  test("creating with shareKennel makes the new cat a kennel mate", async () => {
    const { kennel, cat: pepsi } = seedCat();

    const res = await server.call("POST", "/", admin, {
      ...newCat,
      kennelId: kennel.id,
      shareKennel: true,
    });

    expect(res.status).toBe(201);
    const [kennelMates] = db.rows("kennelMates");
    expect(kennelMates).toMatchObject({ kennelId: kennel.id, bonded: false });
    expect(pepsi.kennelMatesId).toBe(kennelMates!.id);
    expect(db.get("cat", res.body.cat.id)).toMatchObject({
      kennelMatesId: kennelMates!.id,
      kennelId: null,
    });
  });

  test("moving a cat into an occupied kennel with shareKennel resets its old kennel", async () => {
    const { kennel } = seedCat();
    const oldKennel = db.insert("kennel", { number: 6, state: "Occupied" });
    const mover = db.insert("cat", {
      ...newCat,
      kennelId: oldKennel.id,
      kennelMatesId: null,
      active: true,
      status: "Available",
    });

    const res = await server.call("PUT", `/${mover.id}`, admin, {
      ...newCat,
      kennelId: kennel.id,
      shareKennel: true,
    });

    expect(res.status).toBe(200);
    expect(mover.kennelMatesId).not.toBeNull();
    expect(oldKennel.state).toBe("NeedsReset");
    expect(db.where("notification", { type: "KennelNeedsReset" })).toHaveLength(1);
  });
});

describe("PATCH /api/cats/:id/readmit", () => {
  const body = (kennelId: number) => ({
    kennelId,
    dewormerStatus: "NotNeeded",
    needsProbiotic: false,
  });

  function seedLeftCat() {
    const kennel = db.insert("kennel", { number: 4, state: "Ready" });
    const cat = db.insert("cat", {
      name: "Nehi",
      kennelId: null,
      kennelMatesId: null,
      active: false,
      status: "PickedUp",
      pickedUpById: "vol",
      pickedUpAt: new Date(),
    });
    return { kennel, cat };
  }

  test("is Admin-only", async () => {
    const { kennel, cat } = seedLeftCat();

    const res = await server.call(
      "PATCH",
      `/${cat.id}/readmit`,
      { id: "vol", role: "Volunteer" },
      body(kennel.id),
    );

    expect(res.status).toBe(403);
    expect(cat.active).toBe(false);
  });

  test("puts the cat back on the roster in the chosen kennel", async () => {
    const { kennel, cat } = seedLeftCat();

    const res = await server.call("PATCH", `/${cat.id}/readmit`, admin, body(kennel.id));

    expect(res.status).toBe(200);
    expect(cat).toMatchObject({
      active: true,
      status: "Available",
      kennelId: kennel.id,
      pickedUpById: null,
    });
    expect(db.where("notification", { catId: cat.id, type: "Readmitted" })).toHaveLength(1);
  });

  test("a cat still at PetSmart is a 409", async () => {
    const { kennel, cat } = seedCat();

    const res = await server.call("PATCH", `/${cat.id}/readmit`, admin, body(kennel.id));

    expect(res.status).toBe(409);
  });

  test("an occupied kennel without confirming is a 409 KENNEL_OCCUPIED", async () => {
    const { kennel } = seedCat();
    const { cat } = seedLeftCat();

    const res = await server.call("PATCH", `/${cat.id}/readmit`, admin, body(kennel.id));

    expect(res.status).toBe(409);
    expect(res.body.code).toBe("KENNEL_OCCUPIED");
  });

  test("an archived kennel is a 404", async () => {
    const { kennel, cat } = seedLeftCat();
    kennel.deletedAt = new Date();

    const res = await server.call("PATCH", `/${cat.id}/readmit`, admin, body(kennel.id));

    expect(res.status).toBe(404);
  });
});

describe("PATCH /api/cats/:id/undo-pickup", () => {
  function seedPickedUp() {
    const kennel = db.insert("kennel", { number: 4, state: "NeedsReset" });
    const cat = db.insert("cat", {
      name: "Whiskers",
      kennelId: null,
      kennelMatesId: null,
      active: false,
      status: "PickedUp",
      pickupAt: new Date("2026-12-05T17:00:00Z"),
      pickedUpById: "vol",
      pickedUpAt: new Date(),
    });
    db.insert("notification", {
      type: "PickedUp",
      catId: cat.id,
      kennelId: kennel.id,
      resolved: true,
    });
    db.insert("notification", { type: "KennelNeedsReset", kennelId: kennel.id });
    return { kennel, cat };
  }

  test("another Volunteer can't undo it", async () => {
    const { cat } = seedPickedUp();

    const res = await server.call("PATCH", `/${cat.id}/undo-pickup`, {
      id: "other",
      role: "Volunteer",
    });

    expect(res.status).toBe(403);
    expect(cat.status).toBe("PickedUp");
  });

  test("whoever confirmed it can undo it", async () => {
    const { cat, kennel } = seedPickedUp();

    const res = await server.call("PATCH", `/${cat.id}/undo-pickup`, {
      id: "vol",
      role: "Volunteer",
    });

    expect(res.status).toBe(200);
    expect(cat).toMatchObject({ status: "Adopted", active: true, kennelId: kennel.id });
  });

  test("an Admin can undo it", async () => {
    const { cat } = seedPickedUp();

    const res = await server.call("PATCH", `/${cat.id}/undo-pickup`, admin);

    expect(res.status).toBe(200);
  });

  test("a kennel reset since is a 409", async () => {
    const { cat, kennel } = seedPickedUp();
    kennel.state = "Ready";

    const res = await server.call("PATCH", `/${cat.id}/undo-pickup`, admin);

    expect(res.status).toBe(409);
    expect(res.body.error).toContain("reset");
  });
});

describe("PATCH /api/cats/:id/transfer", () => {
  beforeEach(() => {
    db.insert("location", { id: 1, organizationId: 1, name: "7 Corners", archivedAt: null });
    db.insert("location", { id: 2, organizationId: 1, name: "Fairfax", archivedAt: null });
    adminAt = { 1: 1, 2: 1 };
  });

  test("an Admin at both locations moves the cat into a kennel there", async () => {
    const { cat } = seedCat();
    const there = db.insert("kennel", {
      locationId: 2,
      number: 4,
      state: "Ready",
      deletedAt: null,
    });

    const res = await server.call("PATCH", `/${cat.id}/transfer`, admin, {
      toLocationId: 2,
      kennelId: there.id,
    });

    expect(res.status).toBe(200);
    expect(db.get("cat", cat.id)).toMatchObject({ locationId: 2, kennelId: there.id });
  });

  test("someone who isn't an Admin at the destination can't", async () => {
    adminAt = { 1: 1 };
    const { cat } = seedCat();
    const there = db.insert("kennel", {
      locationId: 2,
      number: 4,
      state: "Ready",
      deletedAt: null,
    });

    const res = await server.call("PATCH", `/${cat.id}/transfer`, admin, {
      toLocationId: 2,
      kennelId: there.id,
    });

    expect(res.status).toBe(404);
    expect(db.get("cat", cat.id).locationId).toBe(1);
  });

  test("the kennel must be the destination's", async () => {
    const { cat } = seedCat();
    const here = db.insert("kennel", { locationId: 1, number: 9, state: "Ready", deletedAt: null });

    const res = await server.call("PATCH", `/${cat.id}/transfer`, admin, {
      toLocationId: 2,
      kennelId: here.id,
    });

    expect(res.status).toBe(404);
  });

  test("a Volunteer can't move cats", async () => {
    const { cat } = seedCat();
    const res = await server.call(
      "PATCH",
      `/${cat.id}/transfer`,
      { id: "vol", role: "Volunteer" },
      {
        toLocationId: 2,
        kennelId: 1,
      },
    );
    expect(res.status).toBe(403);
  });

  test("transfer targets list the other locations with their kennels", async () => {
    db.insert("kennel", { locationId: 2, number: 1, state: "Ready", deletedAt: null });

    const res = await server.call("GET", "/transfer-targets", admin);

    expect(res.status).toBe(200);
    expect(res.body.locations).toEqual([
      { id: 2, name: "Fairfax", kennels: [expect.objectContaining({ number: 1, occupants: [] })] },
    ]);
  });
});

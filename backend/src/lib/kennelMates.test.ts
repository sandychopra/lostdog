import { beforeEach, describe, expect, test } from "bun:test";
import { KennelState } from "shared/constants/kennelState.ts";
import { NotificationType } from "shared/constants/notificationType.ts";
import { TaskState } from "shared/constants/taskState.ts";
import { createFakeDb, type FakeDb, type Row } from "../test/fakeDb.ts";
import { KennelOccupiedError, placeCatInKennel, removeCatFromKennelMates } from "./kennelMates.ts";

const ADMIN = "admin-1";

let db: FakeDb;
let kennel: Row;

beforeEach(() => {
  db = createFakeDb();
  kennel = db.insert("kennel", { number: 4, state: KennelState.Occupied });
});

function seedKennelMates(size: number, overrides: Partial<Row> = {}) {
  const kennelMates = db.insert("kennelMates", {
    kennelId: kennel.id,
    bonded: false,
    ...overrides,
  });
  const cats = Array.from({ length: size }, (_, i) =>
    db.insert("cat", {
      name: `Cat ${i}`,
      kennelMatesId: kennelMates.id,
      kennelId: null,
      active: true,
    }),
  );
  return { kennelMates, cats };
}

const remove = (catId: number, kennelMatesId: number, reason?: string) =>
  removeCatFromKennelMates(db.tx, { catId, kennelMatesId, actorId: ADMIN, reason });

describe("removeCatFromKennelMates", () => {
  test("leaving a group of three keeps the other two grouped in the kennel", async () => {
    const { kennelMates, cats } = seedKennelMates(3);

    const result = await remove(cats[0]!.id, kennelMates.id);

    expect(result).toEqual({ kennelMatesKennelId: kennel.id, catsLeftInKennel: 2 });
    expect(cats[0]).toMatchObject({ kennelMatesId: null, kennelId: null });
    expect(cats[1]).toMatchObject({ kennelMatesId: kennelMates.id, kennelId: null });
    expect(db.get("kennelMates", kennelMates.id).kennelId).toBe(kennel.id);
  });

  test("leaving a pair dissolves the group and the remaining cat takes the kennel", async () => {
    const { kennelMates, cats } = seedKennelMates(2);

    const result = await remove(cats[0]!.id, kennelMates.id);

    expect(result.catsLeftInKennel).toBe(1);
    expect(cats[1]).toMatchObject({ kennelMatesId: null, kennelId: kennel.id });
    expect(db.where("activityLog", { entityId: cats[1]!.id })).toEqual([
      expect.objectContaining({ description: `Kennel mates ${kennelMates.id} dissolved` }),
    ]);
  });

  test("a dissolved group with no history is deleted", async () => {
    const { kennelMates, cats } = seedKennelMates(2);

    await remove(cats[0]!.id, kennelMates.id);

    expect(db.where("kennelMates", { id: kennelMates.id })).toHaveLength(0);
  });

  test("a dissolved group with shift-report history is retired, not deleted", async () => {
    const { kennelMates, cats } = seedKennelMates(2);
    db.insert("catEntry", { kennelMatesId: kennelMates.id });

    await remove(cats[0]!.id, kennelMates.id);

    expect(db.get("kennelMates", kennelMates.id).kennelId).toBeNull();
  });

  test("the last cat leaving empties the kennel", async () => {
    const { kennelMates, cats } = seedKennelMates(1);

    const result = await remove(cats[0]!.id, kennelMates.id, "picked up");

    expect(result.catsLeftInKennel).toBe(0);
    expect(db.where("activityLog", { entityId: cats[0]!.id })[0]?.description).toBe(
      `Removed from kennel mates ${kennelMates.id} (picked up)`,
    );
  });

  test("dissolving a group cancels its open move requests and resolves their notifications", async () => {
    const { kennelMates, cats } = seedKennelMates(2);
    const notification = db.insert("notification", { type: NotificationType.KennelMoveRequested });
    const move = db.insert("kennelMoveRequest", {
      kennelMatesId: kennelMates.id,
      state: TaskState.Open,
      notificationId: notification.id,
    });

    await remove(cats[0]!.id, kennelMates.id);

    expect(move.state).toBe(TaskState.Cancelled);
    expect(notification).toMatchObject({ resolved: true, resolvedById: ADMIN });
    // The cancelled request is history, so the group is retired rather than deleted.
    expect(db.get("kennelMates", kennelMates.id).kennelId).toBeNull();
  });

  test("a resized group keeps its open move requests", async () => {
    const { kennelMates, cats } = seedKennelMates(3);
    const move = db.insert("kennelMoveRequest", {
      kennelMatesId: kennelMates.id,
      state: TaskState.Open,
    });

    await remove(cats[0]!.id, kennelMates.id);

    expect(move.state).toBe(TaskState.Open);
  });

  // Regression: retireKennelMates used to keep bonded=true on a retired pair.
  test("a bonded pair that dissolves loses the bonded flag", async () => {
    const { kennelMates, cats } = seedKennelMates(2, { bonded: true });
    db.insert("catEntry", { kennelMatesId: kennelMates.id });

    await remove(cats[0]!.id, kennelMates.id);

    expect(db.get("kennelMates", kennelMates.id).bonded).toBe(false);
  });
});

describe("placeCatInKennel", () => {
  const place = (
    catId: number,
    kennelId: number,
    opts: { shareKennel?: boolean; bonded?: boolean } = {},
  ) => placeCatInKennel(db.tx, { catId, kennelId, actorId: ADMIN, ...opts });

  function seedCat(name: string, kennelId: number | null = null) {
    return db.insert("cat", { name, kennelId, kennelMatesId: null, active: true });
  }

  test("an empty kennel just takes the cat", async () => {
    const empty = db.insert("kennel", { number: 7, state: KennelState.Ready });
    const cat = seedCat("Whiskers");

    await place(cat.id, empty.id);

    expect(cat).toMatchObject({ kennelId: empty.id, kennelMatesId: null });
    expect(db.rows("kennelMates")).toHaveLength(0);
  });

  test("an occupied kennel throws unless sharing was confirmed", async () => {
    const pepsi = seedCat("Pepsi", kennel.id);
    const cat = seedCat("Whiskers");

    await expect(place(cat.id, kennel.id)).rejects.toBeInstanceOf(KennelOccupiedError);
    expect(cat.kennelId).toBeNull();
    expect(pepsi.kennelMatesId).toBeNull();
  });

  test("sharing with an individual cat makes them kennel mates, bonded if asked", async () => {
    const pepsi = seedCat("Pepsi", kennel.id);
    const cat = seedCat("Whiskers");

    await place(cat.id, kennel.id, { shareKennel: true, bonded: true });

    const [kennelMates] = db.rows("kennelMates");
    expect(kennelMates).toMatchObject({ kennelId: kennel.id, bonded: true });
    expect(pepsi).toMatchObject({ kennelMatesId: kennelMates!.id, kennelId: null });
    expect(cat).toMatchObject({ kennelMatesId: kennelMates!.id, kennelId: null });
    expect(db.where("activityLog", { entityType: "Cat" })).toHaveLength(2);
  });

  test("sharing with kennel mates joins their group and clears bonded", async () => {
    const { kennelMates } = seedKennelMates(2, { bonded: true });
    const cat = seedCat("Whiskers");

    await place(cat.id, kennel.id, { shareKennel: true, bonded: true });

    expect(cat).toMatchObject({ kennelMatesId: kennelMates.id, kennelId: null });
    expect(kennelMates.bonded).toBe(false);
    expect(db.rows("kennelMates")).toHaveLength(1);
  });

  test("locks the kennel so concurrent saves can't both see it empty", async () => {
    const cat = seedCat("Whiskers");
    await place(cat.id, kennel.id);
    expect(db.rawCalls[0]?.sql).toContain("pg_advisory_xact_lock");
  });
});

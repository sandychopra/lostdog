import { beforeEach, describe, expect, test } from "bun:test";
import { CatStatus } from "shared/constants/catStatus.ts";
import { KennelState } from "shared/constants/kennelState.ts";
import { NotificationType } from "shared/constants/notificationType.ts";
import { SignAction } from "shared/constants/signAction.ts";
import { TaskState } from "shared/constants/taskState.ts";
import { DewormerStatus } from "shared/constants/dewormerStatus.ts";
import { createFakeDb, type FakeDb, type Row } from "../test/fakeDb.ts";
import {
  changeCatStatus,
  completeSignTask,
  InvalidTransferError,
  transferCat,
} from "./catStatus.ts";

const ADMIN = "admin-1";
let db: FakeDb;
let fromKennel: Row;
let toKennel: Row;

// Locations 1 and 2 belong to organization 1; location 3 to another one.
beforeEach(() => {
  db = createFakeDb();
  db.insert("location", { id: 1, organizationId: 1, name: "7 Corners" });
  db.insert("location", { id: 2, organizationId: 1, name: "Fairfax" });
  db.insert("location", { id: 3, organizationId: 9, name: "Springfield" });
  fromKennel = db.insert("kennel", { locationId: 1, number: 3, state: KennelState.Occupied });
  toKennel = db.insert("kennel", { locationId: 2, number: 1, state: KennelState.Ready });
});

function seedCat(overrides: Partial<Row> = {}): Row {
  return db.insert("cat", {
    locationId: 1,
    name: "Pepsi",
    status: CatStatus.Available,
    kennelId: fromKennel.id,
    kennelMatesId: null,
    litterId: null,
    active: true,
    dewormerStatus: DewormerStatus.NotNeeded,
    dewormerDueDate: null,
    needsProbiotic: false,
    ...overrides,
  });
}

const move = (catId: number, overrides: Partial<Parameters<typeof transferCat>[1]> = {}) =>
  transferCat(db.tx, {
    catId,
    toLocationId: 2,
    kennelId: toKennel.id,
    actorId: ADMIN,
    ...overrides,
  });

describe("transferCat", () => {
  test("the same cat moves into the new kennel, leaving its old one to reset", async () => {
    const cat = seedCat({ litterId: 7 });

    await move(cat.id, { note: "Closer to the adopter" });

    expect(db.get("cat", cat.id)).toMatchObject({
      locationId: 2,
      kennelId: toKennel.id,
      litterId: null,
      active: true,
    });
    expect(db.get("kennel", fromKennel.id).state).toBe(KennelState.NeedsReset);
    expect(db.get("kennel", toKennel.id).state).toBe(KennelState.Occupied);
    expect(db.rows("catTransfer")).toEqual([
      expect.objectContaining({
        catId: cat.id,
        fromLocationId: 1,
        toLocationId: 2,
        transferredById: ADMIN,
        note: "Closer to the adopter",
      }),
    ]);
  });

  test("each location gets its own card", async () => {
    const cat = seedCat();

    await move(cat.id);

    const out = db.where("notification", { type: NotificationType.TransferredOut })[0];
    const into = db.where("notification", { type: NotificationType.TransferredIn })[0];
    expect(out).toMatchObject({ locationId: 1, message: "Moved to Fairfax", resolved: true });
    expect(into).toMatchObject({
      locationId: 2,
      message: "Moved here from 7 Corners",
      resolved: true,
    });
    // The old kennel's reset is the old location's job.
    expect(
      db.where("notification", { type: NotificationType.KennelNeedsReset })[0]?.locationId,
    ).toBe(1);
  });

  test("open work about the cat closes at the old location and reminders reopen at the new one", async () => {
    const cat = seedCat({ needsProbiotic: true });
    db.insert("notification", {
      locationId: 1,
      type: NotificationType.ProbioticNeeded,
      catId: cat.id,
      resolved: false,
    });

    await move(cat.id);

    const probiotic = db.where("notification", { type: NotificationType.ProbioticNeeded });
    expect(probiotic.map((n) => [n.locationId, n.resolved])).toEqual([
      [1, true],
      [2, false],
    ]);
  });

  test("a sign still up at the old kennel gets a remove task there", async () => {
    const cat = seedCat();
    await changeCatStatus(db.tx, {
      catId: cat.id,
      targetStatus: CatStatus.PendingAdoption,
      actorId: ADMIN,
    });
    const post = db.where("signTask", { catId: cat.id, state: TaskState.Open })[0]!;
    await completeSignTask(db.tx, { signTaskId: post.id, actorId: ADMIN });
    await changeCatStatus(db.tx, {
      catId: cat.id,
      targetStatus: CatStatus.Available,
      actorId: ADMIN,
    });
    // Back Available left a remove task; it's still undone when the cat moves.

    await move(cat.id);

    const open = db.where("signTask", {
      catId: cat.id,
      action: SignAction.RemovePending,
      state: TaskState.Open,
    });
    expect(open).toHaveLength(1);
    expect(open[0]?.locationId).toBe(1);
    expect(open[0]?.kennelId).toBe(fromKennel.id);
  });

  test("only an Available cat moves", async () => {
    const cat = seedCat({ status: CatStatus.PendingAdoption });
    await expect(move(cat.id)).rejects.toThrow(InvalidTransferError);
    expect(db.get("cat", cat.id).locationId).toBe(1);
  });

  test("a cat that has left can't move", async () => {
    const cat = seedCat({ active: false, kennelId: null });
    await expect(move(cat.id)).rejects.toThrow(InvalidTransferError);
  });

  test("never to another organization's location", async () => {
    const cat = seedCat();
    const theirs = db.insert("kennel", { locationId: 3, number: 1, state: KennelState.Ready });
    await expect(move(cat.id, { toLocationId: 3, kennelId: theirs.id })).rejects.toThrow(
      InvalidTransferError,
    );
  });

  test("a kennel mate leaves the others behind without a reset", async () => {
    const mates = db.insert("kennelMates", {
      locationId: 1,
      kennelId: fromKennel.id,
      bonded: false,
    });
    const cat = seedCat({ kennelId: null, kennelMatesId: mates.id });
    seedCat({ name: "Sprite", kennelId: null, kennelMatesId: mates.id });
    seedCat({ name: "Nehi", kennelId: null, kennelMatesId: mates.id });

    await move(cat.id);

    expect(db.get("cat", cat.id).kennelMatesId).toBeNull();
    expect(db.where("cat", { kennelMatesId: mates.id })).toHaveLength(2);
    expect(db.get("kennel", fromKennel.id).state).toBe(KennelState.Occupied);
  });
});

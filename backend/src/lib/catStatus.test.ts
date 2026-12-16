import { beforeEach, describe, expect, test } from "bun:test";
import { CatStatus } from "shared/constants/catStatus.ts";
import { KennelState } from "shared/constants/kennelState.ts";
import { NotificationType } from "shared/constants/notificationType.ts";
import { SignAction } from "shared/constants/signAction.ts";
import { TaskState } from "shared/constants/taskState.ts";
import { DewormerStatus } from "shared/constants/dewormerStatus.ts";
import type { CreateCatInput } from "shared/schemas/cats.ts";
import { createFakeDb, type FakeDb, type Row } from "../test/fakeDb.ts";
import { KennelOccupiedError } from "./kennelMates.ts";
import {
  changeCatStatus,
  completeSignTask,
  confirmPickup,
  createCatWithArrivalNotification,
  InvalidCatStatusTransitionError,
  InvalidPickupError,
  InvalidReadmitError,
  PickupUndoConflictError,
  readmitCat,
  returnCatToPartner,
  SignTaskConflictError,
  uncompleteSignTask,
  undoPickup,
} from "./catStatus.ts";
import { completeKennelReset } from "./kennelResets.ts";

const ADMIN = "admin-1";
const VOLUNTEER = "volunteer-1";

let db: FakeDb;
let kennel: Row;

function seedCat(overrides: Partial<Row> = {}): Row {
  return db.insert("cat", {
    name: "Pepsi",
    status: CatStatus.Available,
    kennelId: kennel.id,
    kennelMatesId: null,
    pickupAt: null,
    active: true,
    dewormerStatus: DewormerStatus.NotNeeded,
    dewormerDueDate: null,
    needsProbiotic: false,
    ...overrides,
  });
}

const signTasks = (catId: number) => db.where("signTask", { catId });
const openNotifications = (catId: number) => db.where("notification", { catId, resolved: false });
const activity = (entityType: string, entityId: number) =>
  db.where("activityLog", { entityType, entityId });

// Drives a cat through a status change and checks off the sign task it created.
async function changeAndPostSign(catId: number, target: CatStatus) {
  await changeCatStatus(db.tx, { catId, targetStatus: target, actorId: ADMIN });
  const task = db.where("signTask", { catId, state: TaskState.Open }).at(-1)!;
  await completeSignTask(db.tx, { signTaskId: task.id, actorId: VOLUNTEER });
  return task;
}

const openRemoveTasks = (catId: number, action: SignAction) =>
  db.where("signTask", { catId, action, state: TaskState.Open });

// Pending sign posted, then Adopted — but the Adopted sign never went up, so the
// Pending sign is still physically on the kennel.
async function pendingPostedThenAdoptedUnposted(catId: number) {
  await changeAndPostSign(catId, CatStatus.PendingAdoption);
  await changeCatStatus(db.tx, { catId, targetStatus: CatStatus.Adopted, actorId: ADMIN });
}

beforeEach(() => {
  db = createFakeDb();
  db.insert("organization", { id: 1, name: "Lost Dog", partnerRescueName: "RCC" });
  db.insert("location", { id: 1, organizationId: 1, name: "7 Corners" });
  kennel = db.insert("kennel", { number: 3, state: KennelState.Occupied });
});

describe("changeCatStatus — entering an adoption status", () => {
  test("available → pending adoption posts a Pending notification and an open Post Pending sign task", async () => {
    const cat = seedCat();
    const pickupAt = new Date("2026-12-05T17:00:00Z");

    await changeCatStatus(db.tx, {
      catId: cat.id,
      targetStatus: CatStatus.PendingAdoption,
      pickupAt,
      actorId: ADMIN,
    });

    const [notification] = openNotifications(cat.id);
    expect(notification?.type).toBe(NotificationType.PendingAdoption);
    expect(signTasks(cat.id)).toEqual([
      expect.objectContaining({
        action: SignAction.PostPending,
        kennelId: kennel.id,
        notificationId: notification!.id,
        state: TaskState.Open,
      }),
    ]);
    expect(cat.status).toBe(CatStatus.PendingAdoption);
    // Only an Adopted cat has a pickup time.
    expect(cat.pickupAt).toBeNull();
  });

  test("available → adopted (fast track) posts only the Adopted sign task", async () => {
    const cat = seedCat();

    await changeCatStatus(db.tx, {
      catId: cat.id,
      targetStatus: CatStatus.Adopted,
      actorId: ADMIN,
    });

    expect(signTasks(cat.id).map((t) => t.action)).toEqual([SignAction.PostAdopted]);
    expect(openNotifications(cat.id).map((n) => n.type)).toEqual([NotificationType.Adopted]);
  });

  test("a grouped cat's sign task targets its group's kennel", async () => {
    const kennelMatesKennel = db.insert("kennel", { number: 7, state: KennelState.Occupied });
    const kennelMates = db.insert("kennelMates", { kennelId: kennelMatesKennel.id });
    const cat = seedCat({ kennelId: null, kennelMatesId: kennelMates.id });

    await changeCatStatus(db.tx, {
      catId: cat.id,
      targetStatus: CatStatus.PendingAdoption,
      actorId: ADMIN,
    });

    expect(signTasks(cat.id)[0]?.kennelId).toBe(kennelMatesKennel.id);
  });

  test("a cat with no kennel gets the notification but no sign task", async () => {
    const cat = seedCat({ kennelId: null });

    await changeCatStatus(db.tx, {
      catId: cat.id,
      targetStatus: CatStatus.Adopted,
      actorId: ADMIN,
    });

    expect(openNotifications(cat.id)).toHaveLength(1);
    expect(signTasks(cat.id)).toHaveLength(0);
  });

  test("pending → adopted cancels the unposted Pending sign task and closes the Pending notification", async () => {
    const cat = seedCat();
    await changeCatStatus(db.tx, {
      catId: cat.id,
      targetStatus: CatStatus.PendingAdoption,
      actorId: ADMIN,
    });

    await changeCatStatus(db.tx, {
      catId: cat.id,
      targetStatus: CatStatus.Adopted,
      actorId: ADMIN,
    });

    expect(signTasks(cat.id).map((t) => [t.action, t.state])).toEqual([
      [SignAction.PostPending, TaskState.Cancelled],
      [SignAction.PostAdopted, TaskState.Open],
    ]);
    expect(openNotifications(cat.id).map((n) => n.type)).toEqual([NotificationType.Adopted]);
  });

  test("an Adopted notification stays open until pickup even after its sign is posted", async () => {
    const cat = seedCat();
    await changeAndPostSign(cat.id, CatStatus.Adopted);

    expect(openNotifications(cat.id).map((n) => n.type)).toEqual([NotificationType.Adopted]);
  });

  test("pending adoption for a cat with no kennel has no sign to post, so it's created closed", async () => {
    const cat = seedCat({ kennelId: null });

    await changeCatStatus(db.tx, {
      catId: cat.id,
      targetStatus: CatStatus.PendingAdoption,
      actorId: ADMIN,
    });

    expect(db.where("notification", { catId: cat.id })).toEqual([
      expect.objectContaining({
        type: NotificationType.PendingAdoption,
        resolved: true,
        resolvedById: ADMIN,
      }),
    ]);
  });

  test("every status change writes an activity log row for the cat", async () => {
    const cat = seedCat();

    await changeCatStatus(db.tx, {
      catId: cat.id,
      targetStatus: CatStatus.Adopted,
      actorId: ADMIN,
    });

    expect(activity("Cat", cat.id)).toEqual([
      expect.objectContaining({
        actorId: ADMIN,
        description: "Status changed from Available to Adopted",
      }),
    ]);
  });
});

describe("changeCatStatus — fallthrough to available", () => {
  test("pending → available after the Pending sign went up creates a Remove Pending task on a Back Available notification", async () => {
    const cat = seedCat({ pickupAt: new Date("2026-12-05T17:00:00Z") });
    await changeAndPostSign(cat.id, CatStatus.PendingAdoption);

    await changeCatStatus(db.tx, {
      catId: cat.id,
      targetStatus: CatStatus.Available,
      actorId: ADMIN,
    });

    const open = openNotifications(cat.id);
    expect(open.map((n) => n.type)).toEqual([NotificationType.BackAvailable]);
    const removeTask = db.where("signTask", { catId: cat.id, action: SignAction.RemovePending });
    expect(removeTask).toEqual([
      expect.objectContaining({ state: TaskState.Open, notificationId: open[0]!.id }),
    ]);
    expect(cat.status).toBe(CatStatus.Available);
    expect(cat.pickupAt).toBeNull();
  });

  // Regression: only the Adopted sign used to be checked, leaving the Pending sign up with no task.
  test("adopted → available while the Pending sign is still up creates a Remove Pending task", async () => {
    const cat = seedCat();
    await pendingPostedThenAdoptedUnposted(cat.id);

    await changeCatStatus(db.tx, {
      catId: cat.id,
      targetStatus: CatStatus.Available,
      actorId: ADMIN,
    });

    const backAvailable = db.where("notification", {
      catId: cat.id,
      type: NotificationType.BackAvailable,
    })[0]!;
    expect(openRemoveTasks(cat.id, SignAction.RemovePending)).toEqual([
      expect.objectContaining({ notificationId: backAvailable.id }),
    ]);
    expect(openRemoveTasks(cat.id, SignAction.RemoveAdopted)).toHaveLength(0);
  });

  test("a Remove Pending task cancelled by a re-pend is re-created on the next fallthrough", async () => {
    const cat = seedCat();
    await changeAndPostSign(cat.id, CatStatus.PendingAdoption);
    await changeCatStatus(db.tx, {
      catId: cat.id,
      targetStatus: CatStatus.Available,
      actorId: ADMIN,
    });
    // Back to Pending before anyone took the sign down: the remove task is cancelled.
    await changeCatStatus(db.tx, {
      catId: cat.id,
      targetStatus: CatStatus.PendingAdoption,
      actorId: ADMIN,
    });

    await changeCatStatus(db.tx, {
      catId: cat.id,
      targetStatus: CatStatus.Available,
      actorId: ADMIN,
    });

    expect(openRemoveTasks(cat.id, SignAction.RemovePending)).toHaveLength(1);
  });

  test("no remove-sign task once the sign has already been taken down", async () => {
    const cat = seedCat();
    await changeAndPostSign(cat.id, CatStatus.PendingAdoption);
    await changeAndPostSign(cat.id, CatStatus.Available); // completes the Remove Pending task
    await changeCatStatus(db.tx, {
      catId: cat.id,
      targetStatus: CatStatus.PendingAdoption,
      actorId: ADMIN,
    });

    await changeCatStatus(db.tx, {
      catId: cat.id,
      targetStatus: CatStatus.Available,
      actorId: ADMIN,
    });

    expect(db.where("signTask", { catId: cat.id, state: TaskState.Open })).toHaveLength(0);
  });

  test("pending → available before the Pending sign went up just cancels the task", async () => {
    const cat = seedCat();
    await changeCatStatus(db.tx, {
      catId: cat.id,
      targetStatus: CatStatus.PendingAdoption,
      actorId: ADMIN,
    });

    await changeCatStatus(db.tx, {
      catId: cat.id,
      targetStatus: CatStatus.Available,
      actorId: ADMIN,
    });

    expect(signTasks(cat.id).map((t) => [t.action, t.state])).toEqual([
      [SignAction.PostPending, TaskState.Cancelled],
    ]);
  });

  test("adopted → available after the Adopted sign went up creates a Remove Adopted task", async () => {
    const cat = seedCat();
    await changeAndPostSign(cat.id, CatStatus.Adopted);

    await changeCatStatus(db.tx, {
      catId: cat.id,
      targetStatus: CatStatus.Available,
      actorId: ADMIN,
    });

    expect(
      db.where("signTask", {
        catId: cat.id,
        action: SignAction.RemoveAdopted,
        state: TaskState.Open,
      }),
    ).toHaveLength(1);
  });

  test("falling through from adopted with no sign up closes every status notification, Back Available included", async () => {
    const cat = seedCat();
    await changeCatStatus(db.tx, {
      catId: cat.id,
      targetStatus: CatStatus.PendingAdoption,
      actorId: ADMIN,
    });
    await changeCatStatus(db.tx, {
      catId: cat.id,
      targetStatus: CatStatus.Adopted,
      actorId: ADMIN,
    });

    await changeCatStatus(db.tx, {
      catId: cat.id,
      targetStatus: CatStatus.Available,
      actorId: ADMIN,
    });

    const resolved = db.where("notification", { catId: cat.id, resolved: true });
    expect(resolved.map((n) => n.type).sort()).toEqual(
      [
        NotificationType.Adopted,
        NotificationType.BackAvailable,
        NotificationType.PendingAdoption,
      ].sort(),
    );
    expect(resolved.every((n) => n.resolvedById === ADMIN)).toBe(true);
  });

  test("a fallthrough leaves the cat's New Arrival notification open", async () => {
    const cat = seedCat();
    db.insert("notification", { type: NotificationType.NewArrival, catId: cat.id });
    await changeCatStatus(db.tx, {
      catId: cat.id,
      targetStatus: CatStatus.Adopted,
      actorId: ADMIN,
    });

    await changeCatStatus(db.tx, {
      catId: cat.id,
      targetStatus: CatStatus.Available,
      actorId: ADMIN,
    });

    expect(openNotifications(cat.id).map((n) => n.type)).toContain(NotificationType.NewArrival);
  });
});

describe("changeCatStatus — illegal and no-op transitions", () => {
  test.each([
    [CatStatus.Adopted, CatStatus.PendingAdoption],
    [CatStatus.Available, CatStatus.Available],
    [CatStatus.PendingAdoption, CatStatus.PendingAdoption],
    [CatStatus.PickedUp, CatStatus.Available],
    [CatStatus.PickedUp, CatStatus.Adopted],
    // Picked Up goes through confirmPickup, never changeCatStatus.
    [CatStatus.Adopted, CatStatus.PickedUp],
    [CatStatus.Available, CatStatus.PickedUp],
  ] as const)("rejects %s → %s without side effects", async (from, to) => {
    const cat = seedCat({ status: from });

    await expect(
      changeCatStatus(db.tx, { catId: cat.id, targetStatus: to, actorId: ADMIN }),
    ).rejects.toBeInstanceOf(InvalidCatStatusTransitionError);

    expect(cat.status).toBe(from);
    expect(db.rows("notification")).toHaveLength(0);
    expect(db.rows("signTask")).toHaveLength(0);
    expect(db.rows("activityLog")).toHaveLength(0);
  });

  test("a same-status change while adopted only reschedules the pickup", async () => {
    const cat = seedCat({ status: CatStatus.Adopted, pickupAt: new Date("2026-12-05T17:00:00Z") });
    const later = new Date("2026-12-07T17:00:00Z");

    await changeCatStatus(db.tx, {
      catId: cat.id,
      targetStatus: CatStatus.Adopted,
      pickupAt: later,
      actorId: ADMIN,
    });

    expect(cat.pickupAt).toEqual(later);
    expect(db.rows("notification")).toHaveLength(0);
    expect(db.rows("signTask")).toHaveLength(0);
    expect(activity("Cat", cat.id).map((a) => a.description)).toEqual(["Pickup time rescheduled"]);
  });

  test("a same-status change without a pickup time keeps the scheduled one", async () => {
    const scheduled = new Date("2026-12-05T17:00:00Z");
    const cat = seedCat({ status: CatStatus.Adopted, pickupAt: scheduled });

    await changeCatStatus(db.tx, {
      catId: cat.id,
      targetStatus: CatStatus.Adopted,
      actorId: ADMIN,
    });

    expect(cat.pickupAt).toEqual(scheduled);
  });

  // Regression: an explicit null used to be treated as "not provided".
  test("a same-status change with pickupAt null clears the scheduled pickup", async () => {
    const cat = seedCat({ status: CatStatus.Adopted, pickupAt: new Date("2026-12-05T17:00:00Z") });

    await changeCatStatus(db.tx, {
      catId: cat.id,
      targetStatus: CatStatus.Adopted,
      pickupAt: null,
      actorId: ADMIN,
    });

    expect(cat.pickupAt).toBeNull();
  });
});

describe("confirmPickup", () => {
  test("rejects a cat that isn't adopted", async () => {
    const cat = seedCat({ status: CatStatus.PendingAdoption, pickupAt: new Date() });

    await expect(
      confirmPickup(db.tx, { catId: cat.id, actorId: VOLUNTEER }),
    ).rejects.toBeInstanceOf(InvalidPickupError);
  });

  test("rejects an adopted cat with no scheduled pickup", async () => {
    const cat = seedCat({ status: CatStatus.Adopted, pickupAt: null });

    await expect(
      confirmPickup(db.tx, { catId: cat.id, actorId: VOLUNTEER }),
    ).rejects.toBeInstanceOf(InvalidPickupError);
  });

  test("a solo cat leaves the roster, its kennel needs a reset, and every open item about it closes", async () => {
    const cat = seedCat();
    db.insert("notification", { type: NotificationType.NewArrival, catId: cat.id });
    db.insert("notification", { type: NotificationType.DewormerDue, catId: cat.id });
    await changeCatStatus(db.tx, {
      catId: cat.id,
      targetStatus: CatStatus.Adopted,
      pickupAt: new Date("2026-12-05T17:00:00Z"),
      actorId: ADMIN,
    });
    const move = db.insert("kennelMoveRequest", {
      catId: cat.id,
      fromKennelId: kennel.id,
      toKennelId: 99,
      state: TaskState.Open,
    });

    await confirmPickup(db.tx, { catId: cat.id, actorId: VOLUNTEER });

    expect(cat).toMatchObject({
      status: CatStatus.PickedUp,
      active: false,
      kennelId: null,
      kennelMatesId: null,
      pickedUpById: VOLUNTEER,
    });
    expect(cat.pickedUpAt).toBeInstanceOf(Date);
    // Nothing left to do on the PickedUp card (the kennel reset covers the
    // sign), so it's created closed.
    expect(openNotifications(cat.id)).toEqual([]);
    expect(db.where("notification", { catId: cat.id, type: NotificationType.PickedUp })).toEqual([
      expect.objectContaining({ resolved: true, resolvedById: VOLUNTEER }),
    ]);
    expect(move.state).toBe(TaskState.Cancelled);
    expect(signTasks(cat.id).every((t) => t.state !== TaskState.Open)).toBe(true);
    expect(kennel.state).toBe(KennelState.NeedsReset);
    expect(
      db.where("notification", { type: NotificationType.KennelNeedsReset, kennelId: kennel.id }),
    ).toHaveLength(1);
  });

  test("a cat leaving a group of three leaves no kennel reset but a Remove Adopted task if the sign went up", async () => {
    const kennelMates = db.insert("kennelMates", { kennelId: kennel.id });
    const cat = seedCat({ kennelId: null, kennelMatesId: kennelMates.id });
    seedCat({ name: "Sprite", kennelId: null, kennelMatesId: kennelMates.id });
    seedCat({ name: "Nehi", kennelId: null, kennelMatesId: kennelMates.id });
    await changeAndPostSign(cat.id, CatStatus.Adopted);
    cat.pickupAt = new Date("2026-12-05T17:00:00Z");

    await confirmPickup(db.tx, { catId: cat.id, actorId: VOLUNTEER });

    expect(kennel.state).toBe(KennelState.Occupied);
    expect(db.where("notification", { type: NotificationType.KennelNeedsReset })).toHaveLength(0);
    const pickedUp = db.where("notification", {
      catId: cat.id,
      type: NotificationType.PickedUp,
    })[0]!;
    expect(
      db.where("signTask", {
        catId: cat.id,
        action: SignAction.RemoveAdopted,
        state: TaskState.Open,
      }),
    ).toEqual([expect.objectContaining({ notificationId: pickedUp.id, kennelId: kennel.id })]);
  });

  test("a cat leaving a group before the Adopted sign went up creates no remove-sign task", async () => {
    const kennelMates = db.insert("kennelMates", { kennelId: kennel.id });
    const cat = seedCat({ kennelId: null, kennelMatesId: kennelMates.id });
    seedCat({ name: "Sprite", kennelId: null, kennelMatesId: kennelMates.id });
    seedCat({ name: "Nehi", kennelId: null, kennelMatesId: kennelMates.id });
    await changeCatStatus(db.tx, {
      catId: cat.id,
      targetStatus: CatStatus.Adopted,
      pickupAt: new Date(),
      actorId: ADMIN,
    });

    await confirmPickup(db.tx, { catId: cat.id, actorId: VOLUNTEER });

    expect(db.where("signTask", { catId: cat.id, action: SignAction.RemoveAdopted })).toHaveLength(
      0,
    );
  });

  test("a cat leaving a group with only the Pending sign up gets a Remove Pending task", async () => {
    const kennelMates = db.insert("kennelMates", { kennelId: kennel.id });
    const cat = seedCat({ kennelId: null, kennelMatesId: kennelMates.id });
    seedCat({ name: "Sprite", kennelId: null, kennelMatesId: kennelMates.id });
    seedCat({ name: "Nehi", kennelId: null, kennelMatesId: kennelMates.id });
    await pendingPostedThenAdoptedUnposted(cat.id);
    cat.pickupAt = new Date("2026-12-05T17:00:00Z");

    await confirmPickup(db.tx, { catId: cat.id, actorId: VOLUNTEER });

    expect(openRemoveTasks(cat.id, SignAction.RemovePending)).toEqual([
      expect.objectContaining({ kennelId: kennel.id }),
    ]);
  });

  test("picking up one of a pair dissolves the group and leaves the other cat in the kennel", async () => {
    const kennelMates = db.insert("kennelMates", { kennelId: kennel.id });
    const cat = seedCat({ kennelId: null, kennelMatesId: kennelMates.id });
    const mate = seedCat({ name: "Sprite", kennelId: null, kennelMatesId: kennelMates.id });
    await changeCatStatus(db.tx, {
      catId: cat.id,
      targetStatus: CatStatus.Adopted,
      pickupAt: new Date(),
      actorId: ADMIN,
    });

    await confirmPickup(db.tx, { catId: cat.id, actorId: VOLUNTEER });

    expect(mate).toMatchObject({ kennelMatesId: null, kennelId: kennel.id });
    expect(kennel.state).toBe(KennelState.Occupied);
  });

  test("picking up the last cat of a group empties the kennel and needs a reset", async () => {
    const kennelMates = db.insert("kennelMates", { kennelId: kennel.id });
    const cat = seedCat({ kennelId: null, kennelMatesId: kennelMates.id });
    await changeCatStatus(db.tx, {
      catId: cat.id,
      targetStatus: CatStatus.Adopted,
      pickupAt: new Date(),
      actorId: ADMIN,
    });

    await confirmPickup(db.tx, { catId: cat.id, actorId: VOLUNTEER });

    expect(kennel.state).toBe(KennelState.NeedsReset);
  });
});

describe("undoPickup", () => {
  async function adoptAndPickUp(catId: number, { postSign = false } = {}) {
    if (postSign) {
      await changeAndPostSign(catId, CatStatus.Adopted);
      db.get("cat", catId).pickupAt = new Date("2026-12-05T17:00:00Z");
    } else {
      await changeCatStatus(db.tx, {
        catId,
        targetStatus: CatStatus.Adopted,
        pickupAt: new Date("2026-12-05T17:00:00Z"),
        actorId: ADMIN,
      });
    }
    await confirmPickup(db.tx, { catId, actorId: VOLUNTEER });
  }

  test("puts a solo cat back in its kennel as Adopted and reopens what the pickup closed", async () => {
    const cat = seedCat();
    db.insert("notification", { type: NotificationType.DewormerDue, catId: cat.id });
    await adoptAndPickUp(cat.id);
    const pickupAt = cat.pickupAt;

    await undoPickup(db.tx, { catId: cat.id, actorId: VOLUNTEER });

    expect(cat).toMatchObject({
      status: CatStatus.Adopted,
      active: true,
      kennelId: kennel.id,
      pickedUpById: null,
      pickedUpAt: null,
      pickupAt,
    });
    expect(kennel.state).toBe(KennelState.Occupied);
    expect(db.where("notification", { type: NotificationType.PickedUp })).toHaveLength(0);
    expect(db.where("notification", { type: NotificationType.KennelNeedsReset })).toHaveLength(0);
    expect(
      openNotifications(cat.id)
        .map((n) => n.type)
        .sort(),
    ).toEqual([NotificationType.Adopted, NotificationType.DewormerDue].sort());
    // The Adopted sign never went up, so its task is open again.
    expect(db.where("signTask", { catId: cat.id, action: SignAction.PostAdopted })).toEqual([
      expect.objectContaining({ state: TaskState.Open }),
    ]);
    expect(
      activity("Cat", cat.id).some((a) => String(a.description).startsWith("Pickup undone")),
    ).toBe(true);
  });

  test("leaves cards closed before the pickup closed", async () => {
    const cat = seedCat();
    const earlier = db.insert("notification", {
      type: NotificationType.NewArrival,
      catId: cat.id,
      resolved: true,
      resolvedAt: new Date("2026-01-01T00:00:00Z"),
      resolvedById: VOLUNTEER,
    });
    await adoptAndPickUp(cat.id);

    await undoPickup(db.tx, { catId: cat.id, actorId: ADMIN });

    expect(earlier.resolved).toBe(true);
  });

  test("a cat that left a group rejoins the kennel mates still there", async () => {
    const kennelMates = db.insert("kennelMates", { kennelId: kennel.id });
    const cat = seedCat({ kennelId: null, kennelMatesId: kennelMates.id });
    const mate = seedCat({ name: "Sprite", kennelId: null, kennelMatesId: kennelMates.id });
    await adoptAndPickUp(cat.id, { postSign: true });
    expect(mate.kennelMatesId).toBeNull();

    await undoPickup(db.tx, { catId: cat.id, actorId: ADMIN });

    expect(cat.kennelMatesId).not.toBeNull();
    expect(mate.kennelMatesId).toBe(cat.kennelMatesId);
    expect(db.get("kennelMates", cat.kennelMatesId as number).kennelId).toBe(kennel.id);
    expect(cat.active).toBe(true);
  });

  test("the open remove-sign task on the Picked Up card goes with it", async () => {
    const kennelMates = db.insert("kennelMates", { kennelId: kennel.id });
    const cat = seedCat({ kennelId: null, kennelMatesId: kennelMates.id });
    seedCat({ name: "Sprite", kennelId: null, kennelMatesId: kennelMates.id });
    seedCat({ name: "Nehi", kennelId: null, kennelMatesId: kennelMates.id });
    await adoptAndPickUp(cat.id, { postSign: true });

    await undoPickup(db.tx, { catId: cat.id, actorId: ADMIN });

    expect(db.where("signTask", { catId: cat.id, action: SignAction.RemoveAdopted })).toHaveLength(
      0,
    );
    expect(cat.kennelMatesId).toBe(kennelMates.id);
  });

  test("is blocked once the remove-sign task is done", async () => {
    const kennelMates = db.insert("kennelMates", { kennelId: kennel.id });
    const cat = seedCat({ kennelId: null, kennelMatesId: kennelMates.id });
    seedCat({ name: "Sprite", kennelId: null, kennelMatesId: kennelMates.id });
    seedCat({ name: "Nehi", kennelId: null, kennelMatesId: kennelMates.id });
    await adoptAndPickUp(cat.id, { postSign: true });
    const remove = openRemoveTasks(cat.id, SignAction.RemoveAdopted)[0]!;
    await completeSignTask(db.tx, { signTaskId: remove.id, actorId: VOLUNTEER });

    await expect(undoPickup(db.tx, { catId: cat.id, actorId: ADMIN })).rejects.toBeInstanceOf(
      PickupUndoConflictError,
    );
    expect(cat.status).toBe(CatStatus.PickedUp);
  });

  test("is blocked once the kennel has been reset", async () => {
    const cat = seedCat();
    await adoptAndPickUp(cat.id);
    await completeKennelReset(db.tx, { kennelId: kennel.id, actorId: VOLUNTEER });

    await expect(undoPickup(db.tx, { catId: cat.id, actorId: ADMIN })).rejects.toThrow(
      /reset since/,
    );
  });

  test("is blocked for a pickup recorded without its kennel", async () => {
    const cat = seedCat({ status: CatStatus.PickedUp, active: false, kennelId: null });
    cat.pickedUpAt = new Date();
    cat.pickedUpById = VOLUNTEER;
    db.insert("notification", { type: NotificationType.PickedUp, catId: cat.id, resolved: true });

    await expect(undoPickup(db.tx, { catId: cat.id, actorId: ADMIN })).rejects.toThrow(
      /Bring back to PetSmart/,
    );
  });

  test("rejects a cat that isn't picked up", async () => {
    const cat = seedCat({ status: CatStatus.Adopted });

    await expect(undoPickup(db.tx, { catId: cat.id, actorId: ADMIN })).rejects.toBeInstanceOf(
      PickupUndoConflictError,
    );
  });
});

describe("confirmPickup from Change Status (no scheduled pickup needed)", () => {
  const fromChangeStatus = (catId: number) =>
    confirmPickup(db.tx, { catId, actorId: VOLUNTEER, requireScheduledPickup: false });

  test("an Available cat goes straight to Picked Up, and undo makes it Available again", async () => {
    const cat = seedCat();

    await fromChangeStatus(cat.id);

    expect(cat).toMatchObject({
      status: CatStatus.PickedUp,
      pickedUpFromStatus: CatStatus.Available,
      active: false,
      kennelId: null,
    });
    expect(kennel.state).toBe(KennelState.NeedsReset);

    await undoPickup(db.tx, { catId: cat.id, actorId: ADMIN });

    expect(cat).toMatchObject({
      status: CatStatus.Available,
      pickedUpFromStatus: null,
      active: true,
      kennelId: kennel.id,
    });
    expect(
      activity("Cat", cat.id).some(
        (a) =>
          a.description ===
          `Pickup undone: status changed from PickedUp to Available, back in kennel ${kennel.number}`,
      ),
    ).toBe(true);
  });

  test("a Pending cat with its sign up: the Pending card closes, and undo reopens it as Pending", async () => {
    const kennelMates = db.insert("kennelMates", { kennelId: kennel.id });
    const cat = seedCat({ kennelId: null, kennelMatesId: kennelMates.id });
    seedCat({ name: "Sprite", kennelId: null, kennelMatesId: kennelMates.id });
    seedCat({ name: "Nehi", kennelId: null, kennelMatesId: kennelMates.id });
    await changeAndPostSign(cat.id, CatStatus.PendingAdoption);

    await fromChangeStatus(cat.id);

    expect(cat.status).toBe(CatStatus.PickedUp);
    expect(openNotifications(cat.id).map((n) => n.type)).toEqual([NotificationType.PickedUp]);
    // Kennel mates stay, so the Pending sign comes down as its own task.
    expect(
      db.where("signTask", {
        catId: cat.id,
        action: SignAction.RemovePending,
        state: TaskState.Open,
      }),
    ).toHaveLength(1);

    await undoPickup(db.tx, { catId: cat.id, actorId: ADMIN });

    expect(cat.status).toBe(CatStatus.PendingAdoption);
    expect(openNotifications(cat.id).map((n) => n.type)).toEqual([
      NotificationType.PendingAdoption,
    ]);
  });

  test("an Adopted cat with no pickup date can be picked up here, but not from its card", async () => {
    const cat = seedCat({ status: CatStatus.Adopted, pickupAt: null });

    await expect(
      confirmPickup(db.tx, { catId: cat.id, actorId: VOLUNTEER }),
    ).rejects.toBeInstanceOf(InvalidPickupError);
    await fromChangeStatus(cat.id);

    expect(cat).toMatchObject({
      status: CatStatus.PickedUp,
      pickedUpFromStatus: CatStatus.Adopted,
    });
  });

  test.each([
    [{ status: CatStatus.PickedUp, active: false }],
    [{ status: CatStatus.Available, active: false }],
  ])("rejects a cat that already left (%p)", async (overrides) => {
    const cat = seedCat(overrides);

    await expect(fromChangeStatus(cat.id)).rejects.toBeInstanceOf(InvalidPickupError);
    expect(db.rows("notification")).toHaveLength(0);
  });

  test("undo of a pickup recorded before the earlier status was kept still gives Adopted", async () => {
    const cat = seedCat();
    await changeCatStatus(db.tx, {
      catId: cat.id,
      targetStatus: CatStatus.Adopted,
      pickupAt: new Date("2026-12-05T17:00:00Z"),
      actorId: ADMIN,
    });
    await confirmPickup(db.tx, { catId: cat.id, actorId: VOLUNTEER });
    cat.pickedUpFromStatus = null;

    await undoPickup(db.tx, { catId: cat.id, actorId: ADMIN });

    expect(cat.status).toBe(CatStatus.Adopted);
  });
});

describe("returnCatToPartner", () => {
  test("deactivates the cat, records the reason, empties its kennel and posts Returned to RCC", async () => {
    const cat = seedCat();
    db.insert("notification", { type: NotificationType.ProbioticNeeded, catId: cat.id });

    await returnCatToPartner(db.tx, { catId: cat.id, reason: "for observation", actorId: ADMIN });

    expect(cat).toMatchObject({ active: false, inactiveReason: "for observation", kennelId: null });
    // No sign was up, so the Returned to RCC card has nothing to do: created closed.
    expect(openNotifications(cat.id)).toEqual([]);
    expect(
      db.where("notification", { catId: cat.id, type: NotificationType.ReturnedToPartner }),
    ).toEqual([expect.objectContaining({ resolved: true })]);
    expect(kennel.state).toBe(KennelState.NeedsReset);
    expect(activity("Cat", cat.id).at(-1)?.description).toBe("Returned to RCC: for observation");
  });

  test("creates a remove-sign task only when a sign is currently posted", async () => {
    const cat = seedCat();
    await changeAndPostSign(cat.id, CatStatus.PendingAdoption);

    await returnCatToPartner(db.tx, { catId: cat.id, actorId: ADMIN });

    const returned = db.where("notification", { type: NotificationType.ReturnedToPartner })[0]!;
    expect(returned.resolved).toBe(false);
    expect(
      db.where("signTask", {
        catId: cat.id,
        action: SignAction.RemovePending,
        state: TaskState.Open,
      }),
    ).toEqual([expect.objectContaining({ notificationId: returned.id })]);
  });

  test("removes the Pending sign when the Adopted sign never went up", async () => {
    const cat = seedCat();
    await pendingPostedThenAdoptedUnposted(cat.id);

    await returnCatToPartner(db.tx, { catId: cat.id, actorId: ADMIN });

    expect(openRemoveTasks(cat.id, SignAction.RemovePending)).toHaveLength(1);
  });

  test("cancels a still-open sign task instead of creating a remove-sign task", async () => {
    const cat = seedCat();
    await changeCatStatus(db.tx, {
      catId: cat.id,
      targetStatus: CatStatus.Adopted,
      actorId: ADMIN,
    });

    await returnCatToPartner(db.tx, { catId: cat.id, actorId: ADMIN });

    expect(signTasks(cat.id).map((t) => [t.action, t.state])).toEqual([
      [SignAction.PostAdopted, TaskState.Cancelled],
    ]);
  });
});

describe("returnCatToPartner for a cat with kennel mates", () => {
  test("one of three leaves the other two grouped in the kennel, with no reset", async () => {
    const kennelMates = db.insert("kennelMates", { kennelId: kennel.id });
    const cat = seedCat({ kennelId: null, kennelMatesId: kennelMates.id });
    const sprite = seedCat({ name: "Sprite", kennelId: null, kennelMatesId: kennelMates.id });
    const nehi = seedCat({ name: "Nehi", kennelId: null, kennelMatesId: kennelMates.id });

    await returnCatToPartner(db.tx, { catId: cat.id, actorId: ADMIN });

    expect(cat).toMatchObject({ active: false, kennelMatesId: null, kennelId: null });
    expect(sprite.kennelMatesId).toBe(kennelMates.id);
    expect(nehi.kennelMatesId).toBe(kennelMates.id);
    expect(kennel.state).toBe(KennelState.Occupied);
    expect(db.where("notification", { type: NotificationType.KennelNeedsReset })).toHaveLength(0);
  });

  test("one of a bonded pair dissolves the group; the other cat keeps the kennel", async () => {
    const kennelMates = db.insert("kennelMates", { kennelId: kennel.id, bonded: true });
    const cat = seedCat({ kennelId: null, kennelMatesId: kennelMates.id });
    const mate = seedCat({ name: "Sprite", kennelId: null, kennelMatesId: kennelMates.id });

    await returnCatToPartner(db.tx, { catId: cat.id, actorId: ADMIN });

    expect(mate).toMatchObject({ kennelMatesId: null, kennelId: kennel.id });
    expect(kennel.state).toBe(KennelState.Occupied);
  });

  test("a posted sign comes down from the group's kennel", async () => {
    const kennelMates = db.insert("kennelMates", { kennelId: kennel.id });
    const cat = seedCat({ kennelId: null, kennelMatesId: kennelMates.id });
    seedCat({ name: "Sprite", kennelId: null, kennelMatesId: kennelMates.id });
    await changeAndPostSign(cat.id, CatStatus.PendingAdoption);

    await returnCatToPartner(db.tx, { catId: cat.id, actorId: ADMIN });

    expect(openRemoveTasks(cat.id, SignAction.RemovePending)).toEqual([
      expect.objectContaining({ kennelId: kennel.id }),
    ]);
  });
});

describe("createCatWithArrivalNotification", () => {
  const input = {
    name: "Biscuit",
    sex: "Male",
    colorPattern: "Tabby",
    dewormerStatus: DewormerStatus.Due,
    dewormerDueDate: new Date("2026-12-01T00:00:00Z"),
    needsProbiotic: true,
    locationId: 1,
  } as CreateCatInput & { locationId: number };

  test("posts New Arrival plus Dewormer Due and Probiotic Needed when the cat arrives needing them", async () => {
    const cat = await createCatWithArrivalNotification(db.tx, input, { actorId: ADMIN });

    expect(openNotifications(cat.id).map((n) => n.type)).toEqual([
      NotificationType.DewormerDue,
      NotificationType.ProbioticNeeded,
    ]);
    expect(db.where("notification", { catId: cat.id, type: NotificationType.NewArrival })).toEqual([
      expect.objectContaining({ resolved: true, resolvedById: ADMIN, createdById: ADMIN }),
    ]);
  });

  test("posts only New Arrival for a cat with nothing due", async () => {
    const cat = await createCatWithArrivalNotification(db.tx, {
      ...input,
      dewormerStatus: DewormerStatus.NotNeeded,
      dewormerDueDate: undefined,
      needsProbiotic: false,
    });

    // New Arrival has nothing to do, so it's created closed.
    expect(openNotifications(cat.id)).toEqual([]);
    expect(db.where("notification", { catId: cat.id }).map((n) => n.type)).toEqual([
      NotificationType.NewArrival,
    ]);
  });
});

describe("completeSignTask / uncompleteSignTask", () => {
  test("posting the pending sign records who and when and closes the Pending notification", async () => {
    const cat = seedCat();
    const task = await changeAndPostSign(cat.id, CatStatus.PendingAdoption);

    const done = db.get("signTask", task.id);
    expect(done).toMatchObject({ state: TaskState.Done, completedById: VOLUNTEER });
    expect(done.completedAt).toBeInstanceOf(Date);
    expect(db.get("notification", done.notificationId as number)).toMatchObject({
      resolved: true,
      resolvedById: VOLUNTEER,
    });
  });

  test("posting the adopted sign leaves the Adopted notification open for the pickup", async () => {
    const cat = seedCat();
    const task = await changeAndPostSign(cat.id, CatStatus.Adopted);

    expect(
      db.get("notification", db.get("signTask", task.id).notificationId as number).resolved,
    ).toBe(false);
  });

  test("undoing the pending sign reopens the Pending notification", async () => {
    const cat = seedCat();
    const task = await changeAndPostSign(cat.id, CatStatus.PendingAdoption);

    await uncompleteSignTask(db.tx, { signTaskId: task.id, actorId: VOLUNTEER });

    expect(
      db.get("notification", db.get("signTask", task.id).notificationId as number),
    ).toMatchObject({ resolved: false, resolvedAt: null, resolvedById: null });
  });

  test("completing a remove-sign task resolves its Back Available notification", async () => {
    const cat = seedCat();
    await changeAndPostSign(cat.id, CatStatus.PendingAdoption);
    await changeCatStatus(db.tx, {
      catId: cat.id,
      targetStatus: CatStatus.Available,
      actorId: ADMIN,
    });
    const remove = db.where("signTask", { action: SignAction.RemovePending })[0]!;

    await completeSignTask(db.tx, { signTaskId: remove.id, actorId: VOLUNTEER });

    expect(db.get("notification", remove.notificationId as number)).toMatchObject({
      type: NotificationType.BackAvailable,
      resolved: true,
      resolvedById: VOLUNTEER,
    });
  });

  test("rejects completing a task that isn't open", async () => {
    const cat = seedCat();
    const task = await changeAndPostSign(cat.id, CatStatus.PendingAdoption);

    await expect(
      completeSignTask(db.tx, { signTaskId: task.id, actorId: VOLUNTEER }),
    ).rejects.toThrow("is not open");
  });

  test("undoing a remove-sign task reopens it and its notification", async () => {
    const cat = seedCat();
    await changeAndPostSign(cat.id, CatStatus.Adopted);
    await changeCatStatus(db.tx, {
      catId: cat.id,
      targetStatus: CatStatus.Available,
      actorId: ADMIN,
    });
    const remove = db.where("signTask", { action: SignAction.RemoveAdopted })[0]!;
    await completeSignTask(db.tx, { signTaskId: remove.id, actorId: VOLUNTEER });

    await uncompleteSignTask(db.tx, { signTaskId: remove.id, actorId: VOLUNTEER });

    expect(remove).toMatchObject({ state: TaskState.Open, completedById: null, completedAt: null });
    expect(db.get("notification", remove.notificationId as number)).toMatchObject({
      resolved: false,
      resolvedById: null,
    });
  });

  test("rejects undoing a task that isn't completed", async () => {
    const cat = seedCat();
    await changeCatStatus(db.tx, {
      catId: cat.id,
      targetStatus: CatStatus.Adopted,
      actorId: ADMIN,
    });
    const task = signTasks(cat.id)[0]!;

    await expect(
      uncompleteSignTask(db.tx, { signTaskId: task.id, actorId: VOLUNTEER }),
    ).rejects.toThrow("is not completed");
  });

  test("blocks undo once the cat has had a further status change", async () => {
    const cat = seedCat();
    const posted = await changeAndPostSign(cat.id, CatStatus.PendingAdoption);
    await changeCatStatus(db.tx, {
      catId: cat.id,
      targetStatus: CatStatus.Adopted,
      actorId: ADMIN,
    });

    await expect(
      uncompleteSignTask(db.tx, { signTaskId: posted.id, actorId: VOLUNTEER }),
    ).rejects.toBeInstanceOf(SignTaskConflictError);
    expect(db.get("signTask", posted.id).state).toBe(TaskState.Done);
  });

  // Regression: Confirm Pickup of a solo cat creates no newer SignTask, so the newer-task guard alone missed it.
  test("blocks undo of the Adopted sign after the cat was picked up", async () => {
    const cat = seedCat();
    const posted = await changeAndPostSign(cat.id, CatStatus.Adopted);
    cat.pickupAt = new Date("2026-12-05T17:00:00Z");
    await confirmPickup(db.tx, { catId: cat.id, actorId: VOLUNTEER });

    await expect(
      uncompleteSignTask(db.tx, { signTaskId: posted.id, actorId: VOLUNTEER }),
    ).rejects.toBeInstanceOf(SignTaskConflictError);
  });
});

describe("readmitCat", () => {
  const readmitArgs = (catId: number, kennelId: number) => ({
    catId,
    kennelId,
    dewormerStatus: DewormerStatus.NotNeeded,
    needsProbiotic: false,
    actorId: ADMIN,
  });

  test("brings a cat returned to RCC back as Available in the chosen kennel", async () => {
    const cat = seedCat();
    await returnCatToPartner(db.tx, { catId: cat.id, reason: "for observation", actorId: ADMIN });
    const empty = db.insert("kennel", { number: 5, state: KennelState.Ready });

    await readmitCat(db.tx, readmitArgs(cat.id, empty.id));

    expect(cat).toMatchObject({
      active: true,
      status: CatStatus.Available,
      inactiveReason: null,
      kennelId: empty.id,
    });
    expect(empty.state).toBe(KennelState.Occupied);
    expect(db.where("notification", { catId: cat.id, type: NotificationType.Readmitted })).toEqual([
      expect.objectContaining({ resolved: true, resolvedById: ADMIN }),
    ]);
    expect(openNotifications(cat.id)).toEqual([]);
    expect(
      activity("Cat", cat.id).some(
        (a) => a.description === "Back at PetSmart (was: Returned to RCC)",
      ),
    ).toBe(true);
  });

  test("clears a picked-up cat's pickup details", async () => {
    const cat = seedCat();
    await changeCatStatus(db.tx, {
      catId: cat.id,
      targetStatus: CatStatus.Adopted,
      pickupAt: new Date("2026-12-05T17:00:00Z"),
      actorId: ADMIN,
    });
    await confirmPickup(db.tx, { catId: cat.id, actorId: VOLUNTEER });

    await readmitCat(db.tx, readmitArgs(cat.id, kennel.id));

    expect(cat).toMatchObject({
      active: true,
      status: CatStatus.Available,
      pickupAt: null,
      pickedUpFromStatus: null,
      pickedUpById: null,
      pickedUpAt: null,
      kennelId: kennel.id,
    });
    expect(
      activity("Cat", cat.id).some((a) => a.description === "Back at PetSmart (was: Picked up)"),
    ).toBe(true);
  });

  test("ignores the Adopted sign from its earlier stay (it came down with the kennel reset)", async () => {
    const cat = seedCat();
    await changeAndPostSign(cat.id, CatStatus.Adopted);
    await changeCatStatus(db.tx, {
      catId: cat.id,
      targetStatus: CatStatus.Adopted,
      pickupAt: new Date("2026-12-05T17:00:00Z"),
      actorId: ADMIN,
    });
    await confirmPickup(db.tx, { catId: cat.id, actorId: VOLUNTEER });
    await readmitCat(db.tx, readmitArgs(cat.id, kennel.id));

    // Pending, then a fallthrough before its sign went up: nothing to take down.
    await changeCatStatus(db.tx, {
      catId: cat.id,
      targetStatus: CatStatus.PendingAdoption,
      actorId: ADMIN,
    });
    await changeCatStatus(db.tx, {
      catId: cat.id,
      targetStatus: CatStatus.Available,
      actorId: ADMIN,
    });

    expect(openRemoveTasks(cat.id, SignAction.RemoveAdopted)).toEqual([]);
    expect(openRemoveTasks(cat.id, SignAction.RemovePending)).toEqual([]);
  });

  test("still tracks signs posted after it came back", async () => {
    const cat = seedCat();
    await returnCatToPartner(db.tx, { catId: cat.id, actorId: ADMIN });
    await readmitCat(db.tx, readmitArgs(cat.id, kennel.id));
    await changeAndPostSign(cat.id, CatStatus.PendingAdoption);

    await changeCatStatus(db.tx, {
      catId: cat.id,
      targetStatus: CatStatus.Available,
      actorId: ADMIN,
    });

    expect(openRemoveTasks(cat.id, SignAction.RemovePending)).toHaveLength(1);
  });

  test("posts a dewormer reminder when it comes back with the dewormer due", async () => {
    const cat = seedCat();
    await returnCatToPartner(db.tx, { catId: cat.id, actorId: ADMIN });

    await readmitCat(db.tx, {
      ...readmitArgs(cat.id, kennel.id),
      dewormerStatus: DewormerStatus.Due,
      dewormerDueDate: new Date("2026-12-10"),
    });

    expect(cat.dewormerStatus).toBe(DewormerStatus.Due);
    expect(
      db.where("notification", { catId: cat.id, type: NotificationType.DewormerDue }),
    ).toHaveLength(1);
  });

  test("rejects a cat that is still at PetSmart", async () => {
    const cat = seedCat();

    await expect(readmitCat(db.tx, readmitArgs(cat.id, kennel.id))).rejects.toBeInstanceOf(
      InvalidReadmitError,
    );
  });

  test("rejects an occupied kennel unless sharing was confirmed", async () => {
    const cat = seedCat();
    await returnCatToPartner(db.tx, { catId: cat.id, actorId: ADMIN });
    seedCat({ name: "Sprite" });

    await expect(readmitCat(db.tx, readmitArgs(cat.id, kennel.id))).rejects.toBeInstanceOf(
      KennelOccupiedError,
    );
  });
});

describe("who posted a status card", () => {
  test("status changes, pickup, return, bring-back and its reminders record the person", async () => {
    const cat = seedCat();
    await changeCatStatus(db.tx, {
      catId: cat.id,
      targetStatus: CatStatus.Adopted,
      actorId: ADMIN,
    });
    await changeCatStatus(db.tx, {
      catId: cat.id,
      targetStatus: CatStatus.Available,
      actorId: ADMIN,
    });
    await confirmPickup(db.tx, {
      catId: cat.id,
      actorId: VOLUNTEER,
      requireScheduledPickup: false,
    });
    await readmitCat(db.tx, {
      catId: cat.id,
      kennelId: kennel.id,
      dewormerStatus: DewormerStatus.NotNeeded,
      needsProbiotic: true,
      actorId: ADMIN,
    });
    await returnCatToPartner(db.tx, { catId: cat.id, actorId: VOLUNTEER });

    const byType = Object.fromEntries(
      db.where("notification", { catId: cat.id }).map((n) => [n.type, n.createdById]),
    );
    expect(byType).toMatchObject({
      [NotificationType.Adopted]: ADMIN,
      [NotificationType.BackAvailable]: ADMIN,
      [NotificationType.PickedUp]: VOLUNTEER,
      [NotificationType.Readmitted]: ADMIN,
      [NotificationType.ReturnedToPartner]: VOLUNTEER,
    });
    // The probiotic the Admin set when bringing the cat back is theirs too.
    expect(byType[NotificationType.ProbioticNeeded]).toBe(ADMIN);
  });
});

describe("kennel resets remember the cat that left", () => {
  test("a pickup that empties the kennel credits the reset to the cat", async () => {
    const cat = seedCat();

    await confirmPickup(db.tx, {
      catId: cat.id,
      actorId: VOLUNTEER,
      requireScheduledPickup: false,
    });

    expect(db.where("notification", { type: NotificationType.KennelNeedsReset })).toEqual([
      expect.objectContaining({ kennelId: kennel.id, causedByCatId: cat.id, catId: null }),
    ]);
  });

  test("returning a cat to the partner rescue does too", async () => {
    const cat = seedCat();

    await returnCatToPartner(db.tx, { catId: cat.id, actorId: VOLUNTEER });

    expect(db.where("notification", { type: NotificationType.KennelNeedsReset })).toEqual([
      expect.objectContaining({ causedByCatId: cat.id }),
    ]);
  });
});

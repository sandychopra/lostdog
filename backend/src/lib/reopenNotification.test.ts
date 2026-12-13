import { beforeEach, describe, expect, test } from "bun:test";
import { CatStatus } from "shared/constants/catStatus.ts";
import { NotificationType } from "shared/constants/notificationType.ts";
import { SignAction } from "shared/constants/signAction.ts";
import { TaskState } from "shared/constants/taskState.ts";
import { createFakeDb, type FakeDb, type Row } from "../test/fakeDb.ts";
import { ReopenConflictError, reopenNotification } from "./reopenNotification.ts";

let db: FakeDb;
let kennel: Row;
let otherKennel: Row;

beforeEach(() => {
  db = createFakeDb();
  kennel = db.insert("kennel", { number: 2, state: "Occupied" });
  otherKennel = db.insert("kennel", { number: 1, state: "Ready" });
});

function closedCard(type: string, catId: number | null) {
  return db.insert("notification", {
    type,
    catId,
    resolved: true,
    resolvedAt: new Date(),
    dismissed: true,
    dismissReason: "Missed",
    dismissNote: "late",
  });
}

describe("reopenNotification", () => {
  test("puts a cancelled move back when the cat is still in the source kennel", async () => {
    const cat = db.insert("cat", { name: "Whiskers", kennelId: kennel.id, active: true });
    const card = closedCard(NotificationType.KennelMoveRequested, cat.id);
    const move = db.insert("kennelMoveRequest", {
      catId: cat.id,
      kennelMatesId: null,
      fromKennelId: kennel.id,
      toKennelId: otherKennel.id,
      notificationId: card.id,
      state: TaskState.Cancelled,
    });

    await reopenNotification(db.tx, { notificationId: card.id });

    expect(move.state).toBe(TaskState.Open);
    expect(card).toMatchObject({
      resolved: false,
      dismissed: false,
      dismissReason: null,
      dismissNote: null,
    });
  });

  test("won't reopen a move card once the cat has moved", async () => {
    const cat = db.insert("cat", { name: "Whiskers", kennelId: otherKennel.id, active: true });
    const card = closedCard(NotificationType.KennelMoveRequested, cat.id);
    db.insert("kennelMoveRequest", {
      catId: cat.id,
      kennelMatesId: null,
      fromKennelId: kennel.id,
      toKennelId: otherKennel.id,
      notificationId: card.id,
      state: TaskState.Cancelled,
    });

    await expect(reopenNotification(db.tx, { notificationId: card.id })).rejects.toBeInstanceOf(
      ReopenConflictError,
    );
    expect(card.dismissed).toBe(true);
  });

  test("puts a cancelled Post Adopted sign back while the cat is still Adopted", async () => {
    const cat = db.insert("cat", {
      name: "Mocha",
      kennelId: kennel.id,
      active: true,
      status: CatStatus.Adopted,
    });
    const card = closedCard(NotificationType.Adopted, cat.id);
    const sign = db.insert("signTask", {
      catId: cat.id,
      kennelId: kennel.id,
      action: SignAction.PostAdopted,
      notificationId: card.id,
      state: TaskState.Cancelled,
    });

    await reopenNotification(db.tx, { notificationId: card.id });

    expect(sign.state).toBe(TaskState.Open);
    expect(card.resolved).toBe(false);
  });

  test("won't put a Post Adopted sign back once the cat is no longer Adopted", async () => {
    const cat = db.insert("cat", {
      name: "Mocha",
      kennelId: kennel.id,
      active: true,
      status: CatStatus.Available,
    });
    const card = closedCard(NotificationType.Adopted, cat.id);
    db.insert("signTask", {
      catId: cat.id,
      kennelId: kennel.id,
      action: SignAction.PostAdopted,
      notificationId: card.id,
      state: TaskState.Cancelled,
    });

    await expect(reopenNotification(db.tx, { notificationId: card.id })).rejects.toThrow(
      /no longer applies/,
    );
  });

  test("won't put a sign back when a newer sign task exists for the cat", async () => {
    const cat = db.insert("cat", {
      name: "Mocha",
      kennelId: kennel.id,
      active: true,
      status: CatStatus.Adopted,
    });
    const card = closedCard(NotificationType.PendingAdoption, cat.id);
    db.insert("signTask", {
      catId: cat.id,
      kennelId: kennel.id,
      action: SignAction.PostPending,
      notificationId: card.id,
      state: TaskState.Cancelled,
    });
    db.insert("signTask", {
      catId: cat.id,
      kennelId: kennel.id,
      action: SignAction.PostAdopted,
      notificationId: 999,
      state: TaskState.Open,
    });

    await expect(reopenNotification(db.tx, { notificationId: card.id })).rejects.toBeInstanceOf(
      ReopenConflictError,
    );
  });

  test("a remove-sign task comes back for a cat that has left", async () => {
    const cat = db.insert("cat", {
      name: "Tuna",
      kennelId: null,
      active: false,
      status: CatStatus.Available,
    });
    const card = closedCard(NotificationType.ReturnedToPartner, cat.id);
    const sign = db.insert("signTask", {
      catId: cat.id,
      kennelId: kennel.id,
      action: SignAction.RemovePending,
      notificationId: card.id,
      state: TaskState.Cancelled,
    });

    await reopenNotification(db.tx, { notificationId: card.id });

    expect(sign.state).toBe(TaskState.Open);
  });

  test("a card that never had steps (dewormer) just reopens", async () => {
    const cat = db.insert("cat", { name: "Pepsi", kennelId: kennel.id, active: true });
    const card = closedCard(NotificationType.DewormerDue, cat.id);

    await reopenNotification(db.tx, { notificationId: card.id });

    expect(card.resolved).toBe(false);
  });

  test("rejects a card that wasn't closed with Cancel task", async () => {
    const card = db.insert("notification", { type: NotificationType.DewormerDue, resolved: true });

    await expect(reopenNotification(db.tx, { notificationId: card.id })).rejects.toBeInstanceOf(
      ReopenConflictError,
    );
  });
});

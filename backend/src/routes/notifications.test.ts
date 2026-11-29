import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test";
import { NotificationType } from "shared/constants/notificationType.ts";
import { SignAction } from "shared/constants/signAction.ts";
import { TaskState } from "shared/constants/taskState.ts";
import { createFakeDb, type FakeDb } from "../test/fakeDb.ts";
import { fakeRequireAuth, serveRouter } from "../test/routeHarness.ts";

let db: FakeDb = createFakeDb();
mock.module("../lib/prisma.ts", () => ({
  prisma: new Proxy({}, { get: (_t, prop) => (db.client as Record<PropertyKey, unknown>)[prop] }),
}));
mock.module("../middleware/requireAuth.ts", () => ({ requireAuth: fakeRequireAuth }));

const { default: router } = await import("./notifications.ts");
const server = await serveRouter("/api/notifications", router);
afterAll(() => server.close());

const volunteer = { id: "volunteer", role: "Volunteer" } as const;

beforeEach(() => {
  db = createFakeDb();
});

const comment = (id: number) =>
  server.call("PATCH", `/${id}/comment`, volunteer, { comment: "Called the family" });

describe("PATCH /api/notifications/:id/comment — not on informational cards", () => {
  test("rejects a comment on a New Arrival", async () => {
    const n = db.insert("notification", { type: NotificationType.NewArrival, catId: 1 });

    const res = await comment(n.id);

    expect(res.status).toBe(400);
    expect(db.get("notification", n.id).comment).toBeUndefined();
  });

  test("rejects a comment on a message-only announcement", async () => {
    const n = db.insert("notification", { type: NotificationType.Manual, title: "Hi" });

    expect((await comment(n.id)).status).toBe(400);
  });

  test("rejects a comment on a Picked Up card with no sign to take down", async () => {
    const n = db.insert("notification", { type: NotificationType.PickedUp, catId: 1 });

    expect((await comment(n.id)).status).toBe(400);
  });

  test("allows a comment on a card with a sign task", async () => {
    const n = db.insert("notification", { type: NotificationType.PickedUp, catId: 1 });
    db.insert("signTask", {
      catId: 1,
      kennelId: 1,
      action: SignAction.RemoveAdopted,
      notificationId: n.id,
      state: TaskState.Open,
    });

    const res = await comment(n.id);

    expect(res.status).toBe(200);
    expect(db.get("notification", n.id).comment).toBe("Called the family");
  });

  test("allows a comment on an Adopted card (pickup is still to do)", async () => {
    const n = db.insert("notification", { type: NotificationType.Adopted, catId: 1 });

    expect((await comment(n.id)).status).toBe(200);
  });
});

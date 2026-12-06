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

const admin = { id: "admin", role: "Admin" } as const;

describe("medical concerns", () => {
  test("anyone signed in can raise one about a cat in care", async () => {
    const cat = db.insert("cat", { name: "Oreo", active: true });

    const res = await server.call("POST", "/medical-concerns", volunteer, {
      catId: cat.id,
      message: "  Limping on front left paw  ",
    });

    expect(res.status).toBe(201);
    expect(db.rows("notification")).toEqual([
      expect.objectContaining({
        type: NotificationType.MedicalConcern,
        catId: cat.id,
        message: "Limping on front left paw",
        createdById: volunteer.id,
      }),
    ]);
  });

  test("a cat with an open concern isn't reported twice; the open one comes back", async () => {
    const cat = db.insert("cat", { name: "Oreo", active: true });
    const first = await server.call("POST", "/medical-concerns", volunteer, {
      catId: cat.id,
      message: "Limping",
    });
    expect(first.status).toBe(201);
    expect(first.body.alreadyReported).toBe(false);

    const again = await server.call("POST", "/medical-concerns", admin, {
      catId: cat.id,
      message: "Still limping",
    });

    expect(again.status).toBe(200);
    expect(again.body.alreadyReported).toBe(true);
    expect(again.body.notification.id).toBe(first.body.notification.id);
    expect(db.rows("notification")).toHaveLength(1);
  });

  test("once the concern is handled, or for another cat, a new one is raised", async () => {
    const oreo = db.insert("cat", { name: "Oreo", active: true });
    const pepsi = db.insert("cat", { name: "Pepsi", active: true });
    db.insert("notification", {
      type: NotificationType.MedicalConcern,
      catId: oreo.id,
      message: "Old",
      resolved: true,
    });
    db.insert("notification", {
      type: NotificationType.MedicalConcern,
      catId: pepsi.id,
      message: "Sneezing",
      resolved: false,
    });

    const res = await server.call("POST", "/medical-concerns", volunteer, {
      catId: oreo.id,
      message: "New problem",
    });

    expect(res.status).toBe(201);
    expect(db.rows("notification")).toHaveLength(3);
  });

  test("needs a description and a cat still in care", async () => {
    const gone = db.insert("cat", { name: "Pepsi", active: false });

    const blank = await server.call("POST", "/medical-concerns", volunteer, {
      catId: gone.id,
      message: " ",
    });
    expect(blank.status).toBe(400);

    const departed = await server.call("POST", "/medical-concerns", volunteer, {
      catId: gone.id,
      message: "Sneezing",
    });
    expect(departed.status).toBe(404);
    expect(db.rows("notification")).toHaveLength(0);
  });

  test("a volunteer can't close one; an Admin marks it handled with a note", async () => {
    const n = db.insert("notification", {
      type: NotificationType.MedicalConcern,
      catId: 1,
      resolved: false,
    });

    const dismissed = await server.call("PATCH", `/${n.id}/dismiss`, volunteer, {});
    expect(dismissed.status).toBe(403);
    const resolved = await server.call("PATCH", `/${n.id}/resolve`, volunteer, {});
    expect(resolved.status).toBe(403);

    const handled = await server.call("PATCH", `/${n.id}/resolve`, admin, {
      note: "Vet checked, sprain",
    });
    expect(handled.status).toBe(200);
    expect(db.get("notification", n.id)).toMatchObject({
      resolved: true,
      resolvedById: admin.id,
      comment: "Vet checked, sprain",
      commentedById: admin.id,
    });
  });

  test("an Admin can still mark one not relevant", async () => {
    const n = db.insert("notification", {
      type: NotificationType.MedicalConcern,
      catId: 1,
      resolved: false,
    });

    const res = await server.call("PATCH", `/${n.id}/dismiss`, admin, { note: "Duplicate" });

    expect(res.status).toBe(200);
    expect(db.get("notification", n.id).dismissed).toBe(true);
  });

  test("takes comments (it isn't informational)", async () => {
    const n = db.insert("notification", { type: NotificationType.MedicalConcern, catId: 1 });

    expect((await comment(n.id)).status).toBe(200);
  });

  test("locks the comment for volunteers once it's handled or dismissed", async () => {
    const handled = db.insert("notification", {
      type: NotificationType.MedicalConcern,
      catId: 1,
      resolved: true,
      comment: "Vet checked, sprain",
    });
    const dismissed = db.insert("notification", {
      type: NotificationType.MedicalConcern,
      catId: 1,
      dismissed: true,
    });

    expect((await comment(handled.id)).status).toBe(403);
    expect((await comment(dismissed.id)).status).toBe(403);
    expect(db.get("notification", handled.id).comment).toBe("Vet checked, sprain");

    const res = await server.call("PATCH", `/${handled.id}/comment`, admin, {
      comment: "Vet checked, sprain. Recheck Friday",
    });
    expect(res.status).toBe(200);
  });
});

import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test";
import { NotificationType } from "shared/constants/notificationType.ts";
import { SignAction } from "shared/constants/signAction.ts";
import { TaskState } from "shared/constants/taskState.ts";
import { createFakeDb, type FakeDb } from "../test/fakeDb.ts";
import { fakeAuthModule, fakeLocationModule, serveRouter } from "../test/routeHarness.ts";

let db: FakeDb = createFakeDb();
mock.module("../lib/prisma.ts", () => ({
  prisma: new Proxy({}, { get: (_t, prop) => (db.client as Record<PropertyKey, unknown>)[prop] }),
}));
mock.module("../middleware/requireAuth.ts", () => fakeAuthModule);
mock.module("../middleware/requireLocation.ts", () => fakeLocationModule);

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

    const dismissed = await server.call("PATCH", `/${n.id}/dismiss`, volunteer, {
      reason: "PlansChanged",
    });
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

  test("an Admin can still close it with Cancel task", async () => {
    const n = db.insert("notification", {
      type: NotificationType.MedicalConcern,
      catId: 1,
      resolved: false,
    });

    const res = await server.call("PATCH", `/${n.id}/dismiss`, admin, {
      reason: "PlansChanged",
      note: "Duplicate",
    });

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

describe("Cancel task (PATCH /:id/dismiss) and reopen", () => {
  function openSignCard() {
    const cat = db.insert("cat", { name: "Mocha", status: "Adopted", active: true });
    const n = db.insert("notification", { type: NotificationType.Adopted, catId: cat.id });
    const task = db.insert("signTask", {
      catId: cat.id,
      kennelId: 1,
      action: "PostAdopted",
      notificationId: n.id,
      state: "Open",
    });
    return { n, task };
  }

  test("is Admin-only: Volunteers just tick steps off", async () => {
    const { n } = openSignCard();

    const res = await server.call("PATCH", `/${n.id}/dismiss`, volunteer, { note: "late" });

    expect(res.status).toBe(403);
    expect(db.get("notification", n.id).resolved).toBe(false);
  });

  test("needs no reason; saves the note and cancels the open steps", async () => {
    const { n, task } = openSignCard();

    const res = await server.call("PATCH", `/${n.id}/dismiss`, admin, {
      note: "Move no longer needed",
    });

    expect(res.status).toBe(200);
    expect(db.get("notification", n.id)).toMatchObject({
      resolved: true,
      dismissed: true,
      dismissReason: null,
      dismissNote: "Move no longer needed",
    });
    expect(task.state).toBe("Cancelled");
  });

  test("still accepts a reason from an older app version", async () => {
    const { n } = openSignCard();

    const res = await server.call("PATCH", `/${n.id}/dismiss`, admin, { reason: "Missed" });

    expect(res.status).toBe(200);
    expect(db.get("notification", n.id).dismissReason).toBe("Missed");
  });

  test("rejects an unknown reason", async () => {
    const { n } = openSignCard();

    const res = await server.call("PATCH", `/${n.id}/dismiss`, admin, { reason: "Bored" });

    expect(res.status).toBe(400);
  });

  test("an Admin reopening it clears the reason and puts the sign step back", async () => {
    const { n, task } = openSignCard();
    await server.call("PATCH", `/${n.id}/dismiss`, admin, { reason: "Missed", note: "x" });

    const res = await server.call("PATCH", `/${n.id}/reopen`, admin);

    expect(res.status).toBe(200);
    expect(db.get("notification", n.id)).toMatchObject({
      resolved: false,
      dismissed: false,
      dismissReason: null,
      dismissNote: null,
    });
    expect(task.state).toBe("Open");
  });
});

describe("GET /api/notifications date range", () => {
  function seed() {
    const old = new Date("2026-11-01T12:00:00Z");
    const recent = new Date("2026-12-05T12:00:00Z");
    const oldOpen = db.insert("notification", {
      type: NotificationType.KennelNeedsReset,
      createdAt: old,
    });
    const oldDone = db.insert("notification", {
      type: NotificationType.NewArrival,
      createdAt: old,
      resolved: true,
    });
    const recentDone = db.insert("notification", {
      type: NotificationType.NewArrival,
      createdAt: recent,
      resolved: true,
    });
    return { oldOpen, oldDone, recentDone };
  }
  const range = "from=2026-12-01T00:00:00.000Z&to=2026-12-06T23:59:59.999Z";

  test("only cards posted in the range by default", async () => {
    const { recentDone } = seed();

    const res = await server.call("GET", `/?${range}`, volunteer);

    expect(res.body.notifications.map((n: { id: number }) => n.id)).toEqual([recentDone.id]);
  });

  test("includeOpen also returns open cards posted before the range", async () => {
    const { oldOpen, oldDone, recentDone } = seed();

    const res = await server.call("GET", `/?${range}&includeOpen=true`, volunteer);

    const ids = res.body.notifications.map((n: { id: number }) => n.id);
    expect(ids.sort()).toEqual([oldOpen.id, recentDone.id].sort());
    expect(ids).not.toContain(oldDone.id);
  });
});

describe("GET /api/notifications for one cat", () => {
  test("lists the cat's cards and the kennel resets its leaving caused", async () => {
    const adopted = db.insert("notification", { type: NotificationType.Adopted, catId: 5 });
    const reset = db.insert("notification", {
      type: NotificationType.KennelNeedsReset,
      kennelId: 2,
      causedByCatId: 5,
    });
    db.insert("notification", { type: NotificationType.Adopted, catId: 6 });
    db.insert("notification", { type: NotificationType.KennelNeedsReset, kennelId: 3 });

    const res = await server.call("GET", "/?catId=5", volunteer);

    const ids = res.body.notifications.map((n: { id: number }) => n.id);
    expect(ids.sort()).toEqual([adopted.id, reset.id].sort());
  });

  test("an invalid catId is a 400, not every card", async () => {
    const res = await server.call("GET", "/?catId=abc", volunteer);
    expect(res.status).toBe(400);
  });
});

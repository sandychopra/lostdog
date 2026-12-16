import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test";
import type { Router } from "express";
import { createFakeDb, TEST_LOCATION_ID, type FakeDb } from "./fakeDb.ts";
import { fakeAuthModule, fakeLocationModule, serveRouter } from "./routeHarness.ts";

// Every location-scoped route, asked about another location's records, must
// behave as if they don't exist: lists leave them out and lookups by id 404.
// The caller is an Admin of the test location (TEST_LOCATION_ID), so a 403
// would mean a permission check ran on the other location's row — still
// wrong — and only 404 passes.

let db: FakeDb = createFakeDb();
mock.module("../lib/prisma.ts", () => ({
  prisma: new Proxy({}, { get: (_t, prop) => (db.client as Record<PropertyKey, unknown>)[prop] }),
}));
mock.module("../middleware/requireAuth.ts", () => fakeAuthModule);
mock.module("../middleware/requireLocation.ts", () => fakeLocationModule);

const OTHER = TEST_LOCATION_ID + 1;
const admin = { id: "admin", role: "Admin" } as const;

async function mount(path: string, file: string) {
  const { default: router } = (await import(file)) as { default: Router };
  return serveRouter(path, router);
}

const servers = {
  cats: await mount("/api/cats", "../routes/cats.ts"),
  kennels: await mount("/api/kennels", "../routes/kennels.ts"),
  kennelMates: await mount("/api/kennel-mates", "../routes/kennelMates.ts"),
  litters: await mount("/api/litters", "../routes/litters.ts"),
  shiftReports: await mount("/api/shift-reports", "../routes/shiftReports.ts"),
  notifications: await mount("/api/notifications", "../routes/notifications.ts"),
  signTasks: await mount("/api/sign-tasks", "../routes/signTasks.ts"),
  moves: await mount("/api/kennel-move-requests", "../routes/kennelMoveRequests.ts"),
  checklists: await mount("/api/kennel-prep-checklists", "../routes/kennelPrepChecklists.ts"),
  photos: await mount("/api/photos", "../routes/photos.ts"),
  reminders: await mount("/api/reminders", "../routes/reminders.ts"),
  activity: await mount("/api/activity-log", "../routes/activityLog.ts"),
};
afterAll(() => Object.values(servers).forEach((s) => s.close()));

/** One of each record, all in the other location. */
function seedOtherLocation() {
  const kennel = db.insert("kennel", {
    locationId: OTHER,
    number: 1,
    state: "Occupied",
    deletedAt: null,
  });
  const empty = db.insert("kennel", {
    locationId: OTHER,
    number: 2,
    state: "Ready",
    deletedAt: null,
  });
  const cat = db.insert("cat", {
    locationId: OTHER,
    name: "Elsewhere",
    kennelId: kennel.id,
    kennelMatesId: null,
    litterId: null,
    active: true,
    status: "Available",
    pickedUpById: "admin",
  });
  const kennelMates = db.insert("kennelMates", {
    locationId: OTHER,
    kennelId: null,
    bonded: false,
  });
  const litter = db.insert("litter", { locationId: OTHER });
  const notification = db.insert("notification", {
    locationId: OTHER,
    type: "Manual",
    title: "Theirs",
    checklistId: null,
    resolved: false,
    dismissed: false,
  });
  const signTask = db.insert("signTask", {
    locationId: OTHER,
    catId: cat.id,
    kennelId: kennel.id,
    notificationId: notification.id,
    action: "PostPending",
    state: "Open",
  });
  const move = db.insert("kennelMoveRequest", {
    locationId: OTHER,
    catId: cat.id,
    fromKennelId: kennel.id,
    toKennelId: empty.id,
    state: "Open",
  });
  const checklist = db.insert("kennelPrepChecklist", { locationId: OTHER, createdById: "admin" });
  const action = db.insert("checklistAction", {
    checklistId: checklist.id,
    order: 0,
    actionType: "FreeText",
    completed: false,
  });
  const report = db.insert("shiftReport", {
    locationId: OTHER,
    authorId: "admin",
    status: "Submitted",
    date: new Date("2026-12-01T00:00:00Z"),
  });
  const photo = db.insert("photo", {
    locationId: OTHER,
    shiftReportId: null,
    uploadedById: "admin",
    storageKey: "x.jpg",
  });
  const reminder = db.insert("reminder", {
    locationId: OTHER,
    text: "Theirs",
    sortOrder: 1,
    active: true,
  });
  db.insert("activityLog", { locationId: OTHER, entityType: "Kennel", entityId: kennel.id });
  return {
    kennel,
    empty,
    cat,
    kennelMates,
    litter,
    notification,
    signTask,
    move,
    action,
    report,
    photo,
    reminder,
  };
}

let other: ReturnType<typeof seedOtherLocation>;

beforeEach(() => {
  db = createFakeDb();
  other = seedOtherLocation();
});

describe("lists leave out other locations' records", () => {
  const lists: [keyof typeof servers, string, string][] = [
    ["cats", "/?includeInactive=true", "cats"],
    ["kennels", "/?includeArchived=true", "kennels"],
    ["notifications", "/", "notifications"],
    ["shiftReports", "/", "shiftReports"],
    ["signTasks", "/", "signTasks"],
    ["moves", "/", "kennelMoveRequests"],
    ["reminders", "/?includeInactive=true", "reminders"],
  ];
  for (const [server, url, key] of lists) {
    test(`${server} ${url}`, async () => {
      const res = await servers[server].call("GET", url, admin);
      expect(res.status).toBe(200);
      expect(res.body[key]).toEqual([]);
    });
  }

  test("photos browse", async () => {
    const res = await servers.photos.call("GET", "/?scope=all", admin);
    expect(res.body.photos).toEqual([]);
    expect(res.body.total).toBe(0);
  });

  test("my draft and latest report", async () => {
    db.insert("shiftReport", { locationId: OTHER, authorId: "admin", status: "Draft" });
    expect(
      (await servers.shiftReports.call("GET", "/my-draft", admin)).body.shiftReport,
    ).toBeNull();
    expect((await servers.shiftReports.call("GET", "/latest", admin)).body.shiftReport).toBeNull();
  });
});

describe("lookups of other locations' records are not found", () => {
  const cases: [keyof typeof servers, string, () => string, unknown?][] = [
    ["cats", "GET", () => `/${other.cat.id}`],
    ["cats", "GET", () => `/${other.cat.id}/history`],
    ["cats", "PUT", () => `/${other.cat.id}`, { name: "Mine now", kennelId: 1 }],
    ["cats", "DELETE", () => `/${other.cat.id}`],
    ["cats", "PATCH", () => `/${other.cat.id}/dewormer`],
    ["cats", "POST", () => `/${other.cat.id}/probiotic-dose`],
    ["cats", "PATCH", () => `/${other.cat.id}/dewormer-due`, { dueDate: "2026-12-20" }],
    ["cats", "PATCH", () => `/${other.cat.id}/probiotic`, { needsProbiotic: true }],
    ["cats", "PATCH", () => `/${other.cat.id}/status`, { status: "PendingAdoption" }],
    ["cats", "PATCH", () => `/${other.cat.id}/returned-to-partner`, {}],
    ["cats", "PATCH", () => `/${other.cat.id}/confirm-pickup`],
    ["cats", "PATCH", () => `/${other.cat.id}/undo-pickup`],
    ["kennels", "PUT", () => `/${other.kennel.id}`, { number: 50, state: "Ready" }],
    ["kennels", "DELETE", () => `/${other.empty.id}`],
    ["kennels", "PATCH", () => `/${other.kennel.id}/complete-reset`],
    ["kennels", "PATCH", () => `/${other.kennel.id}/uncomplete-reset`],
    ["kennelMates", "PUT", () => `/${other.kennelMates.id}`, { bonded: false }],
    ["kennelMates", "POST", () => `/${other.kennelMates.id}/cats`, { catId: 999 }],
    ["litters", "POST", () => `/${other.litter.id}/cats`, { catId: 999 }],
    ["shiftReports", "GET", () => `/${other.report.id}`],
    ["shiftReports", "DELETE", () => `/${other.report.id}`],
    ["shiftReports", "POST", () => `/${other.report.id}/unsubmit`],
    ["notifications", "PUT", () => `/${other.notification.id}`, { title: "Mine" }],
    ["notifications", "DELETE", () => `/${other.notification.id}`],
    ["notifications", "PATCH", () => `/${other.notification.id}/resolve`, {}],
    ["notifications", "PATCH", () => `/${other.notification.id}/dismiss`, {}],
    ["notifications", "PATCH", () => `/${other.notification.id}/comment`, { comment: "hi" }],
    ["signTasks", "PATCH", () => `/${other.signTask.id}/complete`],
    ["moves", "PATCH", () => `/${other.move.id}/complete`],
    ["moves", "PATCH", () => `/${other.move.id}/cancel`],
    ["checklists", "PATCH", () => `/actions/${other.action.id}/complete`],
    ["photos", "GET", () => `/${other.photo.id}/url`],
    ["photos", "GET", () => `/${other.photo.id}/file`],
    ["photos", "GET", () => `/${other.photo.id}/download`],
    ["photos", "PUT", () => `/${other.photo.id}/tags`, { catIds: [] }],
    ["photos", "DELETE", () => `/${other.photo.id}`],
    ["reminders", "PUT", () => `/${other.reminder.id}`, { text: "Mine" }],
    ["reminders", "DELETE", () => `/${other.reminder.id}`],
    ["activity", "GET", () => `/?entityType=Cat&entityId=${other.cat.id}`],
  ];
  for (const [server, method, url, body] of cases) {
    // Named from the url's shape, since the ids only exist once each test seeds.
    const shape =
      url
        .toString()
        .match(/`([^`]*)`/)?.[1]
        ?.replace(/\$\{[^}]*\}/g, ":id") ?? "";
    test(`${server} ${method} ${shape}`, async () => {
      const res = await servers[server].call(method, url(), admin, body);
      expect(res.status).toBe(404);
    });
  }

  test("a photo from another location shows once a cat in it has moved here", async () => {
    const moved = db.insert("cat", { name: "Moved", active: true });
    db.insert("photoCatTag", { photoId: other.photo.id, catId: moved.id });

    const res = await servers.photos.call("GET", `/${other.photo.id}/url`, admin);
    expect(res.status).toBe(200);
    // Still not theirs to change.
    expect((await servers.photos.call("DELETE", `/${other.photo.id}`, admin)).status).toBe(404);
  });

  test("a kennel's activity from another location is empty", async () => {
    const res = await servers.activity.call(
      "GET",
      `/?entityType=Kennel&entityId=${other.kennel.id}`,
      admin,
    );
    expect(res.body.activity).toEqual([]);
  });
});

describe("other locations' records can't be used as references", () => {
  test("a cat can't be added into another location's kennel", async () => {
    const res = await servers.cats.call("POST", "/", admin, {
      name: "New",
      kennelId: other.empty.id,
      dewormerStatus: "NotNeeded",
      needsProbiotic: false,
    });
    expect(res.status).toBe(404);
    expect(db.where("cat", { name: "New" })).toHaveLength(0);
  });

  test("a move request can't target another location's kennel", async () => {
    const mine = db.insert("kennel", { number: 1, state: "Occupied", deletedAt: null });
    const cat = db.insert("cat", { name: "Mine", kennelId: mine.id, active: true });
    const res = await servers.moves.call("POST", "/", admin, {
      catId: cat.id,
      fromKennelId: mine.id,
      toKennelId: other.empty.id,
    });
    expect(res.status).toBe(404);
  });

  test("an announcement's checklist can't name another location's kennel", async () => {
    const res = await servers.notifications.call("POST", "/", admin, {
      title: "Reset theirs",
      tasks: [{ actionType: "ResetKennel", kennelId: other.empty.id }],
    });
    expect(res.status).toBe(404);
  });

  test("a medical concern can't be raised about another location's cat", async () => {
    const res = await servers.notifications.call("POST", "/medical-concerns", admin, {
      catId: other.cat.id,
      message: "Limping",
    });
    expect(res.status).toBe(404);
  });

  test("a shift report can't mention another location's cat", async () => {
    const res = await servers.shiftReports.call("POST", "/", admin, {
      status: "Draft",
      date: "2026-12-01",
      medicalNotes: [{ catId: other.cat.id, note: "Sneezing" }],
    });
    expect(res.status).toBe(404);
  });

  test("a litter can't take another location's cat", async () => {
    const mine = db.insert("cat", { name: "Mine", active: true, litterId: null });
    const res = await servers.litters.call("POST", "/", admin, { catIds: [mine.id, other.cat.id] });
    expect(res.status).toBe(404);
  });
});

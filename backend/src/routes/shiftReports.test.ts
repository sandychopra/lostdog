import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test";
import { ShiftReportStatus } from "shared/constants/shiftReportStatus.ts";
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

const {
  default: router,
  withoutMidDayWetFood,
  medicalNoteRows,
} = await import("./shiftReports.ts");
const server = await serveRouter("/api/shift-reports", router);
afterAll(() => server.close());

const alice = { id: "alice", role: "Volunteer" } as const;
const bob = { id: "bob", role: "Volunteer" } as const;
const admin = { id: "admin", role: "Admin" } as const;

function seedReport(authorId: string, status: string, overrides: Record<string, unknown> = {}) {
  return db.insert("shiftReport", {
    authorId,
    status,
    date: new Date("2026-11-27T00:00:00Z"),
    updatedAt: new Date("2026-11-27T12:00:00Z"),
    ...overrides,
  });
}

const draftBody = { status: ShiftReportStatus.Draft, date: "2026-11-27" };

beforeEach(() => {
  db = createFakeDb();
});

describe("POST /api/shift-reports — one open draft per user", () => {
  test("rejects a second draft while one is open, returning its id", async () => {
    const existing = seedReport(alice.id, ShiftReportStatus.Draft);

    const res = await server.call("POST", "/", alice, draftBody);

    expect(res.status).toBe(409);
    expect(res.body.draftId).toBe(existing.id);
    expect(db.rows("shiftReport")).toHaveLength(1);
  });

  test("also rejects submitting a new report directly while a draft is open", async () => {
    seedReport(alice.id, ShiftReportStatus.Draft);

    const res = await server.call("POST", "/", alice, { shiftType: "Morning", date: "2026-11-27" });

    expect(res.status).toBe(409);
  });

  test("applies to Admins too", async () => {
    seedReport(admin.id, ShiftReportStatus.Draft);

    const res = await server.call("POST", "/", admin, draftBody);

    expect(res.status).toBe(409);
  });

  test("another user's draft doesn't block a new one", async () => {
    seedReport(bob.id, ShiftReportStatus.Draft);

    const res = await server.call("POST", "/", alice, draftBody);

    expect(res.status).toBe(201);
    expect(db.where("shiftReport", { authorId: alice.id })).toEqual([
      expect.objectContaining({ status: ShiftReportStatus.Draft, submittedAt: null }),
    ]);
  });

  test("submitted reports don't count as an open draft", async () => {
    seedReport(alice.id, ShiftReportStatus.Submitted);

    const res = await server.call("POST", "/", alice, draftBody);

    expect(res.status).toBe(201);
  });

  test("serializes creates per author and location with an advisory lock before checking", async () => {
    await server.call("POST", "/", alice, draftBody);

    expect(db.rawCalls).toEqual([
      expect.objectContaining({
        sql: expect.stringContaining("pg_advisory_xact_lock"),
        values: [`draft:${alice.id}:1`],
      }),
    ]);
  });

  test("a draft at another location doesn't block a new report here", async () => {
    seedReport(alice.id, ShiftReportStatus.Draft, { locationId: 2 });

    const res = await server.call("POST", "/", alice, draftBody);

    expect(res.status).toBe(201);
  });

  test("another location's report is not found", async () => {
    const elsewhere = seedReport(alice.id, ShiftReportStatus.Submitted, { locationId: 2 });

    const res = await server.call("GET", `/${elsewhere.id}`, alice);

    expect(res.status).toBe(404);
  });

  test("requires a signed-in user", async () => {
    const res = await server.call("POST", "/", null, draftBody);

    expect(res.status).toBe(401);
  });
});

describe("GET /api/shift-reports — Submitted by filter", () => {
  function ids(body: { shiftReports: { id: number }[] }) {
    return body.shiftReports.map((r) => r.id).sort((a, b) => a - b);
  }

  test("picking a person shows their drafts and submitted reports, not anyone else's", async () => {
    const draft = seedReport(alice.id, ShiftReportStatus.Draft);
    const sent = seedReport(alice.id, ShiftReportStatus.Submitted);
    seedReport(bob.id, ShiftReportStatus.Submitted);

    const res = await server.call("GET", `/?authorId=${alice.id}`, bob);

    expect(res.status).toBe(200);
    expect(ids(res.body)).toEqual([draft.id, sent.id]);
    expect(res.body.total).toBe(2);
  });

  test("drafts still show when a person is combined with other filters", async () => {
    const draft = seedReport(alice.id, ShiftReportStatus.Draft);

    const res = await server.call("GET", `/?authorId=${alice.id}&from=2026-11-01`, bob);

    expect(ids(res.body)).toEqual([draft.id]);
  });

  test("other filters without a person stay submitted-only", async () => {
    seedReport(alice.id, ShiftReportStatus.Draft);
    const sent = seedReport(bob.id, ShiftReportStatus.Submitted);

    const res = await server.call("GET", "/?from=2026-11-01", bob);

    expect(ids(res.body)).toEqual([sent.id]);
  });

  test("rejects a repeated authorId", async () => {
    const res = await server.call("GET", "/?authorId=a&authorId=b", bob);

    expect(res.status).toBe(400);
  });

  test("lists report authors for the filter", async () => {
    const res = await server.call("GET", "/authors", bob);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ authors: expect.any(Array) });
  });
});

describe("GET /api/shift-reports/latest", () => {
  test("returns the newest submitted report from anyone, skipping drafts", async () => {
    seedReport(alice.id, ShiftReportStatus.Submitted, { date: new Date("2026-11-20T00:00:00Z") });
    const newest = seedReport(bob.id, ShiftReportStatus.Submitted);
    seedReport(alice.id, ShiftReportStatus.Draft, { date: new Date("2026-12-01T00:00:00Z") });

    const res = await server.call("GET", "/latest", alice);

    expect(res.status).toBe(200);
    expect(res.body.shiftReport.id).toBe(newest.id);
  });

  test("returns null when nothing has been submitted", async () => {
    seedReport(alice.id, ShiftReportStatus.Draft);

    const res = await server.call("GET", "/latest", alice);

    expect(res.body).toEqual({ shiftReport: null });
  });
});

describe("GET /api/shift-reports/my-draft", () => {
  test("returns the caller's own most recently edited draft", async () => {
    seedReport(alice.id, ShiftReportStatus.Draft, { updatedAt: new Date("2026-11-20T00:00:00Z") });
    const newest = seedReport(alice.id, ShiftReportStatus.Draft);
    seedReport(bob.id, ShiftReportStatus.Draft, { updatedAt: new Date("2026-12-01T00:00:00Z") });

    const res = await server.call("GET", "/my-draft", alice);

    expect(res.body.shiftReport.id).toBe(newest.id);
  });

  test("returns null when the caller has no draft", async () => {
    seedReport(bob.id, ShiftReportStatus.Draft);
    seedReport(alice.id, ShiftReportStatus.Submitted);

    const res = await server.call("GET", "/my-draft", alice);

    expect(res.body).toEqual({ shiftReport: null });
  });
});

describe("PUT /api/shift-reports/:id — author or Admin", () => {
  test("another volunteer can't edit the report", async () => {
    const report = seedReport(alice.id, ShiftReportStatus.Draft);

    const res = await server.call("PUT", `/${report.id}`, bob, draftBody);

    expect(res.status).toBe(403);
  });

  test("a submitted report can't be edited, even by its author or an Admin", async () => {
    const report = seedReport(alice.id, ShiftReportStatus.Submitted);

    for (const user of [alice, admin]) {
      const res = await server.call("PUT", `/${report.id}`, user, draftBody);
      expect(res.status).toBe(409);
    }
    expect(db.rows("shiftReport")[0]).toEqual(
      expect.objectContaining({ status: ShiftReportStatus.Submitted }),
    );
  });
});

describe("medicalNoteRows (urgent medical notes)", () => {
  test("keeps urgent, and a concern link only for a medical concern about the same cat", async () => {
    const concern = db.insert("notification", { type: "MedicalConcern", catId: 1 });
    const otherCatConcern = db.insert("notification", { type: "MedicalConcern", catId: 3 });
    const announcement = db.insert("notification", { type: "Manual", catId: 2 });

    const rows = await medicalNoteRows(db.client as never, [
      { catId: 1, note: "Wheezing", urgent: true, concernNotificationId: concern.id },
      { catId: 2, note: "Sneezing", urgent: true, concernNotificationId: announcement.id },
      { catId: 4, note: "Limping", urgent: false, concernNotificationId: otherCatConcern.id },
      { catId: 5, note: "Fine", urgent: false },
    ]);

    expect(rows).toEqual([
      { catId: 1, note: "Wheezing", urgent: true, concernNotificationId: concern.id },
      { catId: 2, note: "Sneezing", urgent: true, concernNotificationId: null },
      { catId: 4, note: "Limping", urgent: false, concernNotificationId: null },
      { catId: 5, note: "Fine", urgent: false, concernNotificationId: null },
    ]);
  });
});

describe("POST /api/shift-reports/:id/unsubmit", () => {
  const emailedAt = new Date("2026-11-27T13:00:00Z");
  function seedSubmitted(authorId: string, overrides: Record<string, unknown> = {}) {
    return seedReport(authorId, ShiftReportStatus.Submitted, {
      submittedAt: new Date("2026-11-27T12:30:00Z"),
      emailSentAt: emailedAt,
      emailAttempts: 1,
      emailLastError: null,
      resubmitted: false,
      ...overrides,
    });
  }

  test("turns the author's submitted report back into their draft and re-arms its email", async () => {
    const report = seedSubmitted(alice.id);

    const res = await server.call("POST", `/${report.id}/unsubmit`, alice);

    expect(res.status).toBe(200);
    expect(db.rows("shiftReport")[0]).toEqual(
      expect.objectContaining({
        status: ShiftReportStatus.Draft,
        submittedAt: null,
        emailSentAt: null,
        emailAttempts: 0,
        resubmitted: true,
      }),
    );
  });

  test("isn't marked resubmitted when the first email never went out", async () => {
    const report = seedSubmitted(alice.id, { emailSentAt: null });

    await server.call("POST", `/${report.id}/unsubmit`, alice);

    expect(db.rows("shiftReport")[0]).toEqual(expect.objectContaining({ resubmitted: false }));
  });

  test("only the author can unsubmit — not another volunteer, not an Admin", async () => {
    const report = seedSubmitted(alice.id);

    for (const user of [bob, admin]) {
      const res = await server.call("POST", `/${report.id}/unsubmit`, user);
      expect(res.status).toBe(403);
    }
    expect(db.rows("shiftReport")[0]).toEqual(
      expect.objectContaining({ status: ShiftReportStatus.Submitted }),
    );
  });

  test("rejects a report that's already a draft", async () => {
    const report = seedReport(alice.id, ShiftReportStatus.Draft);

    const res = await server.call("POST", `/${report.id}/unsubmit`, alice);

    expect(res.status).toBe(409);
    expect(res.body.draftId).toBeUndefined();
  });

  test("blocked while the author has another draft open, returning its id", async () => {
    const report = seedSubmitted(alice.id);
    const draft = seedReport(alice.id, ShiftReportStatus.Draft);

    const res = await server.call("POST", `/${report.id}/unsubmit`, alice);

    expect(res.status).toBe(409);
    expect(res.body.draftId).toBe(draft.id);
    expect(db.where("shiftReport", { id: report.id })[0]).toEqual(
      expect.objectContaining({ status: ShiftReportStatus.Submitted }),
    );
  });

  test("returns 404 for a missing report", async () => {
    const res = await server.call("POST", "/12345/unsubmit", alice);

    expect(res.status).toBe(404);
  });
});

describe("withoutMidDayWetFood", () => {
  const entries = [
    { entryType: "Individual", catId: 1, wetFoodAmount: "All", dryFoodAmount: "Some" },
    {
      entryType: "KennelMates",
      kennelMatesId: 2,
      dryFoodAmount: "Most",
      catDetails: [{ catId: 3, wetFoodAmount: "Some", foodNotes: "ate treats" }],
    },
  ];
  const report = (shiftType: string) =>
    ({ shiftType, catEntries: entries }) as unknown as Parameters<typeof withoutMidDayWetFood>[0];

  test("drops wet food from every entry on a Mid-day report, keeping dry food and notes", () => {
    const result = withoutMidDayWetFood(report("MidDay"));

    expect(result.catEntries).toEqual([
      expect.objectContaining({ wetFoodAmount: undefined, dryFoodAmount: "Some" }),
      expect.objectContaining({
        dryFoodAmount: "Most",
        catDetails: [{ catId: 3, wetFoodAmount: undefined, foodNotes: "ate treats" }],
      }),
    ]);
  });

  test("leaves other shifts alone", () => {
    const input = report("Morning");

    expect(withoutMidDayWetFood(input)).toBe(input);
  });
});

describe("DELETE /api/shift-reports/:id", () => {
  test("an author can discard their own draft", async () => {
    const report = seedReport(alice.id, ShiftReportStatus.Draft);

    const res = await server.call("DELETE", `/${report.id}`, alice);

    expect(res.status).toBe(200);
    expect(db.rows("shiftReport")).toHaveLength(0);
  });

  test("an author can't delete their own submitted report", async () => {
    const report = seedReport(alice.id, ShiftReportStatus.Submitted);

    const res = await server.call("DELETE", `/${report.id}`, alice);

    expect(res.status).toBe(403);
    expect(db.rows("shiftReport")).toHaveLength(1);
  });

  test("a volunteer can't discard someone else's draft", async () => {
    const report = seedReport(bob.id, ShiftReportStatus.Draft);

    const res = await server.call("DELETE", `/${report.id}`, alice);

    expect(res.status).toBe(403);
    expect(db.rows("shiftReport")).toHaveLength(1);
  });

  test("an Admin can delete any submitted report, queuing its photo files for the storage outbox", async () => {
    const report = seedReport(alice.id, ShiftReportStatus.Submitted);
    db.insert("photo", {
      shiftReportId: report.id,
      storageKey: "a.jpg",
      thumbnailKey: "a_thumb.jpg",
    });
    db.insert("photo", { shiftReportId: report.id, storageKey: "b.jpg", thumbnailKey: null });
    db.insert("photo", { shiftReportId: 999, storageKey: "other.jpg", thumbnailKey: null });

    const res = await server.call("DELETE", `/${report.id}`, admin);

    expect(res.status).toBe(200);
    expect(db.rows("shiftReport")).toHaveLength(0);
    expect(db.rows("pendingStorageDelete").map((r) => r.key)).toEqual([
      "a.jpg",
      "a_thumb.jpg",
      "b.jpg",
    ]);
  });

  test("returns 404 for a missing report", async () => {
    const res = await server.call("DELETE", "/12345", admin);

    expect(res.status).toBe(404);
  });
});

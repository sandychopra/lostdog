import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test";
import { createFakeDb, type FakeDb } from "../test/fakeDb.ts";
import { fakeAuthModule, fakeLocationModule, serveRouter } from "../test/routeHarness.ts";

// In-memory Prisma and header-based auth. Storage is never touched: deletes go
// through the PendingStorageDelete outbox and no test uploads a file.
const relations = {
  feedback: {
    comments: { table: "feedbackComment", foreignKey: "feedbackId" },
    attachments: { table: "feedbackAttachment", foreignKey: "feedbackId" },
  },
};
const defaults = {
  feedback: { status: "New", priority: null, internalNotes: null, statusChangedAt: null },
};
let db: FakeDb = createFakeDb({ relations, defaults });
mock.module("../lib/prisma.ts", () => ({
  prisma: new Proxy({}, { get: (_t, prop) => (db.client as Record<PropertyKey, unknown>)[prop] }),
}));
mock.module("../middleware/requireAuth.ts", () => fakeAuthModule);
mock.module("../middleware/requireLocation.ts", () => fakeLocationModule);

const { default: router, feedbackListWhere } = await import("./feedback.ts");
const server = await serveRouter("/api/feedback", router);
afterAll(() => server.close());

const submitter = { id: "submitter", role: "Volunteer" } as const;
const otherVolunteer = { id: "other", role: "Volunteer" } as const;
/** The dev team: the super admin, who sees every location's feedback and triages it. */
const admin = { id: "admin", role: "Admin", isSuperAdmin: true } as const;
/** An Admin of the location, but not the dev team. */
const locationAdmin = { id: "location-admin", role: "Admin" } as const;

const viewerFor = (user: { id: string; role: string; isSuperAdmin?: boolean }) => ({
  id: user.id,
  isSuperAdmin: !!user.isSuperAdmin,
  locationId: 1,
  isLocationAdmin: user.role === "Admin",
});

let feedbackId: number;

beforeEach(() => {
  db = createFakeDb({ relations, defaults });
  feedbackId = db.insert("feedback", {
    type: "Bug",
    title: "Save spins",
    description: "Forever",
    submittedById: submitter.id,
    internalNotes: "Probably the photo queue",
    createdAt: new Date("2026-11-30T12:00:00Z"),
  }).id;
  db.insert("feedback", {
    type: "Enhancement",
    title: "Dark mode",
    description: "Please",
    submittedById: otherVolunteer.id,
    createdAt: new Date("2026-11-29T12:00:00Z"),
  });
});

describe("GET /api/feedback — visibility", () => {
  test("a volunteer sees only their own items, without internal notes", async () => {
    const res = await server.call("GET", "/", submitter);

    expect(res.status).toBe(200);
    expect(res.body.total).toBe(1);
    expect(res.body.feedback.map((f: { title: string }) => f.title)).toEqual(["Save spins"]);
    expect(res.body.feedback[0]).not.toHaveProperty("internalNotes");
  });

  test("a volunteer can't widen the list with submittedById", async () => {
    const res = await server.call("GET", `/?submittedById=${otherVolunteer.id}`, submitter);

    expect(res.body.feedback.map((f: { title: string }) => f.title)).toEqual(["Save spins"]);
  });

  test("a location Admin sees everyone's at their location, without internal notes", async () => {
    db.insert("feedback", {
      type: "Bug",
      title: "Elsewhere",
      description: "Another store",
      submittedById: otherVolunteer.id,
      locationId: 2,
      createdAt: new Date("2026-11-28T12:00:00Z"),
    });

    const res = await server.call("GET", "/", locationAdmin);

    expect(res.body.feedback.map((f: { title: string }) => f.title)).toEqual([
      "Save spins",
      "Dark mode",
    ]);
    expect(res.body.feedback[0]).not.toHaveProperty("internalNotes");
  });

  test("a location Admin can't open another location's item (404)", async () => {
    const elsewhere = db.insert("feedback", {
      type: "Bug",
      title: "Elsewhere",
      description: "Another store",
      submittedById: otherVolunteer.id,
      locationId: 2,
    });

    const res = await server.call("GET", `/${elsewhere.id}`, locationAdmin);

    expect(res.status).toBe(404);
  });

  test("the dev team sees every location's, with internal notes", async () => {
    db.insert("feedback", {
      type: "Bug",
      title: "Elsewhere",
      description: "Another store",
      submittedById: otherVolunteer.id,
      locationId: 2,
      createdAt: new Date("2026-11-28T12:00:00Z"),
    });
    const all = await server.call("GET", "/", admin);
    expect(all.body.total).toBe(3);
    const filtered = await server.call("GET", "/?locationId=2", admin);
    expect(filtered.body.feedback.map((f: { title: string }) => f.title)).toEqual(["Elsewhere"]);
  });

  test("the dev team sees everyone's, newest first, with internal notes", async () => {
    const res = await server.call("GET", "/", admin);

    expect(res.body.total).toBe(2);
    expect(res.body.feedback.map((f: { title: string }) => f.title)).toEqual([
      "Save spins",
      "Dark mode",
    ]);
    expect(res.body.feedback[0].internalNotes).toBe("Probably the photo queue");
  });

  test("an Admin can filter by submitter and type", async () => {
    const res = await server.call(
      "GET",
      `/?submittedById=${otherVolunteer.id}&type=Enhancement`,
      admin,
    );

    expect(res.body.feedback.map((f: { title: string }) => f.title)).toEqual(["Dark mode"]);
  });

  test("rejects an invalid filter value", async () => {
    const res = await server.call("GET", "/?status=Closed", admin);

    expect(res.status).toBe(400);
  });
});

describe("feedbackListWhere", () => {
  test("open means New, Under review or Planned", () => {
    const where = feedbackListWhere({ status: "open" }, viewerFor(admin));
    expect(where).toEqual({ AND: [{ status: { in: ["New", "UnderReview", "Planned"] } }] });
  });

  test("text search matches title or description, case-insensitively", () => {
    const where = feedbackListWhere({ q: " spin " }, viewerFor(submitter));
    expect(where).toEqual({
      AND: [
        { locationId: 1 },
        { submittedById: submitter.id },
        {
          OR: [
            { title: { contains: "spin", mode: "insensitive" } },
            { description: { contains: "spin", mode: "insensitive" } },
          ],
        },
      ],
    });
  });

  test("from/to bound createdAt, with to exclusive", () => {
    const where = feedbackListWhere(
      { from: "2026-11-30T05:00:00.000Z", to: "2026-12-01T05:00:00.000Z" },
      viewerFor(admin),
    );
    expect(where).toEqual({
      AND: [
        {
          createdAt: {
            gte: new Date("2026-11-30T05:00:00.000Z"),
            lt: new Date("2026-12-01T05:00:00.000Z"),
          },
        },
      ],
    });
  });

  test("returns null for a bad date", () => {
    expect(feedbackListWhere({ from: "yesterday" }, viewerFor(admin))).toBeNull();
  });
});

describe("GET /api/feedback/:id", () => {
  test("another volunteer gets 404, not 403", async () => {
    const res = await server.call("GET", `/${feedbackId}`, otherVolunteer);

    expect(res.status).toBe(404);
  });

  test("the submitter gets it with comments but without internal notes", async () => {
    db.insert("feedbackComment", { feedbackId, authorId: admin.id, body: "Looking into it" });

    const res = await server.call("GET", `/${feedbackId}`, submitter);

    expect(res.status).toBe(200);
    expect(res.body.feedback.comments.map((c: { body: string }) => c.body)).toEqual([
      "Looking into it",
    ]);
    expect(res.body.feedback).not.toHaveProperty("internalNotes");
  });

  test("the dev team sees internal notes", async () => {
    const res = await server.call("GET", `/${feedbackId}`, admin);

    expect(res.body.feedback.internalNotes).toBe("Probably the photo queue");
  });
});

describe("POST /api/feedback", () => {
  test("creates a New item owned by the caller", async () => {
    const res = await server.call("POST", "/", otherVolunteer, {
      type: "Bug",
      title: "Photo won't load",
      description: "On the cats page",
      pageUrl: "/cats",
    });

    expect(res.status).toBe(201);
    const row = db.get("feedback", res.body.feedback.id);
    expect(row.submittedById).toBe(otherVolunteer.id);
    expect(row.status).toBe("New");
    expect(row.pageUrl).toBe("/cats");
  });

  test("rejects a missing title", async () => {
    const res = await server.call("POST", "/", submitter, { type: "Bug", description: "x" });

    expect(res.status).toBe(400);
  });
});

describe("editing and deleting — submitter only while New", () => {
  const edit = { type: "Bug", title: "Save spins on Mid-day", description: "Forever" };

  test("the submitter can edit while New", async () => {
    const res = await server.call("PUT", `/${feedbackId}`, submitter, edit);

    expect(res.status).toBe(200);
    expect(db.get("feedback", feedbackId).title).toBe("Save spins on Mid-day");
  });

  test("the submitter can't edit once it's under review", async () => {
    db.get("feedback", feedbackId).status = "UnderReview";

    const res = await server.call("PUT", `/${feedbackId}`, submitter, edit);

    expect(res.status).toBe(409);
  });

  test("another volunteer can't edit it (404)", async () => {
    const res = await server.call("PUT", `/${feedbackId}`, otherVolunteer, edit);

    expect(res.status).toBe(404);
  });

  test("deleting queues the screenshots' files", async () => {
    db.insert("feedbackAttachment", {
      feedbackId,
      uploadedById: submitter.id,
      storageKey: "feedback/1/a.png",
      thumbnailKey: "feedback/1/a_thumb.jpg",
    });

    const res = await server.call("DELETE", `/${feedbackId}`, submitter);

    expect(res.status).toBe(200);
    expect(db.rows("feedback").map((f) => f.id)).not.toContain(feedbackId);
    expect(db.rows("pendingStorageDelete").map((r) => r.key)).toEqual([
      "feedback/1/a.png",
      "feedback/1/a_thumb.jpg",
    ]);
  });

  test("the submitter can't delete once planned, but the dev team can", async () => {
    db.get("feedback", feedbackId).status = "Planned";

    expect((await server.call("DELETE", `/${feedbackId}`, submitter)).status).toBe(409);
    expect((await server.call("DELETE", `/${feedbackId}`, admin)).status).toBe(200);
  });

  test("screenshots can't be added once under review", async () => {
    db.get("feedback", feedbackId).status = "UnderReview";

    const res = await server.call("POST", `/${feedbackId}/attachments`, submitter);

    expect(res.status).toBe(409);
  });
});

describe("PATCH /api/feedback/:id/admin", () => {
  test("a volunteer can't triage", async () => {
    const res = await server.call("PATCH", `/${feedbackId}/admin`, submitter, { status: "Done" });

    expect(res.status).toBe(403);
  });

  test("a location Admin can't triage", async () => {
    const res = await server.call("PATCH", `/${feedbackId}/admin`, locationAdmin, {
      status: "Done",
    });

    expect(res.status).toBe(403);
  });

  test("the dev team sets status, priority and notes, stamping statusChangedAt", async () => {
    const res = await server.call("PATCH", `/${feedbackId}/admin`, admin, {
      status: "Planned",
      priority: "High",
      internalNotes: "",
    });

    expect(res.status).toBe(200);
    const row = db.get("feedback", feedbackId);
    expect(row.status).toBe("Planned");
    expect(row.priority).toBe("High");
    expect(row.internalNotes).toBeNull();
    expect(row.statusChangedAt).toBeInstanceOf(Date);
  });

  test("leaves statusChangedAt alone when the status doesn't change", async () => {
    await server.call("PATCH", `/${feedbackId}/admin`, admin, { status: "New", priority: "Low" });

    expect(db.get("feedback", feedbackId).statusChangedAt).toBeNull();
  });
});

describe("comments", () => {
  test("the submitter can reply even after it's done", async () => {
    db.get("feedback", feedbackId).status = "Done";

    const res = await server.call("POST", `/${feedbackId}/comments`, submitter, {
      body: "Thanks!",
    });

    expect(res.status).toBe(201);
    expect(db.rows("feedbackComment").map((c) => c.body)).toEqual(["Thanks!"]);
  });

  test("another volunteer can't reply (404)", async () => {
    const res = await server.call("POST", `/${feedbackId}/comments`, otherVolunteer, {
      body: "Hi",
    });

    expect(res.status).toBe(404);
  });

  test("only the author or the dev team can delete a reply", async () => {
    const comment = db.insert("feedbackComment", {
      feedbackId,
      authorId: admin.id,
      body: "Fixed in next release",
    });

    expect(
      (await server.call("DELETE", `/${feedbackId}/comments/${comment.id}`, submitter)).status,
    ).toBe(403);
    expect(
      (await server.call("DELETE", `/${feedbackId}/comments/${comment.id}`, admin)).status,
    ).toBe(200);
    expect(db.rows("feedbackComment")).toHaveLength(0);
  });
});

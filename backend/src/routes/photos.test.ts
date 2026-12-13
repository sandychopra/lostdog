import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test";
import sharp from "sharp";
import { createFakeDb, type FakeDb } from "../test/fakeDb.ts";
import { fakeAuthModule, fakeLocationModule, serveRouter } from "../test/routeHarness.ts";

// In-memory Prisma and header-based auth; storage is never called by DELETE
// (files go through the PendingStorageDelete outbox), so nothing leaves the process.
let db: FakeDb = createFakeDb();
mock.module("../lib/prisma.ts", () => ({
  prisma: new Proxy({}, { get: (_t, prop) => (db.client as Record<PropertyKey, unknown>)[prop] }),
}));
mock.module("../middleware/requireAuth.ts", () => fakeAuthModule);
mock.module("../middleware/requireLocation.ts", () => fakeLocationModule);
// Uploads write to an in-memory map instead of disk or a bucket.
const stored = new Map<string, Buffer>();
mock.module("../lib/storage.ts", () => ({
  storage: {
    put: async (key: string, data: Buffer) => void stored.set(key, data),
    get: async () => null,
    delete: async (key: string) => void stored.delete(key),
    signedUrl: async () => null,
    list: async function* () {},
  },
}));

const { default: router } = await import("./photos.ts");
const server = await serveRouter("/api/photos", router);
afterAll(() => server.close());

const uploader = { id: "uploader", role: "Volunteer" } as const;
const otherVolunteer = { id: "other", role: "Volunteer" } as const;
const admin = { id: "admin", role: "Admin" } as const;

let photoId: number;

beforeEach(() => {
  db = createFakeDb();
  stored.clear();
  photoId = db.insert("photo", {
    shiftReportId: 1,
    uploadedById: uploader.id,
    storageKey: "photos/1.jpg",
    thumbnailKey: "photos/1_thumb.jpg",
  }).id;
});

describe("DELETE /api/photos/:id — uploader or Admin", () => {
  test("the uploader can delete their photo and both files are queued for deletion", async () => {
    const res = await server.call("DELETE", `/${photoId}`, uploader);

    expect(res.status).toBe(200);
    expect(db.rows("photo")).toHaveLength(0);
    expect(db.rows("pendingStorageDelete").map((r) => r.key)).toEqual([
      "photos/1.jpg",
      "photos/1_thumb.jpg",
    ]);
  });

  test("an Admin can delete anyone's photo", async () => {
    const res = await server.call("DELETE", `/${photoId}`, admin);

    expect(res.status).toBe(200);
    expect(db.rows("photo")).toHaveLength(0);
  });

  test("another volunteer can't delete it, and nothing is queued", async () => {
    const res = await server.call("DELETE", `/${photoId}`, otherVolunteer);

    expect(res.status).toBe(403);
    expect(db.rows("photo")).toHaveLength(1);
    expect(db.rows("pendingStorageDelete")).toHaveLength(0);
  });

  test("returns 404 for a missing photo", async () => {
    const res = await server.call("DELETE", "/9999", admin);

    expect(res.status).toBe(404);
  });

  test("requires a signed-in user", async () => {
    const res = await server.call("DELETE", `/${photoId}`, null);

    expect(res.status).toBe(401);
  });
});

describe("Admin-only downloads", () => {
  test("a volunteer can't download an original", async () => {
    const res = await server.call("GET", `/${photoId}/download`, uploader);

    expect(res.status).toBe(403);
  });

  test("a volunteer can't download a zip", async () => {
    const res = await server.call("GET", "/download-zip", uploader);

    expect(res.status).toBe(403);
  });
});

describe("GET /api/photos — browse filters", () => {
  test("returns the page and the total", async () => {
    const res = await server.call("GET", "/?scope=all", uploader);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ photos: expect.any(Array), total: expect.any(Number) });
  });

  test("rejects an unknown scope or a bad date", async () => {
    expect((await server.call("GET", "/?scope=bogus", uploader)).status).toBe(400);
    expect((await server.call("GET", "/?from=nope", uploader)).status).toBe(400);
  });

  test("the zip rejects the same bad filters", async () => {
    expect((await server.call("GET", "/download-zip?scope=bogus", admin)).status).toBe(400);
  });

  test("lists uploaders for the uploader filter", async () => {
    const res = await server.call("GET", "/uploaders", uploader);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ uploaders: expect.any(Array) });
  });
});

const png = await sharp({
  create: { width: 2, height: 2, channels: 3, background: "#fff" },
})
  .png()
  .toBuffer();

describe("POST /api/photos — standalone upload from the Photos page", () => {
  function upload(as: { id: string; role: string }, fields: Record<string, string>) {
    const form = new FormData();
    form.append("photo", new Blob([png], { type: "image/png" }), "cat.png");
    for (const [k, v] of Object.entries(fields)) form.append(k, v);
    return fetch(`${server.url}/`, {
      method: "POST",
      headers: { "x-test-user-id": as.id, "x-test-user-role": as.role },
      body: form,
    });
  }

  test("any volunteer can upload a photo with no report, tagged with cats", async () => {
    db.insert("cat", { name: "Oreo" });
    const cat = db.rows("cat")[0]!;

    const res = await upload(otherVolunteer, {
      catIds: JSON.stringify([cat.id]),
      clientUploadId: "standalone-1",
    });

    expect(res.status).toBe(201);
    const photo = db.where("photo", { clientUploadId: "standalone-1" })[0]!;
    expect(photo.shiftReportId).toBeNull();
    expect(photo.uploadedById).toBe(otherVolunteer.id);
    expect(photo.storageKey).toStartWith("standalone-photos/");
    expect(photo.tags).toEqual({ create: [{ catId: cat.id }] });
    expect(stored.has(photo.storageKey as string)).toBe(true);
  });

  test("a retried standalone upload returns the stored photo instead of a copy", async () => {
    const first = await upload(otherVolunteer, { clientUploadId: "standalone-2" });
    const again = await upload(otherVolunteer, { clientUploadId: "standalone-2" });

    expect(first.status).toBe(201);
    expect(again.status).toBe(200);
    expect(db.where("photo", { clientUploadId: "standalone-2" })).toHaveLength(1);
  });

  test("a cat entry needs a report", async () => {
    const res = await upload(otherVolunteer, { catEntryId: "5" });

    expect(res.status).toBe(400);
    expect(stored.size).toBe(0);
  });

  test("adding to someone else's report is still author-or-Admin only", async () => {
    db.insert("shiftReport", { authorId: uploader.id, status: "Draft" });
    const report = db.rows("shiftReport")[0]!;

    const res = await upload(otherVolunteer, { shiftReportId: String(report.id) });

    expect(res.status).toBe(403);
  });
});

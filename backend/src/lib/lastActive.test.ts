import { beforeEach, describe, expect, mock, test } from "bun:test";
import { createFakeDb, type FakeDb } from "../test/fakeDb.ts";

let db: FakeDb = createFakeDb();
mock.module("./prisma.ts", () => ({
  prisma: new Proxy({}, { get: (_t, prop) => (db.client as Record<PropertyKey, unknown>)[prop] }),
}));

const { touchLastActive, resetLastActiveCache, LAST_ACTIVE_INTERVAL_MS } =
  await import("./lastActive.ts");

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  db = createFakeDb();
  resetLastActiveCache();
  db.insert("user", { id: "vol", name: "Volunteer", lastActiveAt: null });
});

describe("touchLastActive", () => {
  test("records the first request", async () => {
    const now = Date.parse("2026-11-29T12:00:00Z");
    touchLastActive("vol", now);
    await flush();
    expect(db.where("user", { id: "vol" })[0]?.lastActiveAt).toEqual(new Date(now));
  });

  test("writes at most once per interval", async () => {
    const start = Date.parse("2026-11-29T12:00:00Z");
    touchLastActive("vol", start);
    await flush();
    touchLastActive("vol", start + LAST_ACTIVE_INTERVAL_MS - 1);
    await flush();
    expect(db.where("user", { id: "vol" })[0]?.lastActiveAt).toEqual(new Date(start));

    touchLastActive("vol", start + LAST_ACTIVE_INTERVAL_MS);
    await flush();
    expect(db.where("user", { id: "vol" })[0]?.lastActiveAt).toEqual(
      new Date(start + LAST_ACTIVE_INTERVAL_MS),
    );
  });

  test("skips the write when another process already recorded it recently", async () => {
    const recent = new Date(Date.parse("2026-11-29T12:00:00Z"));
    db.where("user", { id: "vol" })[0]!.lastActiveAt = recent;
    touchLastActive("vol", recent.getTime() + 1000);
    await flush();
    expect(db.where("user", { id: "vol" })[0]?.lastActiveAt).toEqual(recent);
  });
});

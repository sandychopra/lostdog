import { describe, expect, test } from "bun:test";
import { photoBrowseWhere, visiblePhoto } from "./photoBrowse.ts";
import { submittedOnly } from "./reportQueries.ts";

const submitted = visiblePhoto;

describe("photoBrowseWhere", () => {
  test("defaults to visible photos tagged with at least one active cat", () => {
    expect(photoBrowseWhere({}, 1)).toEqual({
      AND: [{ locationId: 1 }, submitted, { tags: { some: { cat: { active: true } } } }],
    });
  });

  test("each scope maps to its tag filter", () => {
    expect(photoBrowseWhere({ scope: "left" }, 1)?.AND).toContainEqual({
      tags: { some: { cat: { active: false } } },
    });
    expect(photoBrowseWhere({ scope: "unassigned" }, 1)?.AND).toContainEqual({
      tags: { none: {} },
    });
    expect(photoBrowseWhere({ scope: "all" }, 1)).toEqual({
      AND: [{ locationId: 1 }, submitted, {}],
    });
  });

  test("combines cat, date range and uploader with the scope", () => {
    expect(
      photoBrowseWhere(
        {
          scope: "left",
          catId: "4",
          from: "2026-10-01",
          to: "2026-10-31",
          uploadedById: "u1",
        },
        1,
      ),
    ).toEqual({
      AND: [
        { locationId: 1 },
        submitted,
        { tags: { some: { cat: { active: false } } } },
        { tags: { some: { catId: 4 } } },
        {
          OR: [
            {
              shiftReport: {
                date: {
                  gte: new Date("2026-10-01T00:00:00.000Z"),
                  lte: new Date("2026-10-31T00:00:00.000Z"),
                },
              },
            },
            // A standalone photo goes by its upload time, through the end of `to`.
            {
              shiftReportId: null,
              uploadedAt: {
                gte: new Date("2026-10-01T00:00:00.000Z"),
                lt: new Date("2026-11-01T00:00:00.000Z"),
              },
            },
          ],
        },
        { uploadedById: "u1" },
      ],
    });
  });

  test("shows submitted reports' photos and standalone photos, never drafts'", () => {
    expect(visiblePhoto).toEqual({
      OR: [{ shiftReport: submittedOnly }, { shiftReportId: null }],
    });
  });

  test("rejects invalid values", () => {
    expect(photoBrowseWhere({ scope: "bogus" }, 1)).toBeNull();
    expect(photoBrowseWhere({ catId: "abc" }, 1)).toBeNull();
    expect(photoBrowseWhere({ from: "2026-02-31" }, 1)).toBeNull();
    expect(photoBrowseWhere({ uploadedById: ["a", "b"] }, 1)).toBeNull();
  });
});

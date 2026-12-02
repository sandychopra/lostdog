import { describe, expect, test } from "bun:test";
import { photoBrowseWhere } from "./photoBrowse.ts";
import { submittedOnly } from "./reportQueries.ts";

const submitted = { shiftReport: submittedOnly };

describe("photoBrowseWhere", () => {
  test("defaults to photos tagged with at least one active cat, submitted reports only", () => {
    expect(photoBrowseWhere({})).toEqual({
      AND: [submitted, { tags: { some: { cat: { active: true } } } }],
    });
  });

  test("each scope maps to its tag filter", () => {
    expect(photoBrowseWhere({ scope: "left" })?.AND).toContainEqual({
      tags: { some: { cat: { active: false } } },
    });
    expect(photoBrowseWhere({ scope: "unassigned" })?.AND).toContainEqual({
      tags: { none: {} },
    });
    expect(photoBrowseWhere({ scope: "all" })).toEqual({ AND: [submitted, {}] });
  });

  test("combines cat, date range and uploader with the scope", () => {
    expect(
      photoBrowseWhere({
        scope: "left",
        catId: "4",
        from: "2026-10-01",
        to: "2026-10-31",
        uploadedById: "u1",
      }),
    ).toEqual({
      AND: [
        submitted,
        { tags: { some: { cat: { active: false } } } },
        { tags: { some: { catId: 4 } } },
        {
          shiftReport: {
            date: {
              gte: new Date("2026-10-01T00:00:00.000Z"),
              lte: new Date("2026-10-31T00:00:00.000Z"),
            },
          },
        },
        { uploadedById: "u1" },
      ],
    });
  });

  test("rejects invalid values", () => {
    expect(photoBrowseWhere({ scope: "bogus" })).toBeNull();
    expect(photoBrowseWhere({ catId: "abc" })).toBeNull();
    expect(photoBrowseWhere({ from: "2026-02-31" })).toBeNull();
    expect(photoBrowseWhere({ uploadedById: ["a", "b"] })).toBeNull();
  });
});

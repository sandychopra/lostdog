import { describe, expect, test } from "bun:test";
import { buildPhotoFilename } from "./photoFilename.ts";

describe("buildPhotoFilename", () => {
  test("names a report photo by report date, shift and cats", () => {
    expect(
      buildPhotoFilename({
        date: new Date("2026-12-04T00:00:00Z"),
        shiftType: "Evening",
        catNames: ["Hocus", "Pocus"],
        storageKey: "shift-reports/1/abc-cat.JPG",
      }),
    ).toBe("2026-12-04_Evening_Hocus-Pocus.jpg");
  });

  test("names a standalone photo by upload date with 'upload' for the shift", () => {
    expect(
      buildPhotoFilename({
        date: new Date("2026-12-05T15:30:00Z"),
        shiftType: null,
        standalone: true,
        catNames: [],
        storageKey: "standalone-photos/abc-cat.png",
      }),
    ).toBe("2026-12-05_upload_unassigned.png");
  });
});

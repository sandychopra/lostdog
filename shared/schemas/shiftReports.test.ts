import { describe, expect, test } from "bun:test";
import {
  createShiftReportSchema,
  draftShiftReportSchema,
  isCatEntryUntouched,
  UNTOUCHED_ENTRY_MESSAGE,
} from "./shiftReports.ts";

const base = { shiftType: "Morning", date: "2026-11-27" };

const individual = (overrides: Record<string, unknown> = {}) => ({
  entryType: "Individual",
  catId: 1,
  fecalScores: [4],
  pee: true,
  dryFoodAmount: "All",
  wetFoodAmount: "Some",
  ...overrides,
});

const kennelMates = (overrides: Record<string, unknown> = {}) => ({
  entryType: "KennelMates",
  kennelMatesId: 1,
  fecalScores: [3],
  pee: true,
  dryFoodAmount: "Most",
  catDetails: [
    { catId: 1, wetFoodAmount: "All" },
    { catId: 2, wetFoodAmount: "Some" },
  ],
  ...overrides,
});

const messages = (result: { error?: { issues: { message: string }[] } }) =>
  result.error?.issues.map((i) => i.message) ?? [];

describe("createShiftReportSchema (submit)", () => {
  test("accepts a minimal report and fills array defaults", () => {
    const result = createShiftReportSchema.safeParse(base);

    expect(result.success).toBe(true);
    expect(result.data).toMatchObject({
      isSplitShift: false,
      catEntries: [],
      meetAndGreets: [],
      playGroups: [],
      medicalNotes: [],
      kennelsStatus: [],
    });
  });

  test("parses the date as UTC midnight", () => {
    expect(createShiftReportSchema.parse(base).date.toISOString()).toBe("2026-11-27T00:00:00.000Z");
  });

  test.each([undefined, ""])("requires a shift type (got %p)", (shiftType) => {
    const result = createShiftReportSchema.safeParse({ ...base, shiftType });

    expect(messages(result)).toContain("Select a shift type");
  });

  test("rejects a blank date", () => {
    expect(createShiftReportSchema.safeParse({ ...base, date: "" }).success).toBe(false);
  });

  test("split shift doesn't apply to Mid-day", () => {
    const result = createShiftReportSchema.safeParse({
      ...base,
      shiftType: "MidDay",
      isSplitShift: true,
      splitShiftPosition: "First",
    });

    expect(messages(result)).toContain("Split shift only applies to Morning or Evening");
  });

  test("a split shift needs First or Second", () => {
    const result = createShiftReportSchema.safeParse({
      ...base,
      isSplitShift: true,
      splitShiftPosition: "",
    });

    expect(messages(result)).toContain("Select First or Second shift");
  });

  test("an untouched cat card can't be submitted", () => {
    const result = createShiftReportSchema.safeParse({
      ...base,
      catEntries: [
        { entryType: "Individual", catId: 1, fecalScores: [], pee: null, peePoopNotes: "" },
      ],
    });

    // Just the one card-level message, not one per missing field.
    expect(messages(result)).toEqual([UNTOUCHED_ENTRY_MESSAGE]);
  });

  test("None can't be combined with fecal scores", () => {
    const result = createShiftReportSchema.safeParse({
      ...base,
      catEntries: [individual({ fecalEmpty: true, fecalScores: [3] })],
    });

    expect(messages(result)).toContain("None can't be combined with fecal scores");
  });

  test("None on its own answers the fecal score", () => {
    const result = createShiftReportSchema.safeParse({
      ...base,
      catEntries: [individual({ fecalEmpty: true, fecalScores: [] })],
    });

    expect(result.success).toBe(true);
  });

  test.each([[[0]], [[8]], [[2.5]], [[3, 3]]])("rejects fecal scores %p", (fecalScores) => {
    const result = createShiftReportSchema.safeParse({
      ...base,
      catEntries: [individual({ fecalScores })],
    });

    expect(result.success).toBe(false);
  });

  test("a blank food amount select is treated as not answered", () => {
    const result = createShiftReportSchema.parse({
      ...base,
      shiftType: "MidDay",
      catEntries: [individual({ dryFoodAmount: "None", wetFoodAmount: "" })],
    });

    expect(result.catEntries[0]).toMatchObject({ dryFoodAmount: "None", wetFoodAmount: undefined });
  });

  describe("every cat card needs its litter box and food answers", () => {
    const issuesFor = (data: unknown) =>
      createShiftReportSchema
        .safeParse(data)
        .error?.issues.map((i) => ({ path: i.path.join("."), message: i.message })) ?? [];

    test("a fully answered individual and group card submit", () => {
      expect(
        createShiftReportSchema.safeParse({ ...base, catEntries: [individual(), kennelMates()] })
          .success,
      ).toBe(true);
    });

    test("No pee is an answer", () => {
      const result = createShiftReportSchema.safeParse({
        ...base,
        catEntries: [individual({ pee: false })],
      });

      expect(result.success).toBe(true);
      expect(result.data?.catEntries[0]?.pee).toBe(false);
    });

    test("flags each missing answer on an individual card, notes stay optional", () => {
      const issues = issuesFor({
        ...base,
        catEntries: [
          individual({
            fecalScores: [],
            pee: undefined,
            dryFoodAmount: "",
            wetFoodAmount: undefined,
            foodNotes: "Ate slowly",
          }),
        ],
      });

      expect(issues).toEqual([
        { path: "catEntries.0.fecalScores", message: "Pick a fecal score or None" },
        { path: "catEntries.0.pee", message: "Pick Pee or No pee" },
        { path: "catEntries.0.dryFoodAmount", message: "Pick a dry food amount" },
        { path: "catEntries.0.wetFoodAmount", message: "Pick a wet food amount" },
      ]);
    });

    test("a group card needs the shared answers and each kennel mate's wet food", () => {
      const issues = issuesFor({
        ...base,
        catEntries: [
          individual(),
          kennelMates({
            pee: null,
            dryFoodAmount: undefined,
            catDetails: [{ catId: 1, wetFoodAmount: "All" }, { catId: 2 }],
          }),
        ],
      });

      expect(issues).toEqual([
        { path: "catEntries.1.pee", message: "Pick Pee or No pee" },
        { path: "catEntries.1.dryFoodAmount", message: "Pick a dry food amount" },
        { path: "catEntries.1.catDetails.1.wetFoodAmount", message: "Pick a wet food amount" },
      ]);
    });

    test("a Mid-day report doesn't need wet food", () => {
      const result = createShiftReportSchema.safeParse({
        ...base,
        shiftType: "MidDay",
        catEntries: [
          individual({ wetFoodAmount: undefined }),
          kennelMates({ catDetails: [{ catId: 1 }, { catId: 2 }] }),
        ],
      });

      expect(result.success).toBe(true);
    });

    test("a draft can leave any of them blank", () => {
      const result = draftShiftReportSchema.safeParse({
        ...base,
        catEntries: [
          individual({ fecalScores: [], pee: null, dryFoodAmount: undefined }),
          kennelMates({ pee: undefined, catDetails: [{ catId: 1 }] }),
        ],
      });

      expect(result.success).toBe(true);
      expect(result.data?.catEntries[1]?.pee).toBeNull();
    });
  });

  test("a group entry needs at least one cat when submitted", () => {
    const result = createShiftReportSchema.safeParse({
      ...base,
      catEntries: [kennelMates({ catDetails: [] })],
    });

    expect(messages(result)).toContain("Add at least one cat");
  });

  test("a group entry can't list the same cat twice", () => {
    const result = createShiftReportSchema.safeParse({
      ...base,
      catEntries: [kennelMates({ catDetails: [{ catId: 1 }, { catId: 1 }] })],
    });

    expect(messages(result)).toContain("Cats must be distinct within a kennel mates entry");
  });

  test("a meet-and-greet must tag a cat when submitted", () => {
    const result = createShiftReportSchema.safeParse({
      ...base,
      meetAndGreets: [{ note: "Family of four", catIds: [] }],
    });

    expect(messages(result)).toContain("Tag at least one cat");
  });

  test("allows only one medical note per cat", () => {
    const result = createShiftReportSchema.safeParse({
      ...base,
      medicalNotes: [
        { catId: 1, note: "Sneezing" },
        { catId: 1, note: "Still sneezing" },
      ],
    });

    expect(messages(result)).toContain("Only one medical note per cat");
  });

  test("a submitted medical note needs text", () => {
    const result = createShiftReportSchema.safeParse({
      ...base,
      medicalNotes: [{ catId: 1, note: "   " }],
    });

    expect(messages(result)).toContain("Write the note");
  });

  test("volunteers can't report a kennel as Planned", () => {
    const result = createShiftReportSchema.safeParse({
      ...base,
      kennelsStatus: [{ kennelId: 1, reportedState: "Planned" }],
    });

    expect(result.success).toBe(false);
  });

  test("each kennel is reported at most once", () => {
    const result = createShiftReportSchema.safeParse({
      ...base,
      kennelsStatus: [
        { kennelId: 1, reportedState: "Ready" },
        { kennelId: 1, reportedState: "Occupied" },
      ],
    });

    expect(messages(result)).toContain("Kennels must be distinct");
  });

  test("blank shift-level notes become undefined", () => {
    const result = createShiftReportSchema.parse({ ...base, cleaningNotes: "  ", otherNotes: "" });

    expect(result.cleaningNotes).toBeUndefined();
    expect(result.otherNotes).toBeUndefined();
  });
});

describe("draftShiftReportSchema (save in progress)", () => {
  test("a draft can be saved before a shift type is picked", () => {
    expect(draftShiftReportSchema.safeParse({ date: "2026-11-27", shiftType: "" }).success).toBe(
      true,
    );
  });

  test("a draft keeps incomplete pieces: untouched cards, empty groups, untagged meet-and-greets, half-written notes", () => {
    const result = draftShiftReportSchema.safeParse({
      ...base,
      isSplitShift: true,
      catEntries: [individual({ fecalScores: [] }), kennelMates({ catDetails: [], pee: false })],
      meetAndGreets: [{ catIds: [] }],
      medicalNotes: [{ catId: 1 }],
    });

    expect(result.success).toBe(true);
    expect(result.data?.medicalNotes[0]?.note).toBe("");
  });

  test("a draft still rejects internally inconsistent data", () => {
    const result = draftShiftReportSchema.safeParse({
      ...base,
      catEntries: [individual({ fecalEmpty: true, fecalScores: [2] })],
      kennelsStatus: [
        { kennelId: 1, reportedState: "Ready" },
        { kennelId: 1, reportedState: "Ready" },
      ],
    });

    expect(messages(result)).toEqual(
      expect.arrayContaining([
        "None can't be combined with fecal scores",
        "Kennels must be distinct",
      ]),
    );
  });
});

describe("isCatEntryUntouched", () => {
  test("an empty entry is untouched", () => {
    expect(isCatEntryUntouched({ fecalScores: [], fecalEmpty: false, pee: null })).toBe(true);
  });

  test("whitespace-only notes don't count as recorded", () => {
    expect(isCatEntryUntouched({ foodNotes: "   ", peePoopNotes: "" })).toBe(true);
  });

  test.each([
    [{ pee: true }],
    [{ pee: false }],
    [{ fecalEmpty: true }],
    [{ fecalScores: [5] }],
    [{ dryFoodAmount: "Some" }],
    [{ foodNotes: "Ate slowly" }],
    [{ catDetails: [{ wetFoodAmount: "All" }] }],
    [{ catDetails: [{ foodNotes: "Picky" }] }],
  ])("%p counts as recorded", (entry) => {
    expect(isCatEntryUntouched(entry)).toBe(false);
  });
});

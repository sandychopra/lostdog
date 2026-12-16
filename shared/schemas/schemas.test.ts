import { describe, expect, test } from "bun:test";
import { changeCatStatusSchema, returnToPartnerSchema } from "./catStatus.ts";
import { createCatSchema, updateCatSchema, updateGroupedCatSchema } from "./cats.ts";
import { createKennelMatesSchema } from "./kennelMates.ts";
import { createKennelMoveRequestSchema } from "./kennelMoveRequests.ts";
import { updateKennelSchema } from "./kennels.ts";
import {
  createManualNotificationSchema,
  dismissNotificationSchema,
  notificationCommentSchema,
} from "./notifications.ts";
import {
  adminFeedbackUpdateSchema,
  createFeedbackSchema,
  feedbackCommentSchema,
} from "./feedback.ts";
import { updatePhotoTagsSchema } from "./photos.ts";
import { createUserSchema, passwordSchema, updateUserSchema } from "./users.ts";

const messages = (result: { error?: { issues: { message: string }[] } }) =>
  result.error?.issues.map((i) => i.message) ?? [];

describe("cat schemas", () => {
  const cat = {
    name: "  Biscuit ",
    sex: "Male",
    colorPattern: "Tabby",
    dewormerStatus: "NotNeeded",
    needsProbiotic: false,
    kennelId: 1,
  };

  test("blank optional form fields become undefined, or null where they can be cleared", () => {
    const parsed = createCatSchema.parse({
      ...cat,
      ageYears: "",
      ageMonths: "",
      sex: "",
      colorPattern: " ",
      collarColor: " ",
      microchipNumber: "",
      dewormerDueDate: "",
      pickupAt: "",
    });

    expect(parsed).toMatchObject({
      name: "Biscuit",
      ageYears: undefined,
      ageMonths: undefined,
      sex: null,
      colorPattern: null,
      collarColor: null,
      microchipNumber: undefined,
      dewormerDueDate: undefined,
      pickupAt: undefined,
    });
  });

  test("only name and kennel are required", () => {
    expect(
      createCatSchema.safeParse({
        name: "Biscuit",
        kennelId: 1,
        dewormerStatus: "NotNeeded",
        needsProbiotic: false,
      }).success,
    ).toBe(true);
  });

  test("color names are stored in the picklists' spelling", () => {
    const parsed = createCatSchema.parse({
      ...cat,
      colorPattern: " black&White ",
      collarColor: "light  BLUE",
    });
    expect(parsed).toMatchObject({ colorPattern: "Black & white", collarColor: "Light blue" });

    // Off-list names keep their casing; only the spacing is tidied.
    expect(
      updateCatSchema.parse({
        ...cat,
        kennelId: 1,
        colorPattern: "Cream  Point",
        collarColor: "Teal / Gold",
      }),
    ).toMatchObject({ colorPattern: "Cream Point", collarColor: "Teal/Gold" });
  });

  test.each(["12", "-1", "1.5"])("rejects %p months", (ageMonths) => {
    expect(createCatSchema.safeParse({ ...cat, ageMonths }).success).toBe(false);
  });

  test("a whitespace-only name is required", () => {
    expect(messages(createCatSchema.safeParse({ ...cat, name: "   " }))).toContain(
      "Name is required",
    );
  });

  test("creating or editing an ungrouped cat requires a kennel", () => {
    expect(messages(createCatSchema.safeParse({ ...cat, kennelId: "" }))).toContain(
      "Kennel is required",
    );
    expect(messages(updateCatSchema.safeParse({ ...cat, kennelId: "" }))).toContain(
      "Kennel is required",
    );
  });

  test("editing a grouped cat ignores kennelId", () => {
    const parsed = updateGroupedCatSchema.parse({ ...cat, kennelId: 5 });
    expect("kennelId" in parsed).toBe(false);
  });

  test("editing a cat leaves the dewormer and probiotic alone", () => {
    const parsed = updateCatSchema.parse({
      ...cat,
      kennelId: 1,
      dewormerStatus: "Due",
      needsProbiotic: true,
    });
    expect("dewormerStatus" in parsed).toBe(false);
    expect("dewormerDueDate" in parsed).toBe(false);
    expect("needsProbiotic" in parsed).toBe(false);
  });
});

describe("changeCatStatusSchema", () => {
  test("Picked Up is accepted (the route hands it to confirmPickup)", () => {
    expect(changeCatStatusSchema.parse({ status: "PickedUp" })).toEqual({ status: "PickedUp" });
  });

  test("an explicit null pickup stays null rather than becoming 1970", () => {
    expect(changeCatStatusSchema.parse({ status: "Adopted", pickupAt: null }).pickupAt).toBeNull();
  });

  test("a blank pickup is omitted", () => {
    expect(
      changeCatStatusSchema.parse({ status: "Adopted", pickupAt: "" }).pickupAt,
    ).toBeUndefined();
  });

  test("rejects an unparseable pickup", () => {
    expect(
      messages(changeCatStatusSchema.safeParse({ status: "Adopted", pickupAt: "soon" })),
    ).toContain("Invalid date");
  });

  test("a blank return reason becomes undefined", () => {
    expect(returnToPartnerSchema.parse({ reason: "  " }).reason).toBeUndefined();
  });
});

describe("createGroupSchema", () => {
  test("needs at least two distinct cats", () => {
    expect(messages(createKennelMatesSchema.safeParse({ catIds: [1], kennelId: 1 }))).toContain(
      "Select at least 2 cats",
    );
    expect(messages(createKennelMatesSchema.safeParse({ catIds: [1, 1], kennelId: 1 }))).toContain(
      "Cats must be distinct",
    );
  });

  test("bonded only on exactly two cats", () => {
    expect(
      createKennelMatesSchema.safeParse({ catIds: [1, 2], kennelId: 1, bonded: true }).success,
    ).toBe(true);
    expect(
      messages(createKennelMatesSchema.safeParse({ catIds: [1, 2, 3], kennelId: 1, bonded: true })),
    ).toContain("Bonded can only be set on kennel mates of exactly two cats");
  });

  test("bonded defaults to false", () => {
    expect(createKennelMatesSchema.parse({ catIds: ["1", "2"], kennelId: "4" })).toEqual({
      catIds: [1, 2],
      kennelId: 4,
      bonded: false,
    });
  });
});

describe("createKennelMoveRequestSchema", () => {
  const move = { fromKennelId: 1, toKennelId: 2 };

  test("needs exactly one of a cat or a group", () => {
    expect(createKennelMoveRequestSchema.safeParse({ ...move, catId: 3 }).success).toBe(true);
    expect(messages(createKennelMoveRequestSchema.safeParse(move))).toContain(
      "Exactly one of catId or kennelMatesId is required",
    );
    expect(
      messages(createKennelMoveRequestSchema.safeParse({ ...move, catId: 3, kennelMatesId: 4 })),
    ).toContain("Exactly one of catId or kennelMatesId is required");
  });

  test("the destination must differ from the source", () => {
    const result = createKennelMoveRequestSchema.safeParse({
      catId: 3,
      fromKennelId: 1,
      toKennelId: "1",
    });
    expect(messages(result)).toContain(
      "Destination kennel must be different from the source kennel",
    );
  });

  test("an unselected destination is rejected", () => {
    expect(
      createKennelMoveRequestSchema.safeParse({ ...move, catId: 3, toKennelId: "" }).success,
    ).toBe(false);
  });
});

describe("kennel schemas", () => {
  test("an Admin may set a kennel to Planned", () => {
    expect(updateKennelSchema.safeParse({ number: 3, state: "Planned" }).success).toBe(true);
  });

  test.each(["0", "-2", "2.5", ""])("rejects kennel number %p", (number) => {
    expect(updateKennelSchema.safeParse({ number, state: "Ready" }).success).toBe(false);
  });
});

describe("manual notification schemas", () => {
  test("a message is required when there are no steps", () => {
    expect(
      messages(createManualNotificationSchema.safeParse({ title: "Hi", message: "  " })),
    ).toContain("Message is required when there are no tasks");
  });

  test("steps alone are enough, and keep their order", () => {
    const parsed = createManualNotificationSchema.parse({
      title: "Prep",
      tasks: [
        { actionType: "ResetKennel", kennelId: "5" },
        { actionType: "MoveCat", kennelId: "5", catId: "1" },
        { actionType: "FreeText", description: "Sweep" },
      ],
    });

    expect(parsed.tasks.map((t) => t.actionType)).toEqual(["ResetKennel", "MoveCat", "FreeText"]);
  });

  test("a move step needs exactly one of a cat or a group", () => {
    const result = createManualNotificationSchema.safeParse({
      title: "Prep",
      tasks: [{ actionType: "MoveCat", kennelId: 5 }],
    });
    expect(messages(result)).toContain("Move steps need exactly one of a cat or kennel mates");
  });

  test("a free-text step needs a description", () => {
    const result = createManualNotificationSchema.safeParse({
      title: "Prep",
      tasks: [{ actionType: "FreeText", description: " " }],
    });
    expect(messages(result)).toContain("Description is required");
  });

  test("titles are capped at 200 characters", () => {
    expect(
      createManualNotificationSchema.safeParse({ title: "x".repeat(201), message: "m" }).success,
    ).toBe(false);
  });

  test("an empty comment is allowed (it clears the comment)", () => {
    expect(notificationCommentSchema.parse({ comment: "  " }).comment).toBe("");
  });

  test("a blank dismiss note becomes undefined", () => {
    expect(dismissNotificationSchema.parse({ note: " " }).note).toBeUndefined();
  });
});

describe("updatePhotoTagsSchema", () => {
  test("an empty tag list means unassigned", () => {
    expect(updatePhotoTagsSchema.parse({}).catIds).toEqual([]);
  });

  test("rejects duplicate tags", () => {
    expect(updatePhotoTagsSchema.safeParse({ catIds: [1, 1] }).success).toBe(false);
  });
});

describe("user schemas", () => {
  const user = { name: "Sam Smith", email: "sam@example.org", role: "Volunteer" } as const;

  // Admins never set passwords; new users get an emailed invite link instead.
  test("a password sent by an admin is dropped", () => {
    expect(createUserSchema.parse({ ...user, password: "secret123" })).toEqual({
      ...user,
      categories: [],
    });
    expect(updateUserSchema.parse({ ...user, password: "secret123" })).toEqual({
      ...user,
      categories: [],
    });
  });

  test("categories take any combination, drop repeats, and reject unknown ones", () => {
    expect(
      createUserSchema.parse({ ...user, categories: ["Student", "Trainer", "Student"] }).categories,
    ).toEqual(["Student", "Trainer"]);
    expect(createUserSchema.safeParse({ ...user, categories: ["Pilot"] }).success).toBe(false);
  });

  test("a short password is rejected", () => {
    expect(messages(passwordSchema.safeParse("short"))).toContain(
      "Password must be at least 8 characters",
    );
  });

  test("a whitespace-only password is rejected", () => {
    expect(passwordSchema.safeParse("        ").success).toBe(false);
  });

  // Regression: passwords used to be trimmed on save but not at login.
  test("a password is stored exactly as typed", () => {
    expect(passwordSchema.parse(" secret123 ")).toBe(" secret123 ");
  });
});

describe("feedback schemas", () => {
  test("create trims fields and drops blank optional context", () => {
    const result = createFeedbackSchema.safeParse({
      type: "Bug",
      title: "  Save button  ",
      description: " It spins forever ",
      pageUrl: "  ",
    });
    expect(result.success).toBe(true);
    expect(result.data).toEqual({
      type: "Bug",
      title: "Save button",
      description: "It spins forever",
      pageUrl: undefined,
      userAgent: undefined,
    });
  });

  test("create requires a valid type, title and description", () => {
    const result = createFeedbackSchema.safeParse({ type: "Praise", title: " ", description: "" });
    expect(messages(result)).toEqual([
      "Choose bug or enhancement",
      "Title is required",
      "Description is required",
    ]);
  });

  test("admin update accepts a partial change and null priority", () => {
    expect(adminFeedbackUpdateSchema.safeParse({ priority: null }).success).toBe(true);
    expect(adminFeedbackUpdateSchema.safeParse({ status: "Planned" }).success).toBe(true);
    expect(adminFeedbackUpdateSchema.safeParse({ status: "Closed" }).success).toBe(false);
  });

  test("comment rejects an empty reply", () => {
    expect(messages(feedbackCommentSchema.safeParse({ body: "   " }))).toEqual([
      "Reply can't be empty",
    ]);
  });
});

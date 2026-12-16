import { describe, expect, test } from "bun:test";
import {
  renderNotificationEmail,
  renderAdminPasswordResetEmail,
  renderInviteEmail,
  renderPasswordResetEmail,
  renderShiftReportEmail,
  type NotificationForEmail,
  type ShiftReportForEmail,
} from "./emailTemplates.ts";
import {
  createMailer,
  NO_REPLY_FOOTER,
  ResendMailer,
  type ResendClient,
  withNoReplyFooter,
  withNoReplyFooterHtml,
} from "./mailer.ts";

const location = {
  id: 1,
  name: "7 Corners",
  timeZone: "America/New_York",
  notificationEmails: ["team@example.org"],
  organization: { name: "Rescue", partnerRescueName: "RCC" },
};

function notification(overrides: Partial<NotificationForEmail>): NotificationForEmail {
  return {
    id: 1,
    locationId: 1,
    location,
    type: "NewArrival",
    catId: 1,
    causedByCatId: null,
    checklistId: null,
    kennelId: null,
    title: null,
    message: null,
    resolved: false,
    resolvedAt: null,
    resolvedById: null,
    dismissed: false,
    dismissReason: null,
    dismissNote: null,
    createdById: null,
    comment: null,
    commentedAt: null,
    commentedById: null,
    emailSent: false,
    emailAttempts: 0,
    emailLastError: null,
    emailSkipped: false,
    createdAt: new Date(),
    cat: { id: 1, name: "Pepsi", pickupAt: null, kennel: { id: 3, number: 3 }, kennelMates: null },
    kennel: null,
    createdBy: null,
    checklist: null,
    kennelMoveRequests: [],
    ...overrides,
  };
}

describe("renderNotificationEmail", () => {
  test("a cat back at PetSmart names the cat and its kennel", () => {
    const { subject, text } = renderNotificationEmail(notification({ type: "Readmitted" }));
    expect(subject).toBe("[7 Corners] Back at PetSmart: Pepsi");
    expect(text).toContain("Pepsi is back at PetSmart");
    expect(text).toContain("Kennel: 3");
  });

  test("picked up names the cat", () => {
    const { subject, text } = renderNotificationEmail(
      notification({
        type: "PickedUp",
        cat: { id: 1, name: "Pepsi", pickupAt: null, kennel: null, kennelMates: null },
      }),
    );
    expect(subject).toBe("[7 Corners] Pepsi has been picked up");
    expect(text).toContain("Pepsi has been picked up");
  });

  test("medical concern gives the cat, what's wrong, kennel and reporter", () => {
    const { subject, text } = renderNotificationEmail(
      notification({
        type: "MedicalConcern",
        message: "Limping on front left paw",
        createdBy: { name: "Vera" },
      }),
    );
    expect(subject).toBe("[7 Corners] Urgent medical or behavior concern: Pepsi");
    expect(text).toContain("Limping on front left paw\nKennel: 3\nReported by: Vera");
  });

  test("new arrival names the cat and kennel", () => {
    const { subject, text } = renderNotificationEmail(notification({}));
    expect(subject).toBe("[7 Corners] New arrival: Pepsi");
    expect(text).toContain("Kennel: 3");
  });

  test("new arrival into kennel mates names the group's kennel", () => {
    const { text } = renderNotificationEmail(
      notification({
        cat: {
          id: 1,
          name: "Pepsi",
          pickupAt: null,
          kennel: null,
          kennelMates: { kennel: { id: 5, number: 5 } },
        },
      }),
    );
    expect(text).toContain("Kennel: 5");
  });

  test("pending adoption includes the scheduled pickup when set", () => {
    const pickupAt = new Date("2026-10-20T15:00:00Z");
    const { subject, text } = renderNotificationEmail(
      notification({
        type: "PendingAdoption",
        cat: { id: 1, name: "Pepsi", pickupAt, kennel: { id: 3, number: 3 }, kennelMates: null },
      }),
    );
    expect(subject).toBe("[7 Corners] Pepsi is pending adoption");
    expect(text).toContain("Scheduled pickup:");
  });

  test("scheduled pickup is shown in Eastern time, not the server's UTC", () => {
    const { text } = renderNotificationEmail(
      notification({
        type: "Adopted",
        cat: {
          id: 1,
          name: "Pepsi",
          pickupAt: new Date("2026-11-28T20:00:00Z"),
          kennel: { id: 3, number: 3 },
          kennelMates: null,
        },
      }),
    );
    expect(text).toMatch(/Scheduled pickup: Nov 28, 2026.* 3:00 PM EST/);
  });

  test("manual notification lists its checklist tasks", () => {
    const { subject, text } = renderNotificationEmail(
      notification({
        type: "Manual",
        cat: null,
        title: "Deep clean",
        message: "Please help",
        checklist: {
          actions: [
            {
              actionType: "ResetKennel",
              kennel: { id: 2, number: 2 },
              cat: null,
              kennelMates: null,
              description: null,
            },
            {
              actionType: "FreeText",
              kennel: null,
              cat: null,
              kennelMates: null,
              description: "Restock litter",
            },
          ],
        } as unknown as NotificationForEmail["checklist"],
      }),
    );
    expect(subject).toBe("[7 Corners] Deep clean");
    expect(text).toContain("1. Reset kennel 2");
    expect(text).toContain("2. Restock litter");
  });

  test("dewormer reminders have no template", () => {
    expect(() => renderNotificationEmail(notification({ type: "DewormerDue" }))).toThrow();
  });
});

describe("renderShiftReportEmail", () => {
  test("outlines entries and notes, and says photos are excluded", () => {
    const report = {
      id: 9,
      location,
      date: new Date("2026-10-15T00:00:00Z"),
      shiftType: "MidDay",
      isSplitShift: false,
      splitShiftPosition: null,
      author: { name: "Sam" },
      cleaningNotes: "Mopped",
      suppliesNotes: null,
      otherNotes: null,
      kennelsStatus: [
        { reportedState: "NeedsReset", kennel: { id: 3, number: 3 } },
        { reportedState: "Occupied", kennel: { id: 2, number: 2 } },
        { reportedState: "Ready", kennel: { id: 1, number: 1 } },
      ],
      catEntries: [
        {
          entryType: "Individual",
          cat: { id: 1, name: "Pepsi" },
          kennelMates: null,
          kennelMatesDetails: [],
          fecalScores: [3],
          fecalEmpty: false,
          pee: true,
          peePoopNotes: null,
          dryFoodAmount: "All",
          wetFoodAmount: "Some",
          foodNotes: null,
        },
      ],
      medicalNotes: [
        { note: "Sneezing", urgent: false, cat: { id: 1, name: "Pepsi" } },
        { note: "Not eating", urgent: true, cat: { id: 2, name: "Sprite" } },
      ],
      meetAndGreets: [{ note: "Went well", cats: [{ cat: { id: 1, name: "Pepsi" } }] }],
      playGroups: [{ note: null, cats: [{ cat: { id: 1, name: "Pepsi" } }] }],
    } as unknown as ShiftReportForEmail;

    const { subject, text, html } = renderShiftReportEmail(report);
    expect(subject).toStartWith("[7 Corners] Shift report: 2026-10-15 Mid-day");
    // Only kennels needing attention are listed; Occupied is left out.
    expect(text).toMatch(/Kennel status:\n- Kennel 1: Empty\n- Kennel 3: Needs reset\n\n/);
    expect(text).not.toContain("Occupied");
    expect(text).toMatch(/Litter box:\n- Pepsi: Fecal 3 · Pee: Yes$/m);
    expect(text).toMatch(/Food:\n- Pepsi: Dry All · Wet Some$/m);
    expect(text).toMatch(/Medical notes:\n- Pepsi: Sneezing\n- Sprite \(URGENT\): Not eating$/m);
    expect(text).toContain("Pepsi: Went well");
    // A blank play group note leaves no dangling colon.
    expect(text).toMatch(/Play groups:\n- Pepsi$/m);
    // Overall notes come last, right before the photos link.
    expect(text).toMatch(/Cleaning notes:\n- Mopped\n\nPhotos are not included/);
    expect(text.indexOf("Play groups:")).toBeLessThan(text.indexOf("Cleaning notes:"));
    expect(html).toContain("<strong>Litter box</strong>");
    expect(html).toContain("<strong>Pepsi:</strong> Went well");

    const allOccupied = renderShiftReportEmail({
      ...report,
      kennelsStatus: [{ reportedState: "Occupied", kennel: { id: 2, number: 2 } }],
    } as unknown as ShiftReportForEmail);
    expect(allOccupied.text).toMatch(/Kennel status:\n- All kennels occupied\.$/m);

    const resent = renderShiftReportEmail({ ...report, resubmitted: true });
    expect(resent.subject).toStartWith("[7 Corners] (Updated) Shift report: 2026-10-15 Mid-day");
  });
});

describe("renderShiftReportEmail litter box and food", () => {
  const base = {
    id: 1,
    date: new Date("2026-12-04T00:00:00Z"),
    shiftType: "Evening",
    isSplitShift: false,
    splitShiftPosition: null,
    author: { name: "Sam" },
    cleaningNotes: null,
    suppliesNotes: null,
    otherNotes: "Bit <me> & ran",
    kennelsStatus: [],
    medicalNotes: [],
    meetAndGreets: [{ note: "Liked them", cats: [{ cat: { id: 3, name: "Hocus" } }] }],
    playGroups: [],
  };
  const entry = {
    kennelMates: null,
    kennelMatesDetails: [],
    fecalScores: [],
    fecalEmpty: false,
    pee: false,
    peePoopNotes: null,
    dryFoodAmount: null,
    wetFoodAmount: null,
    foodNotes: null,
  };
  const report = {
    ...base,
    location,
    catEntries: [
      {
        ...entry,
        entryType: "KennelMates",
        kennelMates: {
          cats: [
            { id: 1, name: "Obsidian" },
            { id: 2, name: "Dovey" },
          ],
        },
        fecalScores: [5],
        pee: true,
        dryFoodAmount: "All",
        kennelMatesDetails: [
          { cat: { id: 1, name: "Obsidian" }, wetFoodAmount: "None", foodNotes: null },
          { cat: { id: 2, name: "Dovey" }, wetFoodAmount: null, foodNotes: null },
        ],
      },
      { ...entry, entryType: "Individual", cat: { id: 4, name: "Carrie" }, fecalEmpty: true },
    ],
  } as unknown as ShiftReportForEmail;

  test("splits each entry into a litter box line and a food line", () => {
    const { text } = renderShiftReportEmail(report);
    expect(text).toContain(
      "Litter box:\n- Obsidian & Dovey: Fecal 5 · Pee: Yes\n- Carrie: Fecal None · Pee: No\n",
    );
    // Only the kennel mate with wet food gets a sub-line; Carrie had no food data.
    expect(text).toContain("Food:\n- Obsidian & Dovey: Dry All\n    Obsidian: Wet None\n\n");
    expect(text).not.toContain("    Dovey");
    expect(text).not.toMatch(/Food:[\s\S]*Carrie[\s\S]*Meet & greets/);
  });

  test("leaves pee out when it wasn't recorded, and says so when nothing was", () => {
    const { text } = renderShiftReportEmail({
      ...report,
      catEntries: [
        {
          ...entry,
          entryType: "Individual",
          cat: { id: 4, name: "Carrie" },
          fecalScores: [2],
          pee: null,
        },
        { ...entry, entryType: "Individual", cat: { id: 5, name: "Regan" }, pee: null },
      ],
    } as unknown as ShiftReportForEmail);
    expect(text).toContain("Litter box:\n- Carrie: Fecal 2\n- Regan: Not recorded\n");
  });

  test("the HTML copy shows Litter box and Food as tables", () => {
    const html = renderShiftReportEmail(report).html ?? "";
    const cells = (from: string) =>
      [...html.slice(html.indexOf(from)).matchAll(/<t[hd](?=[\s>])[^>]*>(.*?)<\/t[hd]>/g)].map(
        (m) => m[1],
      );

    expect(cells("<strong>Litter box</strong>").slice(0, 12)).toEqual([
      "Cat",
      "Fecal score",
      "Pee",
      "Notes",
      "Obsidian &amp; Dovey",
      "5",
      "Yes",
      '<span style="color:#6b7280">—</span>',
      "Carrie",
      "None",
      "No",
      '<span style="color:#6b7280">—</span>',
    ]);
    // Carrie had no food data, so no Food row; only Obsidian had wet food.
    expect(cells("<strong>Food</strong>").slice(0, 8)).toEqual([
      "Cat",
      "Dry food",
      "Wet food",
      "Notes",
      "Obsidian &amp; Dovey",
      "All",
      "Obsidian: None",
      '<span style="color:#6b7280">—</span>',
    ]);
    expect(html).not.toMatch(/<strong>Food<\/strong>[\s\S]*Carrie[\s\S]*Meet &amp; greets/);
  });

  test("bolds headings in the HTML copy and escapes volunteer text", () => {
    const { html } = renderShiftReportEmail(report);
    expect(html).toContain("<strong>Meet &amp; greets</strong>");
    expect(html).toContain("Bit &lt;me&gt; &amp; ran");
    expect(html).not.toContain("<me>");
  });
});

describe("renderPasswordResetEmail", () => {
  test("goes to the one user, with the link and its expiry", () => {
    const url = "https://example.org/api/auth/reset-password/tok?callbackURL=x";
    const email = renderPasswordResetEmail({ name: "Pat", email: "pat@example.org" }, url);

    expect(email.to).toBe("pat@example.org");
    expect(email.text).toContain("Hi Pat,");
    expect(email.text).toContain(url);
    expect(email.text).toContain("expires in 1 hour");
  });
});

describe("renderInviteEmail", () => {
  test("welcomes the one user, with the link, their sign-in email and a 7-day expiry", () => {
    const url = "https://example.org/api/auth/reset-password/tok?callbackURL=x";
    const email = renderInviteEmail({ name: "Pat", email: "pat@example.org" }, url);

    expect(email.to).toBe("pat@example.org");
    expect(email.text).toContain("Hi Pat,");
    expect(email.text).toContain(url);
    expect(email.text).toContain("(pat@example.org)");
    expect(email.text).toContain("expires in 7 days");
  });
});

describe("renderAdminPasswordResetEmail", () => {
  test("goes to the one user, with the link and a 24-hour expiry", () => {
    const url = "https://example.org/api/auth/reset-password/tok?callbackURL=x";
    const email = renderAdminPasswordResetEmail({ name: "Pat", email: "pat@example.org" }, url);

    expect(email.to).toBe("pat@example.org");
    expect(email.text).toContain(url);
    expect(email.text).toContain("expires in 24 hours");
  });
});

describe("withNoReplyFooter", () => {
  test("appends the do-not-reply footer under a signature separator", () => {
    expect(withNoReplyFooter("Hello")).toBe(`Hello\n\n-- \n${NO_REPLY_FOOTER}`);
    expect(NO_REPLY_FOOTER).toContain("please don't reply");
  });
});

describe("createMailer", () => {
  const configured = { RESEND_API_KEY: "re_x", EMAIL_FROM: "a@b.c" };

  test("uses Resend only when fully configured outside test", () => {
    expect(createMailer({ ...configured, NODE_ENV: "production" }).constructor.name).toBe(
      "ResendMailer",
    );
    expect(createMailer({ ...configured, NODE_ENV: "test" }).constructor.name).toBe(
      "ConsoleMailer",
    );
    expect(createMailer({ NODE_ENV: "production" }).constructor.name).toBe("ConsoleMailer");
  });
});

describe("ResendMailer", () => {
  function stubClient(result: unknown) {
    const sent: unknown[] = [];
    const client = {
      emails: {
        send: async (payload: unknown) => {
          sent.push(payload);
          return result;
        },
      },
    } as unknown as ResendClient;
    return { client, sent };
  }

  test("sends to the message's recipients with the no-reply footer", async () => {
    const { client, sent } = stubClient({ data: { id: "1" }, error: null, headers: null });
    await new ResendMailer(client, "from@x.c").send({
      subject: "S",
      text: "Hi",
      to: ["a@x.c", "b@x.c"],
    });
    expect(sent).toEqual([
      { to: ["a@x.c", "b@x.c"], from: "from@x.c", subject: "S", text: withNoReplyFooter("Hi") },
    ]);
  });

  test("sends the HTML copy with the footer when the message has one", async () => {
    const { client, sent } = stubClient({ data: { id: "1" }, error: null, headers: null });
    await new ResendMailer(client, "from@x.c").send({
      subject: "S",
      text: "Hi",
      html: "<p>Hi</p>",
      to: "one@x.c",
    });
    expect((sent[0] as { html: string }).html).toBe(withNoReplyFooterHtml("<p>Hi</p>"));
  });

  // Resend returns errors instead of throwing; the outbox only records a
  // failure (and retries) when send() throws.
  test("throws when Resend returns an error", async () => {
    const { client } = stubClient({
      data: null,
      error: { name: "daily_quota_exceeded", message: "You have exceeded your daily quota." },
      headers: null,
    });
    await expect(
      new ResendMailer(client, "from@x.c").send({ subject: "S", text: "Hi", to: "one@x.c" }),
    ).rejects.toThrow("daily_quota_exceeded");
  });
});

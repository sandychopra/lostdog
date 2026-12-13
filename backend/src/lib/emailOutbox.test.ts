import { beforeEach, describe, expect, mock, test } from "bun:test";
import type { EmailMessage, Mailer } from "./mailer.ts";

// An in-memory stand-in for the two Prisma delegates the outbox uses, so these
// tests never touch (or send the backlog of) a real database.
type Row = Record<string, unknown> & { id: number };

function matches(row: Row, where: Record<string, unknown>): boolean {
  return Object.entries(where).every(([key, condition]) => {
    const value = row[key];
    if (condition !== null && typeof condition === "object" && !(condition instanceof Date)) {
      const c = condition as { lt?: number; in?: unknown[] };
      if (c.lt !== undefined) return (value as number) < c.lt;
      if (c.in !== undefined) return c.in.includes(value);
    }
    return value === condition;
  });
}

function apply(row: Row, data: Record<string, unknown>) {
  for (const [key, change] of Object.entries(data)) {
    const increment = (change as { increment?: number } | null)?.increment;
    row[key] = increment !== undefined ? (row[key] as number) + increment : change;
  }
}

function fakeDelegate(rows: Row[], hooks: { afterFind?: () => void }) {
  return {
    findMany: async ({ where }: { where: Record<string, unknown> }) => {
      const found = rows
        .filter((r) => matches(r, where))
        .sort((a, b) => a.id - b.id)
        .map((r) => ({ ...r }));
      hooks.afterFind?.();
      return found;
    },
    updateMany: async ({ where, data }: { where: Record<string, unknown>; data: Row }) => {
      const hit = rows.filter((r) => matches(r, where));
      for (const r of hit) apply(r, data);
      return { count: hit.length };
    },
    update: async ({ where, data }: { where: { id: number }; data: Row }) => {
      const row = rows.find((r) => r.id === where.id)!;
      apply(row, data);
      return row;
    },
  };
}

const notifications: Row[] = [];
const shiftReports: Row[] = [];
const emailSettings: { locationId: number; key: string; enabled: boolean }[] = [];
const hooks: { afterFind?: () => void } = {};

mock.module("./prisma.ts", () => ({
  prisma: {
    notification: fakeDelegate(notifications, hooks),
    shiftReport: fakeDelegate(shiftReports, hooks),
    emailSetting: {
      findMany: async ({ where }: { where: { locationId: number; enabled: boolean } }) =>
        emailSettings.filter(
          (s) => s.locationId === where.locationId && s.enabled === where.enabled,
        ),
    },
  },
}));

function setEmail(key: string, enabled: boolean, locationId = 1) {
  const existing = emailSettings.find((s) => s.key === key && s.locationId === locationId);
  if (existing) existing.enabled = enabled;
  else emailSettings.push({ locationId, key, enabled });
}

/** A location as the outbox loads it (see notificationEmailInclude). */
function location(id: number, name: string, notificationEmails: string[]) {
  return {
    id,
    name,
    timeZone: "America/New_York",
    notificationEmails,
    organization: { name: "Rescue" },
  };
}

const sevenCorners = location(1, "7 Corners", ["team@example.org"]);

const { flushPendingEmails, MAX_EMAIL_ATTEMPTS } = await import("./emailOutbox.ts");

let nextId = 1;

function addNotification(overrides: Partial<Row> = {}): Row {
  const row: Row = {
    id: nextId++,
    type: "Manual",
    title: "Deep clean",
    message: "Please help",
    location: sevenCorners,
    cat: null,
    kennel: null,
    createdBy: null,
    checklist: null,
    checklistId: null,
    kennelMoveRequests: [],
    emailSent: false,
    emailSkipped: false,
    emailAttempts: 0,
    emailLastError: null,
    ...overrides,
  };
  notifications.push(row);
  return row;
}

function addShiftReport(overrides: Partial<Row> = {}): Row {
  const row: Row = {
    id: nextId++,
    status: "Submitted",
    location: sevenCorners,
    shiftType: "Morning",
    date: new Date("2026-10-20T00:00:00Z"),
    isSplitShift: false,
    splitShiftPosition: null,
    cleaningNotes: null,
    suppliesNotes: null,
    otherNotes: null,
    author: { name: "Sam" },
    catEntries: [],
    meetAndGreets: [],
    playGroups: [],
    medicalNotes: [],
    kennelsStatus: [],
    emailSentAt: null,
    emailSkipped: false,
    emailAttempts: 0,
    emailLastError: null,
    ...overrides,
  };
  shiftReports.push(row);
  return row;
}

function recordingMailer(onSend?: (message: EmailMessage) => void | Promise<void>) {
  const sent: EmailMessage[] = [];
  const mailer: Mailer = {
    async send(message) {
      await onSend?.(message);
      sent.push(message);
    },
  };
  return { mailer, sent };
}

const failingMailer: Mailer = {
  async send() {
    throw new Error("provider down");
  },
};

beforeEach(() => {
  notifications.length = 0;
  shiftReports.length = 0;
  emailSettings.length = 0;
  hooks.afterFind = undefined;
});

describe("flushPendingEmails", () => {
  test("emails pending notifications of emailed types and marks them sent", async () => {
    const pending = addNotification({ title: "Deep clean" });
    const alreadySent = addNotification({ title: "Old news", emailSent: true });
    const inAppOnly = addNotification({ type: "DewormerDue", title: null });
    const { mailer, sent } = recordingMailer();

    await flushPendingEmails(mailer);

    expect(sent.map((m) => m.subject)).toEqual(["[7 Corners] Deep clean"]);
    expect(sent[0]!.to).toEqual(["team@example.org"]);
    expect(pending.emailSent).toBe(true);
    expect(pending.emailAttempts).toBe(1);
    expect(alreadySent.emailAttempts).toBe(0);
    expect(inAppOnly.emailSent).toBe(false);
    expect(inAppOnly.emailAttempts).toBe(0);
  });

  test("emails only submitted shift reports, once", async () => {
    const submitted = addShiftReport();
    const draft = addShiftReport({ status: "Draft" });
    const { mailer, sent } = recordingMailer();

    await flushPendingEmails(mailer);
    await flushPendingEmails(mailer);

    expect(sent).toHaveLength(1);
    expect(sent[0]!.subject).toContain("Shift report: 2026-10-20 Morning");
    expect(submitted.emailSentAt).toBeInstanceOf(Date);
    expect(draft.emailSentAt).toBeNull();
    expect(draft.emailAttempts).toBe(0);
  });

  test("re-emails a resubmitted report, marked as updated", async () => {
    // What an unsubmit + resubmit leaves: Submitted again, email re-armed.
    addShiftReport({ resubmitted: true, emailSentAt: null, emailAttempts: 0 });
    const { mailer, sent } = recordingMailer();

    await flushPendingEmails(mailer);

    expect(sent).toHaveLength(1);
    expect(sent[0]!.subject).toStartWith("[7 Corners] (Updated) Shift report: 2026-10-20 Morning");
  });

  test("records a failed send and retries it on the next flush", async () => {
    const notification = addNotification();
    const report = addShiftReport();

    await flushPendingEmails(failingMailer);

    expect(notification.emailSent).toBe(false);
    expect(notification.emailAttempts).toBe(1);
    expect(notification.emailLastError).toBe("provider down");
    expect(report.emailSentAt).toBeNull();
    expect(report.emailLastError).toBe("provider down");

    const { mailer, sent } = recordingMailer();
    await flushPendingEmails(mailer);

    expect(sent).toHaveLength(2);
    expect(notification.emailSent).toBe(true);
    expect(notification.emailAttempts).toBe(2);
    expect(notification.emailLastError).toBeNull();
    expect(report.emailLastError).toBeNull();
  });

  test("gives up after MAX_EMAIL_ATTEMPTS failures", async () => {
    const notification = addNotification();

    for (let i = 0; i < MAX_EMAIL_ATTEMPTS + 2; i++) await flushPendingEmails(failingMailer);
    expect(notification.emailAttempts).toBe(MAX_EMAIL_ATTEMPTS);

    const { mailer, sent } = recordingMailer();
    await flushPendingEmails(mailer);
    expect(sent).toHaveLength(0);
    expect(notification.emailSent).toBe(false);
  });

  test("skips a row another process claimed after it was read", async () => {
    const notification = addNotification();
    hooks.afterFind = () => {
      // e.g. a second backend instance claimed and sent it between our read and claim.
      notification.emailAttempts = 1;
      notification.emailSent = true;
    };
    const { mailer, sent } = recordingMailer();

    await flushPendingEmails(mailer);

    expect(sent).toHaveLength(0);
    expect(notification.emailAttempts).toBe(1);
  });

  test("a flush requested mid-flush still sends rows created after the running one read", async () => {
    addNotification({ title: "First" });
    let triggered = false;
    const { mailer, sent } = recordingMailer(async () => {
      if (triggered) return;
      triggered = true;
      // A write commits a new notification while the first email is being sent,
      // and its route asks for a flush.
      addNotification({ title: "Second" });
      await flushPendingEmails(mailer);
    });

    await flushPendingEmails(mailer);

    expect(sent.map((m) => m.subject)).toEqual(["[7 Corners] First", "[7 Corners] Second"]);
    expect(notifications.every((a) => a.emailSent)).toBe(true);
  });

  describe("email settings", () => {
    test("a type switched off is skipped, and stays unsent once switched back on", async () => {
      setEmail("KennelNeedsReset", false);
      const reset = addNotification({
        type: "KennelNeedsReset",
        title: null,
        kennel: { id: 1, number: 3 },
      });
      const post = addNotification({ title: "Still emailed" });
      const { mailer, sent } = recordingMailer();

      await flushPendingEmails(mailer);

      expect(sent.map((m) => m.subject)).toEqual(["[7 Corners] Still emailed"]);
      expect(reset.emailSkipped).toBe(true);
      expect(reset.emailSent).toBe(false);
      expect(reset.emailAttempts).toBe(0);

      setEmail("KennelNeedsReset", true);
      await flushPendingEmails(mailer);
      expect(sent).toHaveLength(1);
      expect(post.emailSent).toBe(true);
    });

    test("Announcement and Task are switched separately", async () => {
      setEmail("Task", false);
      const announcement = addNotification({ title: "Vet visit" });
      const task = addNotification({ title: "Deep clean", checklistId: 7 });
      const { mailer, sent } = recordingMailer();

      await flushPendingEmails(mailer);

      expect(sent.map((m) => m.subject)).toEqual(["[7 Corners] Vet visit"]);
      expect(announcement.emailSent).toBe(true);
      expect(task.emailSkipped).toBe(true);
    });

    test("shift reports can be switched off; a resubmit with them on again is emailed", async () => {
      setEmail("ShiftReport", false);
      const report = addShiftReport();
      const { mailer, sent } = recordingMailer();

      await flushPendingEmails(mailer);
      expect(sent).toHaveLength(0);
      expect(report.emailSkipped).toBe(true);

      // Unsubmit + resubmit re-arms the email (emailSkipped back to false).
      setEmail("ShiftReport", true);
      report.emailSkipped = false;
      await flushPendingEmails(mailer);
      expect(sent).toHaveLength(1);
      expect(report.emailSentAt).toBeInstanceOf(Date);
    });
  });
});

describe("flushPendingEmails — locations", () => {
  test("each location's emails go to its own list, under its own switches", async () => {
    const fairfax = location(2, "Fairfax", ["fairfax@example.org", "lead@example.org"]);
    setEmail("Announcement", false, 1);
    addNotification({ title: "Off at 7 Corners" });
    addNotification({ title: "On at Fairfax", location: fairfax });
    const { mailer, sent } = recordingMailer();

    await flushPendingEmails(mailer);

    expect(sent.map((m) => [m.subject, m.to])).toEqual([
      ["[Fairfax] On at Fairfax", ["fairfax@example.org", "lead@example.org"]],
    ]);
  });

  test("a location with nobody on its list keeps its emails pending, without using attempts", async () => {
    const empty = location(3, "Springfield", []);
    const notification = addNotification({ title: "Nobody to tell", location: empty });
    const report = addShiftReport({ location: empty });
    const { mailer, sent } = recordingMailer();

    await flushPendingEmails(mailer);
    await flushPendingEmails(mailer);

    expect(sent).toHaveLength(0);
    for (const row of [notification, report]) {
      expect(row.emailAttempts).toBe(0);
      expect(row.emailLastError).toBe("No notification email recipients are set for Springfield");
    }
  });
});

import { beforeEach, describe, expect, mock, test } from "bun:test";
import { createFakeDb, type FakeDb } from "../test/fakeDb.ts";
import type { EmailMessage } from "./mailer.ts";

let db: FakeDb = createFakeDb();
mock.module("./prisma.ts", () => ({
  prisma: new Proxy({}, { get: (_t, prop) => (db.client as Record<PropertyKey, unknown>)[prop] }),
}));

// Better Auth's context: only the pieces passwordLinks uses, writing to the fake db.
mock.module("./auth.ts", () => ({
  auth: {
    $context: Promise.resolve({
      baseURL: "https://app.example.org/api/auth",
      internalAdapter: {
        createVerificationValue: async (data: Record<string, unknown>) =>
          db.insert("verification", { id: crypto.randomUUID(), ...data }),
      },
    }),
  },
}));

let sent: EmailMessage[] = [];
let sendFails = false;
const realMailer = { ...(await import("./mailer.ts")) };
mock.module("./mailer.ts", () => ({
  ...realMailer,
  mailer: {
    send: async (message: EmailMessage) => {
      if (sendFails) throw new Error("SendGrid down");
      sent.push(message);
    },
  },
}));

process.env.FRONTEND_URL = "https://app.example.org";
const { hasPassword, sendPasswordLink, PASSWORD_LINK_LIFETIME_SECONDS } =
  await import("./passwordLinks.ts");

const pat = { id: "pat", name: "Pat", email: "pat@example.org" };
const DAY_MS = 24 * 60 * 60 * 1000;

beforeEach(() => {
  db = createFakeDb();
  sent = [];
  sendFails = false;
});

function tokens() {
  return db.where("verification", { value: "pat" });
}

describe("sendPasswordLink", () => {
  test("an invite lasts 7 days and links through Better Auth's reset endpoint", async () => {
    const before = Date.now();

    expect(await sendPasswordLink(pat, "invite")).toBe(true);

    const [row] = tokens();
    const token = (row?.identifier as string).replace(/^reset-password:/, "");
    expect(row?.identifier).toStartWith("reset-password:");
    expect(token).toMatch(/^[\w-]{32}$/);
    const expires = (row?.expiresAt as Date).getTime();
    expect(expires - before).toBeGreaterThanOrEqual(7 * DAY_MS);
    expect(expires - before).toBeLessThan(7 * DAY_MS + 60_000);

    expect(sent).toHaveLength(1);
    expect(sent[0]?.to).toBe("pat@example.org");
    expect(sent[0]?.subject).toContain("Set up your");
    expect(sent[0]?.text).toContain(
      `https://app.example.org/api/auth/reset-password/${token}?callbackURL=${encodeURIComponent("https://app.example.org/reset-password")}`,
    );
  });

  test("an admin-sent reset link lasts 24 hours", async () => {
    expect(PASSWORD_LINK_LIFETIME_SECONDS.reset).toBe(24 * 60 * 60);
    await sendPasswordLink(pat, "reset");

    const expires = (tokens()[0]?.expiresAt as Date).getTime();
    expect(expires - Date.now()).toBeLessThanOrEqual(DAY_MS);
    expect(sent[0]?.subject).toContain("Reset your");
  });

  test("a new link replaces the user's earlier ones, and no one else's", async () => {
    db.insert("verification", { id: "other", identifier: "reset-password:x", value: "sam" });
    db.insert("verification", { id: "unrelated", identifier: "email-verify:y", value: "pat" });

    await sendPasswordLink(pat, "invite");
    const first = tokens().find((t) => String(t.id) !== "unrelated")?.identifier;
    await sendPasswordLink(pat, "invite");

    const resetTokens = tokens().filter((t) => (t.identifier as string).startsWith("reset-"));
    expect(resetTokens).toHaveLength(1);
    expect(resetTokens[0]?.identifier).not.toBe(first);
    expect(db.where("verification", { id: "other" })).toHaveLength(1);
    expect(db.where("verification", { id: "unrelated" })).toHaveLength(1);
  });

  test("returns false when the email fails, keeping the token for a retry", async () => {
    sendFails = true;

    expect(await sendPasswordLink(pat, "invite")).toBe(false);
    expect(tokens()).toHaveLength(1);
  });
});

describe("hasPassword", () => {
  test("is true only with a credential account", async () => {
    expect(await hasPassword("pat")).toBe(false);
    db.insert("account", { id: "a", userId: "pat", providerId: "credential" });
    expect(await hasPassword("pat")).toBe(true);
  });
});

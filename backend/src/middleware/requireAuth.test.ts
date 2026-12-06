import { afterAll, describe, expect, mock, test } from "bun:test";
import { Router } from "express";
import { serveRouter } from "../test/routeHarness.ts";

// The session Better Auth would resolve from the cookie; tests set it directly.
let currentSession: { user: Record<string, unknown>; session: { id: string } } | null = null;
mock.module("../lib/auth.ts", () => ({
  auth: { api: { getSession: async () => currentSession } },
}));

const { requireAuth } = await import("./requireAuth.ts");
const router = Router();
router.get("/", requireAuth, (_req, res) => {
  res.json({ ok: true });
});
const server = await serveRouter("/api/protected", router);
afterAll(() => server.close());

function signIn(user: Record<string, unknown>) {
  currentSession = { user: { id: "u1", deactivatedAt: null, ...user }, session: { id: "s1" } };
}

describe("requireAuth", () => {
  test("lets a normal signed-in user through", async () => {
    signIn({ mustChangePassword: false });

    const res = await server.call("GET", "/", null);

    expect(res.status).toBe(200);
  });

  test("blocks a user who must replace a temporary password", async () => {
    signIn({ mustChangePassword: true });

    const res = await server.call("GET", "/", null);

    expect(res.status).toBe(403);
    expect(res.body.code).toBe("PASSWORD_CHANGE_REQUIRED");
  });

  test("rejects a missing or deactivated session", async () => {
    currentSession = null;
    expect((await server.call("GET", "/", null)).status).toBe(401);

    signIn({ deactivatedAt: new Date().toISOString(), mustChangePassword: false });
    expect((await server.call("GET", "/", null)).status).toBe(401);
  });
});

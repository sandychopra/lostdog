import express, { type NextFunction, type Request, type Response, type Router } from "express";
import type { AddressInfo } from "node:net";
import { TEST_LOCATION_ID } from "./fakeDb.ts";

type TestSession = { user: { id: string; isSuperAdmin: boolean; deactivatedAt: null } };
type TestLocation = {
  id: number;
  organizationId: number;
  name: string;
  timeZone: string;
  role: string;
};

/**
 * A stand-in for requireAuth: the signed-in user comes from test headers
 * (`x-test-user-id`, `x-test-super-admin`) instead of a Better Auth session, so
 * route tests can exercise object-level authorization without a database.
 * Register it with `mock.module("../middleware/requireAuth.ts", () => fakeAuthModule)`.
 */
export function fakeRequireAuth(req: Request, res: Response, next: NextFunction) {
  if ((req as Request & { session?: TestSession }).session) {
    next();
    return;
  }
  const id = req.header("x-test-user-id");
  if (!id) {
    res.status(401).json({ error: "Not authenticated" });
    return;
  }
  (req as Request & { session: unknown }).session = {
    user: { id, isSuperAdmin: req.header("x-test-super-admin") === "true", deactivatedAt: null },
    session: { id: `session-${id}` },
  };
  next();
}

const currentUser = (req: Request) => (req as Request & { session: TestSession }).session.user;

export const fakeAuthModule = { requireAuth: fakeRequireAuth, currentUser };

/**
 * A stand-in for requireLocation: the active location and the user's role
 * there come from `x-test-location-id` (default TEST_LOCATION_ID) and
 * `x-test-user-role`, with no membership lookup. Register it with
 * `mock.module("../middleware/requireLocation.ts", () => fakeLocationModule)`.
 */
function fakeRequireLocation(req: Request, res: Response, next: NextFunction) {
  fakeRequireAuth(req, res, () => {
    (req as Request & { location: TestLocation }).location = {
      id: Number(req.header("x-test-location-id") ?? TEST_LOCATION_ID),
      organizationId: 1,
      name: "Test Location",
      timeZone: "America/New_York",
      role: req.header("x-test-user-role") ?? "Volunteer",
    };
    next();
  });
}

const activeLocation = (req: Request) => (req as Request & { location: TestLocation }).location;

export const fakeLocationModule = {
  LOCATION_HEADER: "x-location-id",
  requireLocation: fakeRequireLocation,
  activeLocation,
  requireLocationAdmin(req: Request, res: Response, next: NextFunction) {
    if (activeLocation(req).role !== "Admin") {
      res.status(403).json({ error: "Forbidden" });
      return;
    }
    next();
  },
  requireSuperAdmin(req: Request, res: Response, next: NextFunction) {
    if (!currentUser(req).isSuperAdmin) {
      res.status(403).json({ error: "Forbidden" });
      return;
    }
    next();
  },
};

/** Who a test request is from: their role at the location, and optionally which location. */
export type TestCaller = {
  id: string;
  role: "Volunteer" | "Admin";
  locationId?: number;
  isSuperAdmin?: boolean;
};

/** Mounts one router on a throwaway server and returns a fetch helper bound to it. */
export async function serveRouter(path: string, router: Router) {
  const app = express();
  app.use(express.json());
  app.use(path, router);
  const server = app.listen(0);
  await new Promise<void>((resolve) => server.once("listening", () => resolve()));
  const { port } = server.address() as AddressInfo;

  async function call(method: string, url: string, as: TestCaller | null, body?: unknown) {
    const response = await fetch(`http://127.0.0.1:${port}${path}${url}`, {
      method,
      headers: {
        "content-type": "application/json",
        ...(as && { "x-test-user-id": as.id, "x-test-user-role": as.role }),
        ...(as?.locationId !== undefined && { "x-test-location-id": String(as.locationId) }),
        ...(as?.isSuperAdmin && { "x-test-super-admin": "true" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    return { status: response.status, body: text ? JSON.parse(text) : undefined };
  }

  /** The mounted router's base URL, for requests `call` can't make (e.g. multipart uploads). */
  const url = `http://127.0.0.1:${port}${path}`;

  return { call, url, close: () => server.close() };
}

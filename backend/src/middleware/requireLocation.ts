import type { NextFunction, Request, Response } from "express";
import { LocationRole } from "shared/constants/locationRole.ts";
import { resolveLocationAccess, type ActiveLocation } from "../lib/locationAccess.ts";
import { requireAuth, type AuthedRequest } from "./requireAuth.ts";

/** Header the frontend sends on every API call with the location it's working in. */
export const LOCATION_HEADER = "x-location-id";

export interface LocatedRequest extends AuthedRequest {
  location: ActiveLocation;
}

/** The request's active location (only valid after requireLocation). */
export function activeLocation(req: Request): ActiveLocation {
  return (req as LocatedRequest).location;
}

/**
 * Picks the location a request acts in from the X-Location-Id header and
 * checks the signed-in user may enter it (lib/locationAccess.ts). Every
 * location-scoped router mounts this for all its routes, so a request that
 * forgot the header fails (400) instead of seeing another location's data,
 * and one for a location the user isn't in gets 403. Runs requireAuth first
 * when it hasn't run yet.
 */
export function requireLocation(req: Request, res: Response, next: NextFunction) {
  if (!(req as Partial<AuthedRequest>).session) {
    void requireAuth(req, res, (err?: unknown) =>
      err ? next(err) : checkLocation(req, res, next),
    );
    return;
  }
  void checkLocation(req, res, next);
}

async function checkLocation(req: Request, res: Response, next: NextFunction) {
  const raw = req.header(LOCATION_HEADER);
  const locationId = Number(raw);
  if (!raw || !Number.isInteger(locationId) || locationId <= 0) {
    res.status(400).json({ error: "Choose a location first", code: "LOCATION_REQUIRED" });
    return;
  }

  try {
    const location = await resolveLocationAccess((req as AuthedRequest).session.user, locationId);
    if (!location) {
      res
        .status(403)
        .json({ error: "You don't have access to this location", code: "LOCATION_FORBIDDEN" });
      return;
    }
    (req as LocatedRequest).location = location;
    next();
  } catch (error) {
    next(error);
  }
}

/** Admin at the active location: its location admins, the org's admins, and super admins. */
export function requireLocationAdmin(req: Request, res: Response, next: NextFunction) {
  if (activeLocation(req)?.role !== LocationRole.Admin) {
    res.status(403).json({ error: "Forbidden" });
    return;
  }
  next();
}

/** Super admin only (platform setup: organizations, locations, all feedback). */
export function requireSuperAdmin(req: Request, res: Response, next: NextFunction) {
  if (!(req as AuthedRequest).session?.user.isSuperAdmin) {
    res.status(403).json({ error: "Forbidden" });
    return;
  }
  next();
}

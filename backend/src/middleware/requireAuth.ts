import type { Request, Response, NextFunction } from "express";
import { fromNodeHeaders } from "better-auth/node";
import { auth } from "../lib/auth.ts";
import { touchLastActive } from "../lib/lastActive.ts";

export interface AuthedRequest extends Request {
  session: NonNullable<Awaited<ReturnType<typeof auth.api.getSession>>>;
}

export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  const session = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) });

  if (!session) {
    res.status(401).json({ error: "Not authenticated" });
    return;
  }

  if (session.user.deactivatedAt) {
    res.status(401).json({ error: "Not authenticated" });
    return;
  }

  // Someone else chose this password (create-admin's generated one, or an admin
  // before invite links replaced that): until the user picks their own (via Better
  // Auth's /api/auth/change-password, which isn't behind this middleware), the
  // rest of the API is off limits. The frontend redirects on this code.
  if (session.user.mustChangePassword) {
    res.status(403).json({ error: "Password change required", code: "PASSWORD_CHANGE_REQUIRED" });
    return;
  }

  touchLastActive(session.user.id);
  (req as AuthedRequest).session = session;
  next();
}

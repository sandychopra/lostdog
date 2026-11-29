import * as Sentry from "@sentry/bun";
import { prisma } from "./prisma.ts";

/** "Last active" on the Users page is accurate to within this window. */
export const LAST_ACTIVE_INTERVAL_MS = 5 * 60 * 1000;

// When each user's lastActiveAt was last written by this process, so most
// requests skip the database entirely. Production runs one instance; after a
// restart the conditional update below still keeps it to one write per window.
const lastWritten = new Map<string, number>();

/** Records that a user is using the app, at most once per interval. Never throws. */
export function touchLastActive(userId: string, now = Date.now()): void {
  const previous = lastWritten.get(userId);
  if (previous !== undefined && now - previous < LAST_ACTIVE_INTERVAL_MS) return;
  lastWritten.set(userId, now);

  const cutoff = new Date(now - LAST_ACTIVE_INTERVAL_MS);
  prisma.user
    .updateMany({
      where: { id: userId, OR: [{ lastActiveAt: null }, { lastActiveAt: { lte: cutoff } }] },
      data: { lastActiveAt: new Date(now) },
    })
    .catch((error: unknown) => {
      lastWritten.delete(userId);
      console.error("Failed to record last active:", error);
      Sentry.captureException(error);
    });
}

/** For tests. */
export function resetLastActiveCache(): void {
  lastWritten.clear();
}

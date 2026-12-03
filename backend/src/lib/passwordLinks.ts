import { randomBytes } from "node:crypto";
import * as Sentry from "@sentry/bun";
import { auth } from "./auth.ts";
import { prisma } from "./prisma.ts";
import { mailer } from "./mailer.ts";
import { renderAdminPasswordResetEmail, renderInviteEmail } from "./emailTemplates.ts";

/**
 * Admins never choose passwords. A new user gets an invite link and an existing
 * user can be sent a reset link; both lead to the same place as "Forgot
 * password": Better Auth's /reset-password flow.
 *
 * That flow stores a token as a Verification row (`reset-password:<token>` →
 * userId) and checks only that row's expiry, so we mint the row ourselves to
 * give admin-sent links a longer life than self-service ones (1 hour, set in
 * auth.ts). On use, Better Auth creates the credential Account if the user has
 * none yet (an invited user), runs our breach check, clears mustChangePassword
 * and ends the user's sessions.
 */
export type PasswordLinkKind = "invite" | "reset";

const TOKEN_PREFIX = "reset-password:";

export const PASSWORD_LINK_LIFETIME_SECONDS: Record<PasswordLinkKind, number> = {
  invite: 7 * 24 * 60 * 60,
  reset: 24 * 60 * 60,
};

/** Has this user ever set a password? Invited users don't have one until they use the link. */
export async function hasPassword(userId: string): Promise<boolean> {
  const account = await prisma.account.findFirst({
    where: { userId, providerId: "credential" },
    select: { id: true },
  });
  return account !== null;
}

/**
 * Emails `user` a fresh link to set their password, replacing any earlier
 * unused link (so only the newest one works). Returns whether the email went
 * out; the token is kept either way, so a failed send can simply be retried.
 */
export async function sendPasswordLink(
  user: { id: string; name: string; email: string },
  kind: PasswordLinkKind,
): Promise<boolean> {
  const ctx = await auth.$context;
  const token = randomBytes(24).toString("base64url");

  await prisma.verification.deleteMany({
    where: { value: user.id, identifier: { startsWith: TOKEN_PREFIX } },
  });
  await ctx.internalAdapter.createVerificationValue({
    identifier: `${TOKEN_PREFIX}${token}`,
    value: user.id,
    expiresAt: new Date(Date.now() + PASSWORD_LINK_LIFETIME_SECONDS[kind] * 1000),
  });

  // Same shape as the link Better Auth emails for "Forgot password": its
  // /reset-password/:token endpoint checks the token, then redirects to the
  // frontend page (an origin it already trusts) with ?token=….
  const callbackURL = encodeURIComponent(`${process.env.FRONTEND_URL}/reset-password`);
  const url = `${ctx.baseURL}/reset-password/${token}?callbackURL=${callbackURL}`;

  const message =
    kind === "invite" ? renderInviteEmail(user, url) : renderAdminPasswordResetEmail(user, url);
  try {
    await mailer.send(message);
    return true;
  } catch (error) {
    console.error(`Failed to send password ${kind} email:`, error);
    Sentry.captureException(error);
    return false;
  }
}

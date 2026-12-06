import * as Sentry from "@sentry/bun";
import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { APIError, createAuthMiddleware, isAPIError } from "better-auth/api";
import { haveIBeenPwned } from "better-auth/plugins";
import { prisma } from "./prisma.ts";
import { mailer } from "./mailer.ts";
import { renderPasswordResetEmail } from "./emailTemplates.ts";
import {
  assertPasswordNotCompromised,
  COMPROMISED_PASSWORD_MESSAGE,
  PasswordCheckError,
} from "./passwords.ts";

async function clearMustChangePassword(userId: string) {
  await prisma.user.updateMany({
    where: { id: userId, mustChangePassword: true },
    data: { mustChangePassword: false },
  });
}

// Never let bookkeeping get in the way of signing in.
async function recordSignIn(userId: string) {
  try {
    await prisma.user.update({ where: { id: userId }, data: { lastLoginAt: new Date() } });
  } catch (error) {
    console.error("Failed to record sign-in:", error);
    Sentry.captureException(error);
  }
}

export const auth = betterAuth({
  database: prismaAdapter(prisma, { provider: "postgresql" }),
  databaseHooks: {
    session: {
      create: {
        // Deactivated users keep their credentials, so block them at session creation.
        before: async (session) => {
          const user = await prisma.user.findUnique({
            where: { id: session.userId },
            select: { deactivatedAt: true },
          });
          if (user?.deactivatedAt) {
            throw new APIError("FORBIDDEN", { message: "This account has been deactivated." });
          }
        },
      },
    },
  },
  emailAndPassword: {
    enabled: true,
    disableSignUp: true,
    minPasswordLength: 8,
    maxPasswordLength: 128,
    resetPasswordTokenExpiresIn: 60 * 60,
    // A reset is often because the account was compromised; end every session.
    revokeSessionsOnPasswordReset: true,
    sendResetPassword: async ({ user, url }) => {
      // Deactivated users get nothing, but the response is the same either way,
      // so the form doesn't reveal which emails have (active) accounts.
      if ((user as { deactivatedAt?: Date | null }).deactivatedAt) return;
      try {
        await mailer.send(renderPasswordResetEmail(user, url));
      } catch (error) {
        console.error("Failed to send password reset email:", error);
        Sentry.captureException(error);
      }
    },
    onPasswordReset: async ({ user }) => {
      await clearMustChangePassword(user.id);
    },
  },
  hooks: {
    // /reset-password consumes the one-time token before hashing, which is where
    // the haveIBeenPwned plugin checks — so a breached password would burn the
    // emailed link. Check first, while the link is still good.
    before: createAuthMiddleware(async (ctx) => {
      if (ctx.path !== "/reset-password") return;
      const newPassword: unknown = ctx.body?.newPassword;
      if (typeof newPassword !== "string") return;
      try {
        await assertPasswordNotCompromised(newPassword);
      } catch (error) {
        if (!(error instanceof PasswordCheckError)) throw error;
        throw new APIError(error.status === 400 ? "BAD_REQUEST" : "SERVICE_UNAVAILABLE", {
          message: error.message,
          code: error.status === 400 ? "PASSWORD_COMPROMISED" : "PASSWORD_CHECK_UNAVAILABLE",
        });
      }
    }),
    // After create-admin generates a password the user must choose their own
    // (see requireAuth); a successful self-service change clears that. The
    // reset-password flow clears it in onPasswordReset above.
    // Also records each successful email/password sign-in for the Users page.
    after: createAuthMiddleware(async (ctx) => {
      if (ctx.path === "/sign-in/email") {
        const userId = ctx.context.newSession?.user.id;
        if (userId) await recordSignIn(userId);
        return;
      }
      if (ctx.path !== "/change-password" || isAPIError(ctx.context.returned)) return;
      const userId = ctx.context.session?.user.id;
      if (userId) await clearMustChangePassword(userId);
    }),
  },
  plugins: [
    // Rejects passwords found in known breaches on change/reset-password (which
    // admin-sent invite and reset links also use, see passwordLinks.ts). The
    // create-admin script hashes its password itself, so it runs the same check
    // via assertPasswordNotCompromised (passwords.ts).
    haveIBeenPwned({
      enabled: process.env.NODE_ENV !== "test",
      customPasswordCompromisedMessage: COMPROMISED_PASSWORD_MESSAGE,
    }),
  ],
  // Better Auth's own rate limiter (on in production) and session IP tracking read
  // X-Forwarded-For by default; behind a proxy that sends the client IP in its own
  // header instead (CLIENT_IP_HEADER, see index.ts) read that, or every client
  // would share one rate-limit bucket.
  ...(process.env.CLIENT_IP_HEADER?.trim() && {
    advanced: { ipAddress: { ipAddressHeaders: [process.env.CLIENT_IP_HEADER.trim()] } },
  }),
  // TUNNEL_URL: optional public origin of a dev tunnel (e.g. ngrok) in front of the frontend.
  trustedOrigins: [
    process.env.FRONTEND_URL!,
    ...(process.env.TUNNEL_URL ? [process.env.TUNNEL_URL] : []),
  ],
  user: {
    additionalFields: {
      role: {
        type: ["Volunteer", "Admin"],
        required: false,
        defaultValue: "Volunteer",
        input: false,
      },
      deactivatedAt: {
        type: "date",
        required: false,
        input: false,
      },
      mustChangePassword: {
        type: "boolean",
        required: false,
        defaultValue: false,
        input: false,
      },
      lastLoginAt: {
        type: "date",
        required: false,
        input: false,
      },
      lastActiveAt: {
        type: "date",
        required: false,
        input: false,
      },
    },
  },
});

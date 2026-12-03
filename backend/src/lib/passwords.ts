import { isPasswordCompromised } from "better-auth/plugins";

export const COMPROMISED_PASSWORD_MESSAGE =
  "This password has appeared in a data breach. Please choose a different one.";

/** Thrown by assertPasswordNotCompromised; `status` is the HTTP status to send. */
export class PasswordCheckError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 503,
  ) {
    super(message);
  }
}

/**
 * The Have I Been Pwned check Better Auth's haveIBeenPwned plugin runs on its own
 * change/reset-password endpoints, for the paths that hash passwords themselves
 * (the create-admin script, and the early /reset-password check in auth.ts). Only the first five characters of the
 * password's SHA-1 hash leave the server. Fails closed like the plugin: if HIBP
 * can't be reached, the password is refused with a 503. Skipped under `bun test`
 * so tests never call the real API.
 */
export async function assertPasswordNotCompromised(
  password: string,
  check: (password: string) => Promise<boolean> = isPasswordCompromised,
  env: NodeJS.ProcessEnv = process.env,
): Promise<void> {
  if (env.NODE_ENV === "test") return;
  let compromised: boolean;
  try {
    compromised = await check(password);
  } catch {
    throw new PasswordCheckError(
      "Couldn't check the password against known breaches. Please try again in a minute.",
      503,
    );
  }
  if (compromised) throw new PasswordCheckError(COMPROMISED_PASSWORD_MESSAGE, 400);
}

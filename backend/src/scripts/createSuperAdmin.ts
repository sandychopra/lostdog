import { randomBytes } from "node:crypto";
import { parseArgs } from "node:util";
import { z } from "zod";
import { passwordSchema, userIdentitySchema } from "shared/schemas/users.ts";
import { prisma } from "../lib/prisma.ts";
import { createUserWithPassword } from "../lib/users.ts";
import { assertPasswordNotCompromised, PasswordCheckError } from "../lib/passwords.ts";

// Bootstrap for the platform's super admin, who creates organizations and
// locations from the app (and can enter any location). From backend/:
//
//   bun run create-super-admin --email you@example.org --name "Your Name"
//
// An existing account with that email is made super admin (its password is
// untouched). Otherwise a new account is created: the password comes from
// ADMIN_PASSWORD if set, else a random one is printed once and must be
// replaced at first sign-in. See docs/deployment.md.

const USAGE = 'Usage: bun run create-super-admin --email <email> --name "<full name>"';

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

const { values } = parseArgs({
  options: { email: { type: "string" }, name: { type: "string" } },
});

try {
  const email = z.email().safeParse(values.email ?? "");
  if (!email.success) fail(`A valid --email is required.\n\n${USAGE}`);

  const existing = await prisma.user.findUnique({
    where: { email: email.data },
    select: { id: true, name: true, isSuperAdmin: true },
  });
  if (existing) {
    if (existing.isSuperAdmin) {
      console.log(`${existing.name} <${email.data}> is already a super admin.`);
    } else {
      await prisma.user.update({ where: { id: existing.id }, data: { isSuperAdmin: true } });
      console.log(`${existing.name} <${email.data}> is now a super admin.`);
    }
  } else {
    const generatedPassword = process.env.ADMIN_PASSWORD
      ? null
      : randomBytes(18).toString("base64url");
    const parsed = userIdentitySchema.extend({ password: passwordSchema }).safeParse({
      name: values.name ?? "",
      email: email.data,
      password: process.env.ADMIN_PASSWORD ?? generatedPassword,
    });
    if (!parsed.success) fail(`${z.prettifyError(parsed.error)}\n\n${USAGE}`);
    const input = parsed.data;

    if (!generatedPassword) {
      try {
        await assertPasswordNotCompromised(input.password);
      } catch (error) {
        if (error instanceof PasswordCheckError) fail(`ADMIN_PASSWORD rejected: ${error.message}`);
        throw error;
      }
    }

    await createUserWithPassword(input, {
      mustChangePassword: generatedPassword !== null,
      isSuperAdmin: true,
    });
    console.log(`Created super admin ${input.name} <${input.email}>.`);
    if (generatedPassword) {
      console.log(
        `Temporary password (shown only once; you'll choose your own at first sign-in): ${generatedPassword}`,
      );
    }
  }
} finally {
  await prisma.$disconnect();
}

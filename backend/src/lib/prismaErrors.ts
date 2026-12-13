import { Prisma } from "../generated/prisma/client.ts";

/** A unique constraint refused the write (Prisma P2002), e.g. a slug or upload id already used. */
export function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

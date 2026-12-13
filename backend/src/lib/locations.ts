import type { Prisma } from "../generated/prisma/client.ts";

type Db = Prisma.TransactionClient;

/** The Friendly Shift Reminders every new location starts with (its Admins can edit them). */
export const DEFAULT_REMINDERS = [
  "Don't leave toys in the kennels or on the kennel tops. They're a hazard to cats and kittens, who can roll on them and fall.",
  "Clean the sink and the pooper scoopers at the end of every shift.",
  "Never let litter go down the sink drain. It clogs the pipes.",
  "Wipe up any messes straight into the trash can, not the sink.",
] as const;

/** "PetSmart 7 Corners" → "petsmart-7-corners", for organization/location slugs. */
export function slugify(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

/** Creates a location with its starting reminders. Kennels are added separately. */
export async function createLocation(
  tx: Db,
  args: {
    organizationId: number;
    name: string;
    slug?: string;
    timeZone?: string;
    notificationEmails?: string[];
  },
) {
  const location = await tx.location.create({
    data: {
      organizationId: args.organizationId,
      name: args.name,
      slug: args.slug ?? slugify(args.name),
      ...(args.timeZone && { timeZone: args.timeZone }),
      notificationEmails: args.notificationEmails ?? [],
    },
  });
  await tx.reminder.createMany({
    data: DEFAULT_REMINDERS.map((text, index) => ({
      locationId: location.id,
      text,
      sortOrder: index + 1,
    })),
  });
  return location;
}

/**
 * Finds a location for a script argument: its numeric id, or a slug (unique
 * within an organization, so a slug shared by two organizations is refused).
 */
export async function findLocationByArg(db: Pick<Db, "location">, arg: string) {
  if (/^\d+$/.test(arg)) {
    return db.location.findUnique({ where: { id: Number(arg) }, include: { organization: true } });
  }
  const matches = await db.location.findMany({
    where: { slug: arg },
    include: { organization: true },
  });
  if (matches.length > 1) {
    throw new Error(`More than one location has the slug "${arg}"; use its id instead.`);
  }
  return matches[0] ?? null;
}

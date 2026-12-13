import { parseArgs } from "node:util";
import { KennelState } from "shared/constants/kennelState.ts";
import { logActivity } from "../lib/activityLog.ts";
import { findLocationByArg } from "../lib/locations.ts";
import { prisma } from "../lib/prisma.ts";

// Creates a location's physical kennels (1–8 by default) as empty, Ready
// kennels. Safe for production, unlike `bun run seed`, which also creates demo
// cats and accounts. Idempotent: kennels that already exist are left
// untouched, whatever their state or occupants. See docs/deployment.md. From backend/:
//
//   bun run seed-kennels --location <id or slug> [--count 8]

const { values } = parseArgs({
  options: { location: { type: "string" }, count: { type: "string" } },
});
if (!values.location) {
  console.error("Usage: bun run seed-kennels --location <id or slug> [--count 8]");
  process.exit(1);
}
const count = values.count === undefined ? 8 : Number(values.count);
if (!Number.isInteger(count) || count < 1 || count > 200) {
  console.error("--count must be a whole number from 1 to 200");
  process.exit(1);
}
const location = await findLocationByArg(prisma, values.location);
if (!location) {
  console.error(`No location "${values.location}".`);
  process.exit(1);
}
const locationId = location.id;

const KENNEL_NUMBERS = Array.from({ length: count }, (_, i) => i + 1);

const created: number[] = [];
const existing: number[] = [];

try {
  for (const number of KENNEL_NUMBERS) {
    const wasCreated = await prisma.$transaction(async (tx) => {
      const found = await tx.kennel.findUnique({
        where: { locationId_number: { locationId, number } },
        select: { id: true },
      });
      if (found) return false;
      const kennel = await tx.kennel.create({
        data: { locationId, number, state: KennelState.Ready },
      });
      await logActivity(tx, {
        entityType: "Kennel",
        entityId: kennel.id,
        action: "Create",
        actorId: null,
        description: `Kennel ${number} created`,
      });
      return true;
    });
    (wasCreated ? created : existing).push(number);
  }

  const list = (numbers: number[]) => (numbers.length ? numbers.join(", ") : "none");
  console.log(
    `${location.organization.name} / ${location.name}: created kennels ${list(created)}. Already present: ${list(existing)}.`,
  );
} finally {
  await prisma.$disconnect();
}

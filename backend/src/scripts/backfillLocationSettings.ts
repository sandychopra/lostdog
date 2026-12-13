import { prisma } from "../lib/prisma.ts";

// One-time, after the organizations-and-locations migration: carries the old
// app-wide email settings over to the location(s) that existed then. Every
// location with no recipients gets NOTIFICATION_TO (comma-separated), and every
// location still on the default zone gets APP_TIMEZONE. After this, set them
// per location in the app and drop both env vars. From backend/:
//
//   bun run backfill-location-settings

const recipients = (process.env.NOTIFICATION_TO ?? "")
  .split(",")
  .map((email) => email.trim())
  .filter(Boolean);
const timeZone = process.env.APP_TIMEZONE?.trim();

try {
  if (recipients.length === 0 && !timeZone) {
    console.log("Neither NOTIFICATION_TO nor APP_TIMEZONE is set; nothing to copy.");
  } else {
    if (timeZone) {
      // Throws a RangeError for an unknown zone, before anything is saved.
      new Intl.DateTimeFormat("en-US", { timeZone });
    }
    const locations = await prisma.location.findMany({ orderBy: { id: "asc" } });
    for (const location of locations) {
      const data = {
        ...(recipients.length > 0 &&
          location.notificationEmails.length === 0 && { notificationEmails: recipients }),
        ...(timeZone && location.timeZone === "America/New_York" && { timeZone }),
      };
      if (Object.keys(data).length === 0) continue;
      await prisma.location.update({ where: { id: location.id }, data });
      console.log(`${location.name}: ${JSON.stringify(data)}`);
    }
  }
} finally {
  await prisma.$disconnect();
}

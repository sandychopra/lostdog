import { NotificationType } from "shared/constants/notificationType.ts";
import {
  ALL_KENNELS_OCCUPIED,
  KENNEL_STATE_LABELS,
  isKennelStateWorthReporting,
} from "shared/constants/kennelState.ts";
import { ChecklistActionType } from "shared/constants/checklistActionType.ts";
import {
  foodRow,
  foodSummary,
  litterBoxRow,
  litterBoxSummary,
  type FoodRow,
  type FoodSummary,
} from "shared/constants/catEntrySummary.ts";
import type { Prisma } from "../generated/prisma/client.ts";
import type { EmailContent, EmailMessage } from "./mailer.ts";
import { partnerRescueLabel } from "shared/constants/partnerRescue.ts";

const catSelect = { select: { id: true, name: true } } as const;
const kennelSelect = { select: { id: true, number: true } } as const;

/** The location a notification or report belongs to: who gets it, and how to label it. */
const locationEmailSelect = {
  select: {
    id: true,
    name: true,
    timeZone: true,
    notificationEmails: true,
    organization: { select: { name: true, partnerRescueName: true } },
  },
} as const;

export const notificationEmailInclude = {
  location: locationEmailSelect,
  cat: {
    select: {
      id: true,
      name: true,
      pickupAt: true,
      kennel: kennelSelect,
      // A cat with kennel mates has no kennel of its own; the group holds it.
      kennelMates: { select: { kennel: kennelSelect } },
    },
  },
  kennel: kennelSelect,
  createdBy: { select: { name: true } },
  checklist: {
    select: {
      actions: {
        orderBy: { order: "asc" },
        include: {
          kennel: kennelSelect,
          cat: catSelect,
          kennelMates: { select: { cats: catSelect } },
        },
      },
    },
  },
  kennelMoveRequests: {
    include: {
      cat: catSelect,
      kennelMates: { select: { cats: catSelect } },
      fromKennel: kennelSelect,
      toKennel: kennelSelect,
      requestedBy: { select: { name: true } },
    },
  },
} satisfies Prisma.NotificationInclude;

export const shiftReportEmailInclude = {
  location: locationEmailSelect,
  author: { select: { name: true } },
  catEntries: {
    orderBy: { id: "asc" },
    include: {
      cat: catSelect,
      kennelMates: { select: { cats: catSelect, bonded: true } },
      kennelMatesDetails: { include: { cat: catSelect } },
    },
  },
  meetAndGreets: { orderBy: { id: "asc" }, include: { cats: { include: { cat: catSelect } } } },
  playGroups: { orderBy: { id: "asc" }, include: { cats: { include: { cat: catSelect } } } },
  medicalNotes: { orderBy: { cat: { name: "asc" } }, include: { cat: catSelect } },
  kennelsStatus: { include: { kennel: kennelSelect } },
} satisfies Prisma.ShiftReportInclude;

export type NotificationForEmail = Prisma.NotificationGetPayload<{
  include: typeof notificationEmailInclude;
}>;
export type ShiftReportForEmail = Prisma.ShiftReportGetPayload<{
  include: typeof shiftReportEmailInclude;
}>;

// dewormer/probiotic reminders are in-app only.
export const EMAILED_NOTIFICATION_TYPES = [
  NotificationType.NewArrival,
  NotificationType.PendingAdoption,
  NotificationType.Adopted,
  NotificationType.BackAvailable,
  NotificationType.ReturnedToPartner,
  NotificationType.PickedUp,
  NotificationType.KennelMoveRequested,
  NotificationType.KennelNeedsReset,
  NotificationType.Manual,
  NotificationType.MedicalConcern,
  NotificationType.Readmitted,
  NotificationType.TransferredOut,
  NotificationType.TransferredIn,
] as const;

const SHIFT_LABELS: Record<string, string> = {
  Morning: "Morning",
  MidDay: "Mid-day",
  Evening: "Evening",
};

/** A link into the app that also switches the reader to the email's location. */
function appLink(path: string, locationId: number): string {
  const separator = path.includes("?") ? "&" : "?";
  return `${process.env.FRONTEND_URL ?? ""}${path}${separator}location=${locationId}`;
}

/** "[7 Corners] …": readers on several locations' lists can tell them apart. */
function withLocation(subject: string, location: { name: string }): string {
  return `[${location.name}] ${subject}`;
}

function formatDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

// The server runs in UTC (Railway), so times are shown in the location's own
// zone (Location.timeZone), with the zone name spelled out (e.g. "Nov 28, 2026
// at 3:00 PM EST").
function formatDateTime(date: Date, timeZone: string): string {
  return date.toLocaleString("en-US", {
    timeZone,
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  });
}

function names(cats: { name: string }[]): string {
  return cats.map((c) => c.name).join(", ");
}

function checklistLine(
  action: NonNullable<NotificationForEmail["checklist"]>["actions"][number],
  index: number,
): string {
  const prefix = `${index + 1}. `;
  switch (action.actionType) {
    case ChecklistActionType.ResetKennel:
      return `${prefix}Reset kennel ${action.kennel?.number}`;
    case ChecklistActionType.MoveCat: {
      const who = action.cat?.name ?? names(action.kennelMates?.cats ?? []);
      return `${prefix}Move ${who} to kennel ${action.kennel?.number}`;
    }
    default:
      return `${prefix}${action.description ?? ""}`;
  }
}

export function renderNotificationEmail(notification: NotificationForEmail): EmailContent {
  const catName = notification.cat?.name ?? "A cat";
  const kennelNumber =
    notification.cat?.kennel?.number ??
    notification.cat?.kennelMates?.kennel?.number ??
    notification.kennel?.number;
  const lines: string[] = [];
  let subject: string;
  const partner = partnerRescueLabel(notification.location.organization.partnerRescueName);

  switch (notification.type) {
    case NotificationType.NewArrival:
      subject = `New arrival: ${catName}`;
      lines.push(`${catName} has arrived.`);
      if (kennelNumber !== undefined) lines.push(`Kennel: ${kennelNumber}`);
      break;
    case NotificationType.Readmitted:
      subject = `Back at PetSmart: ${catName}`;
      lines.push(`${catName} is back at PetSmart and available for adoption.`);
      if (kennelNumber !== undefined) lines.push(`Kennel: ${kennelNumber}`);
      break;
    case NotificationType.PendingAdoption:
    case NotificationType.Adopted: {
      const label = notification.type === NotificationType.Adopted ? "adopted" : "pending adoption";
      subject = `${catName} is ${label}`;
      lines.push(`${catName} is now ${label}.`);
      if (kennelNumber !== undefined) lines.push(`Kennel: ${kennelNumber}`);
      if (notification.cat?.pickupAt) {
        lines.push(
          `Scheduled pickup: ${formatDateTime(notification.cat.pickupAt, notification.location.timeZone)}`,
        );
      }
      break;
    }
    case NotificationType.BackAvailable:
      subject = `${catName} is available again`;
      lines.push(`${catName} is back available for adoption.`);
      if (kennelNumber !== undefined) lines.push(`Kennel: ${kennelNumber}`);
      break;
    case NotificationType.TransferredOut:
      subject = `${catName} moved to another location`;
      lines.push(`${notification.message ?? `${catName} moved to another location`}.`);
      lines.push(`${catName} is no longer at ${notification.location.name}.`);
      break;
    case NotificationType.TransferredIn:
      subject = `Arrived from another location: ${catName}`;
      lines.push(`${notification.message ?? `${catName} moved here`}.`);
      if (kennelNumber !== undefined) lines.push(`Kennel: ${kennelNumber}`);
      break;
    case NotificationType.ReturnedToPartner:
      subject = `${catName} returned to ${partner}`;
      lines.push(`${catName} is returning to ${partner} and is no longer at this location.`);
      break;
    case NotificationType.PickedUp:
      subject = `${catName} has been picked up`;
      lines.push(`${catName} has been picked up by their adopter and has left the shelter.`);
      break;
    case NotificationType.KennelNeedsReset:
      subject = `Kennel ${notification.kennel?.number} needs reset`;
      lines.push(`Kennel ${notification.kennel?.number} needs to be reset.`);
      break;
    case NotificationType.KennelMoveRequested: {
      const move = notification.kennelMoveRequests[0];
      const who = move?.cat?.name ?? names(move?.kennelMates?.cats ?? []);
      subject = `Kennel move requested: ${who || catName}`;
      lines.push(
        `Move ${who || catName} from kennel ${move?.fromKennel.number} to kennel ${move?.toKennel.number}.`,
      );
      if (move?.reason) lines.push(`Reason: ${move.reason}`);
      if (move) lines.push(`Requested by: ${move.requestedBy.name}`);
      break;
    }
    case NotificationType.Manual:
      subject = notification.title ?? "Announcement";
      if (notification.message) lines.push(notification.message);
      if (notification.createdBy) lines.push(`Posted by: ${notification.createdBy.name}`);
      if (notification.checklist && notification.checklist.actions.length > 0) {
        lines.push("", "Tasks:", ...notification.checklist.actions.map(checklistLine));
      }
      break;
    case NotificationType.MedicalConcern:
      subject = `Urgent medical or behavior concern: ${catName}`;
      if (notification.message) lines.push(notification.message);
      if (kennelNumber !== undefined) lines.push(`Kennel: ${kennelNumber}`);
      if (notification.createdBy) lines.push(`Reported by: ${notification.createdBy.name}`);
      break;
    default:
      throw new Error(`No email template for notification type ${notification.type}`);
  }

  lines.push("", `View in the app: ${appLink("/notifications", notification.location.id)}`);
  return { subject: withLocation(subject, notification.location), text: lines.join("\n") };
}

interface EmailItem {
  label?: string;
  text: string;
  sub?: { label: string; text: string }[];
}

interface EmailSection {
  heading: string;
  /** The plain-text email's lines, and the HTML's unless there's a table. */
  items: EmailItem[];
  /** HTML only: a table in place of the list (text tables don't line up in mail clients). */
  table?: { headers: string[]; rows: (string | null)[][] };
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function itemText(label: string | undefined, text: string): string {
  if (!label) return text;
  return text ? `${label}: ${text}` : label;
}

function sectionsToText(sections: EmailSection[]): string[] {
  const lines: string[] = [];
  for (const section of sections) {
    lines.push("", `${section.heading}:`);
    for (const item of section.items) {
      lines.push(`- ${itemText(item.label, item.text)}`);
      for (const sub of item.sub ?? []) lines.push(`    ${itemText(sub.label, sub.text)}`);
    }
  }
  return lines;
}

function itemHtml(label: string | undefined, text: string): string {
  const body = escapeHtml(text).replace(/\n/g, "<br>");
  if (!label) return body;
  return text
    ? `<strong>${escapeHtml(label)}:</strong> ${body}`
    : `<strong>${escapeHtml(label)}</strong>`;
}

const CELL_STYLE = "padding:4px 12px 4px 0;text-align:left;vertical-align:top";

// Like the report page's tables; a cell not recorded reads "—".
function tableHtml(table: NonNullable<EmailSection["table"]>): string {
  const head = table.headers
    .map((h) => `<th style="${CELL_STYLE};border-bottom:1px solid #e5e7eb">${escapeHtml(h)}</th>`)
    .join("");
  const rows = table.rows
    .map(
      (row) =>
        `<tr>${row
          .map(
            (cell) =>
              `<td style="${CELL_STYLE}">${
                cell === null
                  ? `<span style="color:#6b7280">—</span>`
                  : escapeHtml(cell).replace(/\n/g, "<br>")
              }</td>`,
          )
          .join("")}</tr>`,
    )
    .join("");
  return `<table style="border-collapse:collapse;font-size:14px"><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table>`;
}

function sectionsToHtml(sections: EmailSection[]): string {
  return sections
    .map((section) => {
      const heading = `<p style="margin:16px 0 4px"><strong>${escapeHtml(section.heading)}</strong></p>`;
      if (section.table) return heading + tableHtml(section.table);
      const items = section.items
        .map((item) => {
          const sub =
            item.sub && item.sub.length > 0
              ? `<ul style="margin:2px 0;padding-left:20px">${item.sub
                  .map((s) => `<li>${itemHtml(s.label, s.text)}</li>`)
                  .join("")}</ul>`
              : "";
          return `<li style="margin:2px 0">${itemHtml(item.label, item.text)}${sub}</li>`;
        })
        .join("");
      return `${heading}<ul style="margin:0;padding-left:20px">${items}</ul>`;
    })
    .join("");
}

function catListItem(cats: { name: string }[], note: string | null): EmailItem {
  return { label: names(cats), text: note ?? "" };
}

export function renderShiftReportEmail(report: ShiftReportForEmail): EmailContent {
  const shift = report.shiftType ? (SHIFT_LABELS[report.shiftType] ?? report.shiftType) : "Shift";
  const split = report.isSplitShift ? ` (split shift, ${report.splitShiftPosition})` : "";
  const updated = report.resubmitted ? "(Updated) " : "";
  const subject = `${updated}Shift report: ${formatDate(report.date)} ${shift}${split} — ${report.author.name}`;
  const title = `Shift report — ${formatDate(report.date)}, ${shift}${split}`;
  const volunteer = `Volunteer: ${report.author.name}`;

  const sections: EmailSection[] = [];
  const add = (heading: string, items: EmailItem[], table?: EmailSection["table"]) => {
    if (items.length > 0) sections.push({ heading, items, table });
  };

  const kennelsToReport = report.kennelsStatus
    .filter((k) => isKennelStateWorthReporting(k.reportedState))
    .sort((a, b) => a.kennel.number - b.kennel.number)
    .map((k) => ({
      label: `Kennel ${k.kennel.number}`,
      text: KENNEL_STATE_LABELS[k.reportedState],
    }));
  add(
    "Kennel status",
    // Every reported kennel Occupied: say so rather than dropping the section.
    kennelsToReport.length === 0 && report.kennelsStatus.length > 0
      ? [{ text: ALL_KENNELS_OCCUPIED }]
      : kennelsToReport,
  );
  const catCell = (row: { label: string; bonded: boolean }) =>
    row.bonded ? `${row.label} (bonded pair)` : row.label;
  add("Litter box", report.catEntries.map(litterBoxSummary), {
    headers: ["Cat", "Fecal score", "Pee", "Notes"],
    rows: report.catEntries.map(litterBoxRow).map((r) =>
      // Only a draft can be blank (submitting requires fecal and pee); say so once.
      r.fecal === null && r.pee === null && r.notes === null
        ? [catCell(r), "Not recorded", "", ""]
        : [catCell(r), r.fecal, r.pee, r.notes],
    ),
  });
  const foodRows = report.catEntries.map(foodRow).filter((r): r is FoodRow => r !== null);
  add(
    "Food",
    report.catEntries.map(foodSummary).filter((f): f is FoodSummary => f !== null),
    {
      headers: ["Cat", "Dry food", "Wet food", "Notes"],
      rows: foodRows.map((r) => {
        // Kennel mates' wet food and notes are per cat ("Obsidian: Some").
        const wet = r.perCat.filter((c) => c.wet !== null).map((c) => `${c.name}: ${c.wet}`);
        const notes = [
          ...(r.notes ? [r.notes] : []),
          ...r.perCat.filter((c) => c.notes !== null).map((c) => `${c.name}: ${c.notes}`),
        ];
        return [
          catCell(r),
          r.dry,
          wet.length > 0 ? wet.join("\n") : r.wet,
          notes.length > 0 ? notes.join("\n") : null,
        ];
      }),
    },
  );
  add(
    "Medical notes",
    report.medicalNotes.map((m) => ({
      label: m.urgent ? `${m.cat.name} (URGENT)` : m.cat.name,
      text: m.note,
    })),
  );
  add(
    "Meet & greets",
    report.meetAndGreets.map((mg) =>
      catListItem(
        mg.cats.map((c) => c.cat),
        mg.note,
      ),
    ),
  );
  add(
    "Play groups",
    report.playGroups.map((pg) =>
      catListItem(
        pg.cats.map((c) => c.cat),
        pg.note,
      ),
    ),
  );
  // Overall notes go last, just before the link to the report's photos.
  for (const [heading, notes] of [
    ["Cleaning notes", report.cleaningNotes],
    ["Supplies notes", report.suppliesNotes],
    ["Other notes", report.otherNotes],
  ] as const) {
    if (notes) add(heading, [{ text: notes }]);
  }

  const link = appLink(`/shift-reports/${report.id}`, report.location.id);
  const text = [
    title,
    volunteer,
    ...sectionsToText(sections),
    "",
    `Photos are not included; view the full report in the app: ${link}`,
  ].join("\n");
  const html = [
    `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.45;color:#1f2937">`,
    `<p style="margin:0 0 2px;font-size:16px"><strong>${escapeHtml(title)}</strong></p>`,
    `<p style="margin:0">${escapeHtml(volunteer)}</p>`,
    sectionsToHtml(sections),
    `<p style="margin:16px 0 0">Photos are not included; <a href="${escapeHtml(link)}">view the full report in the app</a>.</p>`,
    `</div>`,
  ].join("");
  return { subject: withLocation(subject, report.location), text, html };
}

/** Sent to one user (not a location's notification list) from Better Auth's sendResetPassword. */
export function renderPasswordResetEmail(
  user: { name: string; email: string },
  url: string,
): EmailMessage {
  return {
    to: user.email,
    subject: "Reset your Biscuits password",
    text: [
      `Hi ${user.name},`,
      "",
      "Someone (hopefully you) asked to reset the password for your shift-report account. Open this link to choose a new one:",
      "",
      url,
      "",
      "The link works once and expires in 1 hour. If you didn't ask for this, you can ignore this email; your password won't change.",
    ].join("\n"),
  };
}

/** Sent to a new user by passwordLinks.ts: the link sets their first password. */
export function renderInviteEmail(
  user: { name: string; email: string },
  url: string,
): EmailMessage {
  return {
    to: user.email,
    subject: "Set up your Biscuits account",
    text: [
      `Hi ${user.name},`,
      "",
      "An admin has created a shift-report account for you. Open this link to choose your password:",
      "",
      url,
      "",
      `Then sign in with this email address (${user.email}) and your new password.`,
      "",
      'The link works once and expires in 7 days. If it has expired, use "Forgot password" on the sign-in page or ask an admin to resend it.',
    ].join("\n"),
  };
}

/**
 * Sent when a location Admin adds someone who already has an account (they
 * help at another location too): same sign-in, one more location to pick.
 */
export function renderAddedToLocationEmail(
  user: { name: string; email: string },
  location: { name: string; organizationName: string },
  url: string,
): EmailMessage {
  return {
    to: user.email,
    subject: `You've been added to ${location.name}`,
    text: [
      `Hi ${user.name},`,
      "",
      `An admin added you to ${location.name} (${location.organizationName}) in Biscuits. Sign in with your usual email and password, then pick ${location.name} from the location menu:`,
      "",
      url,
    ].join("\n"),
  };
}

/** Sent when the super admin makes an existing account an organization admin. */
export function renderOrganizationAdminEmail(
  user: { name: string; email: string },
  organization: { name: string },
  url: string,
): EmailMessage {
  return {
    to: user.email,
    subject: `You're now an admin of ${organization.name}`,
    text: [
      `Hi ${user.name},`,
      "",
      `You're now an admin of ${organization.name} in Biscuits, so you can manage every one of its locations. Sign in with your usual email and password, then pick a location from the menu under "Biscuits":`,
      "",
      url,
    ].join("\n"),
  };
}

/** Sent by passwordLinks.ts when an admin sends an existing user a reset link. */
export function renderAdminPasswordResetEmail(
  user: { name: string; email: string },
  url: string,
): EmailMessage {
  return {
    to: user.email,
    subject: "Reset your Biscuits password",
    text: [
      `Hi ${user.name},`,
      "",
      "An admin sent you a link to reset the password for your shift-report account. Open it to choose a new one:",
      "",
      url,
      "",
      "The link works once and expires in 24 hours. Until you use it, your current password keeps working.",
    ].join("\n"),
  };
}

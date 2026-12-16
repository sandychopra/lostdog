import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, ChevronLeft, ChevronRight, Lightbulb } from "lucide-react";
import NotificationTypeIcon from "./NotificationTypeIcon";
import { KENNEL_STATE_LABELS, KennelState } from "shared/constants/kennelState.ts";
import { NotificationType } from "shared/constants/notificationType.ts";
import { shiftTypeLabel } from "shared/constants/shiftType.ts";
import { api } from "../lib/api";
import { authClient } from "../lib/auth-client";
import {
  notificationTypeLabel,
  isAboutDepartedCat,
  isNotYetDue,
  kindOf,
  notificationHeadline,
  type Notification,
} from "../lib/notifications";
import { useMyDraft } from "../lib/useMyDraft";
import { useReminders, type Reminder } from "../lib/reminders";
import { cn } from "../lib/utils";
import AppLayout from "./AppLayout";
import { InlineEmptyState } from "./EmptyState";
import KennelTile from "./KennelTile";
import { ReportMedicalConcernButton } from "./MedicalConcernDialog";
import { formatReportDate, formatReportDay, type ShiftReport } from "./ShiftReportsTable";
import { Badge } from "./ui/badge";
import { Button, buttonVariants } from "./ui/button";
import { Card } from "./ui/card";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "./ui/collapsible";
import { Skeleton } from "./ui/skeleton";
import { useIsLocationAdmin, useLocationStorageKey, usePartnerName } from "../lib/location";

const NEEDS_ACTION_SHOWN = 3;
const ANNOUNCEMENTS_SHOWN = 2;
const ANNOUNCEMENT_DAYS = 14;
const OVERVIEW_DISMISSED_KEY = "home.overviewDismissed";
const REMINDER_LAST_SEEN_KEY = "home.reminderLastSeen";

function HomeCard({
  title,
  seeAll,
  attention,
  children,
}: {
  title: ReactNode;
  seeAll?: { to: string; label?: string };
  /** Something here is waiting on someone: the gold edge open notification cards use. */
  attention?: boolean;
  children: ReactNode;
}) {
  return (
    <Card className={cn("gap-3 p-4", attention && "border-l-4 border-l-gold bg-gold-wash")}>
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-lg font-semibold">{title}</h2>
        {seeAll && (
          <Link to={seeAll.to} className="text-sm font-medium text-blue hover:underline">
            {seeAll.label ?? "See all"}
          </Link>
        )}
      </div>
      {children}
    </Card>
  );
}

function readLastSeenReminder(key: string): number | null {
  try {
    const value = Number(localStorage.getItem(key));
    return Number.isInteger(value) && value > 0 ? value : null;
  } catch {
    return null;
  }
}

function RemindersCard({ isAdmin }: { isAdmin: boolean }) {
  const { data: reminders } = useReminders();
  if (!reminders || reminders.length === 0) return null;
  return <ReminderRotator reminders={reminders} isAdmin={isAdmin} />;
}

/**
 * Each visit to Home shows the reminder after the one last seen on this
 * device, so regulars work through all of them instead of one per day.
 */
function ReminderRotator({ reminders, isAdmin }: { reminders: Reminder[]; isAdmin: boolean }) {
  // Each location has its own reminders, so each remembers its own place.
  const storageKey = useLocationStorageKey(REMINDER_LAST_SEEN_KEY);
  const count = reminders.length;
  const [position, setPosition] = useState(() => {
    const lastSeen = reminders.findIndex((r) => r.id === readLastSeenReminder(storageKey));
    return lastSeen < 0 ? 0 : lastSeen + 1;
  });
  // The list can shrink under us (an Admin hides one), so wrap on every render.
  const index = ((position % count) + count) % count;
  const reminder = reminders[index]!;

  // Remember what was shown, arrows included. Writing the same id twice is
  // harmless, so StrictMode's double-run effects don't skip a reminder.
  useEffect(() => {
    try {
      localStorage.setItem(storageKey, String(reminder.id));
    } catch {
      // Private mode or blocked storage: Home just starts from the first one.
    }
  }, [storageKey, reminder.id]);

  // A tip, not a task: set apart by a rule instead of a card, so it reads
  // quieter than the sections that need doing.
  return (
    <aside
      aria-labelledby="friendly-shift-reminder"
      className="space-y-2 border-l-4 border-l-navy/20 py-1 pl-4"
    >
      <div className="flex items-center justify-between gap-3">
        <h2
          id="friendly-shift-reminder"
          className="flex items-center gap-2 text-base font-semibold text-navy"
        >
          <Lightbulb className="size-5" aria-hidden />
          Friendly Shift Reminder
        </h2>
        {isAdmin && (
          <Link to="/reminders" className="text-sm font-medium text-blue hover:underline">
            Manage
          </Link>
        )}
      </div>
      <p aria-live="polite">{reminder.text}</p>
      {count > 1 && (
        <div className="flex items-center justify-end gap-1">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Previous reminder"
            onClick={() => setPosition(index - 1)}
          >
            <ChevronLeft />
          </Button>
          <span className="text-sm text-muted-foreground tabular-nums">
            {index + 1} of {count}
          </span>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Next reminder"
            onClick={() => setPosition(index + 1)}
          >
            <ChevronRight />
          </Button>
        </div>
      )}
    </aside>
  );
}

function ReportCard() {
  const { data: draft, isLoading } = useMyDraft();
  if (isLoading) return <Skeleton className="h-28 w-full" />;
  return (
    <HomeCard title="Your shift report">
      {draft ? (
        <>
          <p className="text-sm text-muted-foreground">
            You have a draft for{" "}
            {draft.shiftType
              ? `${shiftTypeLabel(draft.shiftType)}, ${formatReportDay(draft.date)}`
              : formatReportDay(draft.date)}
            .
          </p>
          <Link to={`/shift-reports/${draft.id}/edit`} className={cn(buttonVariants(), "w-fit")}>
            Continue your draft
          </Link>
        </>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
            Starting a shift? Your report saves as a draft as you go.
          </p>
          <Link to="/shift-reports/new" className={cn(buttonVariants(), "w-fit")}>
            Start a shift report
          </Link>
        </>
      )}
    </HomeCard>
  );
}

function NeedsActionCard({ notifications }: { notifications: Notification[] | undefined }) {
  const partnerName = usePartnerName();
  // Same rule as the Notifications page's "Needs action" chip, so the count
  // matches what "See all" shows.
  const open = (notifications ?? []).filter(
    (n) => !isNotYetDue(n) && !isAboutDepartedCat(n) && kindOf(n) === "action",
  );
  // Wait for the list, so "All caught up!" never flashes before the tasks load.
  if (!notifications) return null;
  if (open.length === 0) {
    return (
      <HomeCard title="Needs action">
        <InlineEmptyState
          illustration="heartCheck"
          title="All caught up!"
          text="No open tasks right now."
        />
      </HomeCard>
    );
  }
  return (
    <HomeCard
      title={
        <>
          Needs action <Badge variant="warning">{open.length}</Badge>
        </>
      }
      seeAll={{ to: "/notifications?kind=action" }}
      attention
    >
      <ul className="divide-y">
        {open.slice(0, NEEDS_ACTION_SHOWN).map((n) => (
          <li key={n.id} className="py-2 first:pt-0 last:pb-0">
            <span className="flex items-center gap-1 text-sm text-muted-foreground">
              <NotificationTypeIcon notification={n} />
              {notificationTypeLabel(n, partnerName)}
            </span>
            <p className="font-medium">{notificationHeadline(n)}</p>
          </li>
        ))}
      </ul>
    </HomeCard>
  );
}

function MedicalCard({ notifications }: { notifications: Notification[] | undefined }) {
  const partnerName = usePartnerName();
  // Same rule as the Notifications page's "Medical" chip: open medical
  // concerns, dewormer and probiotic reminders.
  const open = (notifications ?? []).filter(
    (n) => !isNotYetDue(n) && !isAboutDepartedCat(n) && kindOf(n) === "medical",
  );
  return (
    <HomeCard
      title={<>Medical {open.length > 0 && <Badge variant="warning">{open.length}</Badge>}</>}
      seeAll={open.length > 0 ? { to: "/notifications?kind=medical" } : undefined}
      attention={open.length > 0}
    >
      {/* Nothing until the list loads, so "All clear" can't flash first. */}
      {!notifications ? null : open.length === 0 ? (
        <InlineEmptyState title="All clear" text="No medical concerns right now." />
      ) : (
        <ul className="divide-y">
          {open.slice(0, NEEDS_ACTION_SHOWN).map((n) => (
            <li key={n.id} className="py-2 first:pt-0 last:pb-0">
              <span className="flex items-center gap-1 text-sm text-muted-foreground">
                <NotificationTypeIcon notification={n} />
                {notificationTypeLabel(n, partnerName)}
              </span>
              <p className="font-medium">{notificationHeadline(n)}</p>
              {n.type === NotificationType.MedicalConcern && n.message && (
                <p className="line-clamp-2 text-sm text-muted-foreground">{n.message}</p>
              )}
            </li>
          ))}
        </ul>
      )}
      <div>
        <ReportMedicalConcernButton size="sm" />
      </div>
    </HomeCard>
  );
}

function KennelsCard() {
  const { data: kennels } = useQuery({
    queryKey: ["kennels"],
    queryFn: async () => {
      const { data } = await api.get<{
        kennels: { id: number; number: number; state: KennelState }[];
      }>("/api/kennels");
      return data.kennels;
    },
  });
  const sorted = [...(kennels ?? [])].sort((a, b) => a.number - b.number);
  if (sorted.length === 0) return null;
  // Occupied kennels are the normal case; everything else (empty, needs
  // reset, planned for an arrival) is what a volunteer should look at.
  const occupied = sorted.filter((k) => k.state === KennelState.Occupied);
  const toCheck = sorted.filter((k) => k.state !== KennelState.Occupied);
  return (
    <HomeCard title="Kennels" seeAll={{ to: "/kennels" }}>
      <KennelGroup title="Unoccupied" kennels={toCheck} empty="Every kennel is occupied." />
      <KennelGroup title="Occupied" kennels={occupied} empty="No kennels are occupied." />
    </HomeCard>
  );
}

function KennelGroup({
  title,
  kennels,
  empty,
}: {
  title: string;
  kennels: { id: number; number: number; state: KennelState }[];
  empty: string;
}) {
  return (
    <section aria-label={title} className="space-y-2">
      <h3 className="text-sm font-semibold text-muted-foreground">
        {title} ({kennels.length})
      </h3>
      {kennels.length > 0 ? (
        <ul className="flex flex-wrap gap-3">
          {kennels.map((k) => (
            <li key={k.id}>
              <Link
                to={`/kennels/${k.id}`}
                className="flex flex-col items-center gap-1 rounded-lg focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                aria-label={`Kennel ${k.number}: ${KENNEL_STATE_LABELS[k.state]}`}
              >
                <KennelTile number={k.number} state={k.state} />
                <span className="text-sm text-muted-foreground">
                  {KENNEL_STATE_LABELS[k.state]}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">{empty}</p>
      )}
    </section>
  );
}

function LastShiftCard() {
  const { data: report } = useQuery({
    queryKey: ["shiftReports", "latest"],
    queryFn: async () => {
      const { data } = await api.get<{ shiftReport: ShiftReport | null }>(
        "/api/shift-reports/latest",
      );
      return data.shiftReport;
    },
  });
  if (!report) return null;
  const notes = [
    ...report.medicalNotes.map((m) => ({ label: m.cat.name, text: m.note })),
    ...(report.suppliesNotes ? [{ label: "Supplies", text: report.suppliesNotes }] : []),
    ...(report.otherNotes ? [{ label: "Other", text: report.otherNotes }] : []),
  ];
  return (
    <HomeCard
      title="Last shift"
      seeAll={{ to: `/shift-reports/${report.id}`, label: "Full report" }}
    >
      <p className="text-sm text-muted-foreground">
        {formatReportDate(report.date)} — {shiftTypeLabel(report.shiftType)}, by{" "}
        {report.author.name}
      </p>
      {notes.length > 0 ? (
        <dl className="space-y-1 text-sm">
          {notes.map((note, i) => (
            <div key={i}>
              <dt className="inline font-semibold">{note.label}: </dt>
              <dd className="inline">{note.text}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="text-sm">No medical, supplies or other notes.</p>
      )}
    </HomeCard>
  );
}

function AnnouncementsCard({ notifications }: { notifications: Notification[] }) {
  // The query already covers only the last ANNOUNCEMENT_DAYS days. Tasks (posts
  // with steps) show under Needs action instead.
  const recent = notifications
    .filter((n) => n.type === NotificationType.Manual && !n.checklist)
    .slice(0, ANNOUNCEMENTS_SHOWN);
  if (recent.length === 0) return null;
  return (
    <HomeCard title="Announcements" seeAll={{ to: "/notifications" }}>
      <ul className="divide-y">
        {recent.map((n) => (
          <li key={n.id} className="py-2 first:pt-0 last:pb-0">
            <p className="font-medium">{n.title ?? "Announcement"}</p>
            {n.message && <p className="line-clamp-2 text-sm text-muted-foreground">{n.message}</p>}
          </li>
        ))}
      </ul>
    </HomeCard>
  );
}

const OVERVIEW = [
  {
    to: "/shift-reports",
    label: "Shift reports",
    text: "Write up each shift, and look back at past ones.",
  },
  {
    to: "/notifications",
    label: "Notifications",
    text: "Tasks to tick off, medical reminders and announcements.",
  },
  { to: "/cats", label: "Cats", text: "Every cat, its kennel, status and history." },
  { to: "/kennels", label: "Kennels", text: "Which kennels are occupied, empty or need a reset." },
  { to: "/photos", label: "Photos", text: "Browse and upload cat photos." },
  { to: "/feedback", label: "Feedback", text: "Report a problem or suggest an improvement." },
];

const TIPS = [
  "Your report saves as a draft as you go, so you can finish it later.",
  "Tag photos with the cats in them so they show up on each cat's page.",
  "Spotted something wrong with a cat? Use Report urgent medical or behavior concern so staff hear about it.",
  "Something not working? Tell us through Feedback.",
];

function readDismissed(): boolean {
  try {
    return localStorage.getItem(OVERVIEW_DISMISSED_KEY) === "true";
  } catch {
    return false;
  }
}

function OverviewCard() {
  // Open for newcomers; remembered on this device once they've read it.
  const [open, setOpen] = useState(() => !readDismissed());

  function dismiss() {
    setOpen(false);
    try {
      localStorage.setItem(OVERVIEW_DISMISSED_KEY, "true");
    } catch {
      // Private mode or blocked storage: it just opens again next time.
    }
  }

  // Once read, it folds into a plain line at the bottom rather than a card.
  return (
    <Card className={cn("gap-3", open ? "p-4" : "bg-transparent px-1 py-2 ring-0")}>
      <Collapsible open={open} onOpenChange={setOpen}>
        <CollapsibleTrigger className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-md text-left focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
          <h2 className={cn("font-semibold", open ? "text-lg" : "text-base text-navy")}>
            How this app works
          </h2>
          <ChevronDown
            className={cn("size-5 shrink-0 transition-transform", open && "rotate-180")}
          />
        </CollapsibleTrigger>
        <CollapsibleContent className="space-y-4 pt-3">
          <ul className="space-y-2 text-sm">
            {OVERVIEW.map((item) => (
              <li key={item.to}>
                <Link to={item.to} className="font-semibold text-blue hover:underline">
                  {item.label}
                </Link>{" "}
                — {item.text}
              </li>
            ))}
          </ul>
          <div>
            <h3 className="text-sm font-semibold">Tips</h3>
            <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-muted-foreground">
              {TIPS.map((tip) => (
                <li key={tip}>{tip}</li>
              ))}
            </ul>
          </div>
          <Button variant="secondary" size="sm" onClick={dismiss}>
            Got it
          </Button>
        </CollapsibleContent>
      </Collapsible>
    </Card>
  );
}

/**
 * Where sign-in lands: what needs doing this shift, each section linking to
 * its full page. Sections with nothing to show are left out.
 */
export default function HomePage() {
  const { data: session } = authClient.useSession();
  const isLocationAdmin = useIsLocationAdmin();
  const firstName = session?.user.name.trim().split(/\s+/)[0];
  const { data: notifications } = useQuery({
    queryKey: ["notifications", "open"],
    queryFn: async () => {
      const { data } = await api.get<{ notifications: Notification[] }>("/api/notifications", {
        params: { activeOnly: "true" },
      });
      return data.notifications;
    },
  });
  // Announcements are usually created already resolved, so they need the
  // full recent list rather than the open-only one.
  const { data: recentNotifications } = useQuery({
    queryKey: ["notifications", "recentAnnouncements"],
    queryFn: async () => {
      const from = new Date(Date.now() - ANNOUNCEMENT_DAYS * 24 * 60 * 60 * 1000);
      const { data } = await api.get<{ notifications: Notification[] }>("/api/notifications", {
        params: { from: from.toISOString() },
      });
      return data.notifications;
    },
  });

  return (
    <AppLayout width="3xl">
      <h1 className="mb-6 text-3xl font-bold">{firstName ? `Hi ${firstName}` : "Home"}</h1>
      <div className="space-y-4">
        <ReportCard />
        <NeedsActionCard notifications={notifications} />
        <MedicalCard notifications={notifications} />
        <RemindersCard isAdmin={isLocationAdmin} />
        <KennelsCard />
        <LastShiftCard />
        <AnnouncementsCard notifications={recentNotifications ?? []} />
        <OverviewCard />
      </div>
    </AppLayout>
  );
}
